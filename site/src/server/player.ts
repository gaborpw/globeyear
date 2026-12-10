// The anonymous player: a row in the `player` table, known to the browser by a signed cookie, __Host-gy_anon.
// Server only: signing needs PLAYER_COOKIE_SECRET (src/server/env.ts).
//
// The cookie's value is the player's id, a dot, and the HMAC-SHA256 of the id under the secret in base64url:
// `<uuid>.<43 characters>`. Only the server can make a value that reads back, so a player cannot pass as another by
// changing the id. A value that is missing, malformed, forged, signed with another secret or names a deleted player
// gets a new player and a new cookie. When the browser blocks cookies, every request is a new player; the game is
// built so that a round still plays (the puzzle id is the key to a round, see Task 7 of the site plan).
//
// The cookie has had two older names (LEGACY_PLAYER_COOKIES): gy_player, until the __Host- prefix was added, and then
// __Host-gy_player, a SameSite=Lax cookie, until the cookie became partitioned so that the game plays in a frame on
// petergabor.com (see PLAYER_COOKIE_OPTIONS). A browser that still sends an old name keeps its player:
// getOrCreatePlayer reads the old names when the new one gives no player, sets the same value under the new name, and
// expires every old name the browser sent, so each is read on one request only.
//
// Why a new name and not new attributes on the old one: a browser keeps a partitioned cookie apart from an
// unpartitioned one of the same name, so both would live on and both be sent, and Next.js keeps one cookie per name
// in a request (the last) and in a response, so the old copy could be neither told apart nor expired beside the new.
//
// A player that has an account (docs/sign-in-design.md, section 2) is never taken from this cookie: it is reached only
// through a session (src/server/session.ts, src/server/identity.ts). A cookie that names one is treated as no cookie,
// so an old copy of a device's cookie, kept from before sign-up, gets a new empty player and never the account's.
//
// Nothing here logs, and no error here holds a cookie value or the secret.
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { cookies as requestCookies } from "next/headers";
import { db as defaultDb } from "./db/client";
import type { Db } from "./db/client";
import { account, player } from "./db/schema";
import { checkSecret, playerSecret } from "./env";

/**
 * The name of the player cookie. With the __Host- prefix a browser takes the cookie only when it is Secure, has
 * Path=/ and no Domain, and comes from a secure page (https, or http on localhost in Chrome and Firefox), so no other
 * host under the same site and no plain-HTTP answer on the way can plant one of this name for the player to use.
 */
export const PLAYER_COOKIE = "__Host-gy_anon";

/**
 * The player cookie's older names, newest first: __Host-gy_player (SameSite=Lax, not partitioned, until 10 December
 * 2026) and gy_player (before the __Host- prefix). Read, in this order, only when the new name gives no player, and
 * expired whenever a browser sends them. Each can go once no browser can still hold one: their Max-Age was two years
 * (Chrome keeps a cookie 400 days at most).
 */
export const LEGACY_PLAYER_COOKIES = ["__Host-gy_player", "gy_player"] as const;

/**
 * Two years, the cookie's lifetime, in seconds: 730 days of 86,400 seconds. Chrome keeps a cookie at most 400 days
 * whatever it asks for (since Chrome 104), so what keeps a regular player's cookie alive is that getOrCreatePlayer
 * sets it again on every visit, which starts its lifetime again.
 */
export const PLAYER_COOKIE_MAX_AGE = 2 * 365 * 24 * 60 * 60;

/**
 * The attributes the site's cookies are set with: always HttpOnly, Secure, Path=/ and no Domain. The player cookie is
 * SameSite=None and Partitioned (PLAYER_COOKIE_OPTIONS); the session cookie and the player cookie's older names are
 * SameSite=Lax and not partitioned.
 */
export type CookieOptions = {
  httpOnly: true;
  secure: true;
  sameSite: "lax" | "none";
  partitioned?: true;
  path: "/";
  maxAge: number;
};

