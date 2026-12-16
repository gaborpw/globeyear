// The settings the server reads from its environment, checked: PLAYER_COOKIE_SECRET, the secret that signs the
// anonymous player cookie, DAILY_EPOCH, the date of daily puzzle number 1, and FIVE_MAP_FROM, the date the five-map
// daily starts (optional: unset, every day from DAILY_EPOCH is five maps; `off`, every day is one map). Server only: the secret is the key to every player's cookie.
// Sign-in (docs/sign-in-design.md) adds two: SIGN_IN, its switch (on unless it is `off`), and
// RESEND_API_KEY, the key the sign-in emails are sent with, another secret. The iPhone app (mobile/) adds
// APP_MIN_VERSION, the oldest version of it that still works (optional: unset, all of them).
//
// All of them are checked when the server starts (src/instrumentation.ts), so a server without them fails at start-up, not
// at its first player, and again where they are used: src/server/rounds.ts checks the epoch each time it numbers a
// day, and player.ts checks the secret each time it signs or reads a cookie, so no path can ever sign with an empty
// or short key, even one that skips the start-up check (a test, a script).
// This file is its own small module, apart from player.ts, so the start-up check loads only this and not the
// database client or Next.js's request functions.
//
// The errors name the variable and the rule, never the value, and give no length beyond "under 32 characters".
import "server-only";
import { dailyNumber, isLocalDate } from "../game/dates";
import { DEV_OUTBOX_KEY } from "./devflag";
import { SIGN_IN_OFF, SIGN_IN_ON, signInOn } from "./signin-flag";

/** The fewest characters the secret may have. */
export const MIN_SECRET_LENGTH = 32;

/** Returns `secret` if it is set and at least MIN_SECRET_LENGTH characters long, and throws otherwise. */
export function checkSecret(secret: string | undefined): string {
  if (secret === undefined || secret === "") {
    throw new Error(
      `PLAYER_COOKIE_SECRET is not set: put a random value of at least ${MIN_SECRET_LENGTH} characters in .env or the environment`,
    );
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `PLAYER_COOKIE_SECRET is under ${MIN_SECRET_LENGTH} characters: use a random value of at least ${MIN_SECRET_LENGTH}`,
    );
  }
  return secret;
}

/** PLAYER_COOKIE_SECRET from `env` (the process's environment by default), checked by checkSecret. */
export function playerSecret(env: Record<string, string | undefined> = process.env): string {
  return checkSecret(env.PLAYER_COOKIE_SECRET);
}

/**
 * DAILY_EPOCH from `env` (the process's environment by default): the date of daily puzzle number 1, a real calendar
 * day as YYYY-MM-DD. Throws when it is unset or anything else. Set it to the UTC day before the first deploy, so a
 * player whose local date is still the day before gets puzzle number 1 rather than a refusal.
 */
export function dailyEpoch(env: Record<string, string | undefined> = process.env): string {
  const value = env.DAILY_EPOCH;
  if (value === undefined || value === "") {
    throw new Error("DAILY_EPOCH is not set: put the date of daily puzzle number 1, as YYYY-MM-DD, in .env or the environment");
  }
  if (!isLocalDate(value)) throw new Error("DAILY_EPOCH is not a real date in the form YYYY-MM-DD");
  return value;
}

/** The value of FIVE_MAP_FROM that turns the five-map daily off: every day is one map, as before 5 December 2026. */
export const FIVE_MAP_OFF = "off";

/**
 * FIVE_MAP_FROM from `env` (the process's environment by default): the first date whose dailies are five maps
 * (docs/five-map-daily.md, section 3), as YYYY-MM-DD. Unset or empty, it is DAILY_EPOCH: every day is five maps (Peter,
 * 5 December 2026: "just make it 5 now"). `off` gives null, and every day is one map (the tests of the one-map daily,
 * or a rollback). Throws when it is anything else that is not a real date, is before DAILY_EPOCH, or when DAILY_EPOCH
 * itself is unset or not real.
 */
export function fiveMapFrom(env: Record<string, string | undefined> = process.env): string | null {
  const value = env.FIVE_MAP_FROM;
  if (value === FIVE_MAP_OFF) return null;
  if (value === undefined || value === "") return dailyEpoch(env);
  if (!isLocalDate(value)) throw new Error("FIVE_MAP_FROM is not a real date in the form YYYY-MM-DD");
  // Both are checked YYYY-MM-DD dates, so comparing the text compares the days.
  if (value < dailyEpoch(env)) throw new Error("FIVE_MAP_FROM is before DAILY_EPOCH: the five-map daily starts on a numbered day");
  return value;
}

