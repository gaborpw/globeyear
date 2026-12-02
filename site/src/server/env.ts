// The settings the server reads from its environment, checked: PLAYER_COOKIE_SECRET, the secret that signs the
// anonymous player cookie, and DAILY_EPOCH, the date of daily puzzle number 1. Server only: the secret is the key to
// every player's cookie.
//
// Both are checked when the server starts (src/instrumentation.ts), so a server without them fails at start-up, not
// at its first player, and again where they are used: src/server/rounds.ts checks the epoch each time it numbers a
// day, and player.ts checks the secret each time it signs or reads a cookie, so no path can ever sign with an empty
// or short key, even one that skips the start-up check (a test, a script).
// This file is its own small module, apart from player.ts, so the start-up check loads only this and not the
// database client or Next.js's request functions.
//
// The errors name the variable and the rule, never the value, and give no length beyond "under 32 characters".
import "server-only";
import { isLocalDate } from "../game/dates";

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