/** The attributes the player cookie is always set with. */
export type PlayerCookieOptions = CookieOptions & { sameSite: "none"; partitioned: true };

/**
 * Not readable by the page's scripts (httpOnly), sent over HTTPS only (secure), for the whole site (path), for two
 * years. No domain, so the cookie stays on the host that set it.
 *
 * SameSite=None and Partitioned (CHIPS) so the game plays in a frame on petergabor.com (security-headers.ts,
 * FRAME_ANCESTORS): there the site is a third party, and a browser neither sends nor stores a SameSite=Lax cookie.
 * Partitioned makes the browser keep the cookie per top-level site: a player in a frame on petergabor.com is a
 * player of its own, apart from the one on globeyear.com itself, and a page on any other site starts with no cookie
 * of this site's, as with SameSite=Lax. Chrome, Edge and Firefox partition it; Safari only from 26.2 (an older Safari
 * blocks it in a frame, so the frame plays every request as a new player there, and at the top level treats it as an
 * ordinary cookie).
 *
 * What SameSite=Lax did against another site's page posting with the player's cookie, checkPost in http.ts does: a
 * POST must be application/json and its Origin, when present, this site's, and the site grants no CORS preflight.
 */
export const PLAYER_COOKIE_OPTIONS: PlayerCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "none",
  partitioned: true,
  path: "/",
  maxAge: PLAYER_COOKIE_MAX_AGE,
};

/**
 * The attributes that expire one of the player cookie's older names: those it was set with (SameSite=Lax, not
 * partitioned), and an age of zero. Not partitioned, so the browser expires the unpartitioned cookie it holds.
 */
export const LEGACY_PLAYER_COOKIE_EXPIRED: CookieOptions = { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 };

/** The part of Next.js's cookie store that getOrCreatePlayer uses; tests pass a stand-in. */
export type CookieJar = {
  get(name: string): { value: string } | undefined;
  set(name: string, value: string, options: CookieOptions): void;
};

/** A uuid as Postgres writes it: lower-case hex digits in groups of 8, 4, 4, 4 and 12, joined by dashes. */
const PLAYER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A base64url HMAC-SHA256: 32 bytes are 43 characters, with no padding. */
const SIGNATURE = /^[A-Za-z0-9_-]{43}$/;

/** The HMAC-SHA256 of the id's text under the secret, in base64url. */
function signature(id: string, secret: string): string {
  return createHmac("sha256", secret).update(id, "utf8").digest("base64url");
}

/** The cookie value for player `id`: `<id>.<signature>`. Throws if the secret is too short or the id is not a uuid. */
export function signPlayer(id: string, secret: string): string {
  checkSecret(secret);
  if (!PLAYER_ID.test(id)) throw new Error("not a player id: expected a lower-case uuid");
  return `${id}.${signature(id, secret)}`;
}

/**
 * The player id in a cookie value, or null when the value is missing, malformed or not signed with `secret`. Throws
 * only if the secret itself is too short.
 *
 * The id must be a uuid exactly as Postgres writes it, and the signature exactly 43 base64url characters; anything
 * else is refused before an HMAC is worked out. The signature is then compared with the expected one as text (so
 * only one spelling of it is accepted), in constant time, so the time taken does not tell how much of it was right.
 */
export function readPlayer(cookie: string | undefined, secret: string): string | null {
  checkSecret(secret);
  if (cookie === undefined) return null;
  const parts = cookie.split(".");
  if (parts.length !== 2) return null;
  const [id, given] = parts;
  if (!PLAYER_ID.test(id) || !SIGNATURE.test(given)) return null;
  const actual = Buffer.from(given, "utf8");
  const expected = Buffer.from(signature(id, secret), "utf8");
  // timingSafeEqual throws on buffers of different lengths. Both are 43 bytes here, as SIGNATURE was checked, but the
  // check stays so the comparison never depends on that.
  if (actual.length !== expected.length) return null;
  return timingSafeEqual(actual, expected) ? id : null;
}