/** The day number of FIVE_MAP_FROM (DAILY_EPOCH's day is 1), the first five-map day: 1 when it is unset; null when it is `off`. */
export function fiveMapDay(env: Record<string, string | undefined> = process.env): number | null {
  const from = fiveMapFrom(env);
  return from === null ? null : dailyNumber(from, dailyEpoch(env));
}

/** The app's first version, which APP_MIN_VERSION starts from: every version works. */
const FIRST_APP_VERSION = "1.0.0";

/**
 * APP_MIN_VERSION from `env` (the process's environment by default): the oldest version of the iPhone app that still
 * works with this server, as `1.2.0`; unset or empty, the first. Versions under it show only "Update Globeyear to keep
 * playing" (mobile/src/UpdateScreen.tsx), so raise it only once the newer one is in the App Store. Throws for anything
 * but three whole numbers with dots between.
 */
export function appMinVersion(env: Record<string, string | undefined> = process.env): string {
  const value = env.APP_MIN_VERSION;
  if (value === undefined || value === "") return FIRST_APP_VERSION;
  if (!/^(0|[1-9]\d{0,5})(\.(0|[1-9]\d{0,5})){2}$/.test(value)) throw new Error("APP_MIN_VERSION is not a version in the form 1.0.0");
  return value;
}

// SIGN_IN_ON and signInOn live in src/server/signin-flag.ts, so the proxy can read the switch too.
export { SIGN_IN_OFF, SIGN_IN_ON, signInOn };

/** The fewest characters a Resend API key may have, its `re_` included; a real one is far longer. */
const MIN_RESEND_KEY_LENGTH = 16;

/**
 * RESEND_API_KEY from `env` (the process's environment by default): the key sign-in emails are sent with, or null when
 * it is unset or empty (src/server/mail.ts then sends nothing). Throws when it is set but not shaped like a Resend key:
 * `re_` then letters, digits, `_` or `-`, with no space or line break (Resend's API docs show keys as `re_xxxxxxxxx`).
 * The error names the variable, never the value.
 */
export function resendApiKey(env: Record<string, string | undefined> = process.env): string | null {
  const value = env.RESEND_API_KEY;
  if (value === undefined || value === "") return null;
  if (!/^re_[A-Za-z0-9_-]+$/.test(value) || value.length < MIN_RESEND_KEY_LENGTH) {
    throw new Error("RESEND_API_KEY does not look like a Resend API key: it should start with re_ and have no spaces");
  }
  return value;
}

/** Variables Railway sets on every deployment, any one of which says the server is a deployed site. */
const DEPLOYED_MARKS = ["RAILWAY_ENVIRONMENT", "RAILWAY_ENVIRONMENT_ID", "RAILWAY_ENVIRONMENT_NAME", "RAILWAY_PROJECT_ID", "RAILWAY_SERVICE_ID"];

/**
 * The start-up check of sign-in's settings: SIGN_IN is unset, empty, `on` or `off`; a key, when set, is shaped like
 * one; and sign-in, on unless SIGN_IN is `off`, is on only with a key. Any other SIGN_IN (`ON`, `true`, `of`) stops the
 * start, so a mistyped switch fails the deploy, and the previous one keeps serving, rather than leaving sign-in on
 * while it looks off.
 */
export function checkSignIn(env: Record<string, string | undefined> = process.env): void {
  const value = env.SIGN_IN;
  if (value !== undefined && value !== "" && value !== SIGN_IN_ON && value !== SIGN_IN_OFF) {
    throw new Error("SIGN_IN must be on or off, or unset");
  }
  const key = resendApiKey(env);
  // The browser tests' key sends nothing and keeps the codes for /dev/outbox (src/server/dev-outbox.ts) wherever the
  // development pages are on: never on a deployed site, which Railway marks with its own RAILWAY_* variables (any one
  // of these is enough; docs/deploy.md).
  if (key === DEV_OUTBOX_KEY && DEPLOYED_MARKS.some((name) => (env[name] ?? "") !== "")) {
    throw new Error("RESEND_API_KEY is the browser tests' key, which a deployed site must never have");
  }
  if (signInOn(env) && key === null) {
    throw new Error("SIGN_IN is on but RESEND_API_KEY is not set: sign-in cannot send its codes without it (set SIGN_IN=off to run without sign-in)");
  }
}