/** What getOrCreatePlayer works with; each defaults to the real one. Tests pass their own. */
export type PlayerDeps = { db?: Db; secret?: string; cookies?: CookieJar };

/**
 * The anonymous player making this request. When the player cookie reads back to the id of a player that exists and
 * has no account, that player
 * (`isNew: false`), and the same cookie is set again, with the same value and attributes, so its expiry slides and a
 * player who keeps coming back keeps their stats (see PLAYER_COOKIE_MAX_AGE). Otherwise a new player is stored and
 * the cookie is set to it (`isNew: true`).
 *
 * A cookie under an old name (LEGACY_PLAYER_COOKIES, newest first) is tried when the new name gives no player; its
 * value is then set under the new name. Whenever the browser sends an old name it is expired (the attributes it was
 * set with, Max-Age=0: LEGACY_PLAYER_COOKIE_EXPIRED), but only once the player is found or made and its cookie set:
 * Next.js sends cookies set before an error with the error's answer, so expiring it first would lose the player when
 * the database fails.
 *
 * With the default cookie store (Next.js's cookies()), call it from a Route Handler or a Server Function only:
 * Next.js can set a cookie there, but not while a Server Component renders.
 *
 * The cookie store is asked for first. `next build` tries to prerender a GET Route Handler and stops, leaving it to
 * run at request time, when it calls cookies() (Next.js docs, getting-started/route-handlers, "With Cache
 * Components"); the build has no secret, so checking the secret before that would fail the build. The secret is
 * checked next, before any cookie is read or the database is touched.
 */
export async function getOrCreatePlayer(deps: PlayerDeps = {}): Promise<{ id: string; isNew: boolean }> {
  return (await anonymousPlayer(deps, true))!;
}

/**
 * The anonymous player the cookie names, as getOrCreatePlayer finds it (its cookie set again, the old name moved), or
 * null when the cookie names none: no player is made. For the routes that must answer only a player who already exists
 * (the map and names of a round of a five-map day, src/server/rounds.ts).
 */
export async function findAnonymousPlayer(deps: PlayerDeps = {}): Promise<string | null> {
  return (await anonymousPlayer(deps, false))?.id ?? null;
}

async function anonymousPlayer(deps: PlayerDeps, create: boolean): Promise<{ id: string; isNew: boolean } | null> {
  const jar = deps.cookies ?? (await requestCookies());
  const secret = deps.secret ?? playerSecret();
  const database = deps.db ?? defaultDb();

  const current = jar.get(PLAYER_COOKIE)?.value;
  const legacy = LEGACY_PLAYER_COOKIES.map((name) => ({ name, value: jar.get(name)?.value })).filter((c) => c.value !== undefined);
  /** Sets the player's cookie, then expires each old name the browser sent. */
  const settle = (id: string) => {
    jar.set(PLAYER_COOKIE, signPlayer(id, secret), PLAYER_COOKIE_OPTIONS);
    for (const { name } of legacy) jar.set(name, "", LEGACY_PLAYER_COOKIE_EXPIRED);
  };

  for (const value of [current, ...legacy.map((c) => c.value)]) {
    const id = readPlayer(value, secret);
    if (id === null) continue;
    // a player that has an account is not this cookie's to give (see the top of this file)
    const [known] = await database
      .select({ id: player.id })
      .from(player)
      .leftJoin(account, eq(account.playerId, player.id))
      .where(and(eq(player.id, id), isNull(account.id)))
      .limit(1);
    if (known) {
      // The same text as the cookie that came in: readPlayer accepts only the one spelling signPlayer gives.
      settle(known.id);
      return { id: known.id, isNew: false };
    }
  }

  if (!create) return null;
  const [created] = await database.insert(player).values({}).returning({ id: player.id });
  settle(created.id);
  return { id: created.id, isNew: true };
}
