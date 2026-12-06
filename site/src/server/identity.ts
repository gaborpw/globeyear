// Which player a request plays as (docs/sign-in-design.md, section 2). Server only.
//
// 1. A session cookie whose session is good names an account, and the account names its player: that player.
// 2. Otherwise the anonymous player cookie, as before (getOrCreatePlayer in player.ts), which never gives a player that
//    has an account.
//
// Every query that reads or writes stats keeps using a player id; only this choice is new. The account's player id
// never goes into the anonymous cookie, so it is reachable only through a session. A session cookie that names nobody
// (unknown, ended, signed out, its account deleted) is expired, and the request plays anonymously.
//
// Nothing here logs, and no error here holds a cookie value.
import "server-only";
import { cookies as requestCookies } from "next/headers";
import { db as defaultDb } from "./db/client";
import { checkSecret, playerSecret } from "./env";
import { findAnonymousPlayer, getOrCreatePlayer } from "./player";
import type { PlayerDeps } from "./player";
import { signInOn } from "./signin-flag";
import { SESSION_COOKIE, expiredSessionCookie, sessionCookieOptions, validateSession } from "./session";

/**
 * What getPlayer works with: the player's own, a clock for the session's end, and `signIn`, standing in for SIGN_IN in
 * tests. Each defaults to the real one.
 */
export type IdentityDeps = PlayerDeps & { now?: () => Date; signIn?: boolean };

/**
 * The player a request plays as; `accountId` is the signed-in account, or null for an anonymous player, and
 * `sessionToken` the good session's token that signed it in (for whileSignedIn in src/server/session.ts), or null.
 */
export type RequestPlayer = { id: string; isNew: boolean; accountId: string | null; sessionToken: string | null };

/**
 * The player making this request: the signed-in account's player when the session cookie names a good session (the
 * cookie is set again, so its end slides with the session's), else the anonymous player (made if new, its cookie set).
 *
 * As getOrCreatePlayer: the cookie store is asked for first, then the secret is checked, before any cookie is read or
 * the database is touched. Call it from a Route Handler or a Server Function, where Next.js can set a cookie.
 */
export async function getPlayer(deps: IdentityDeps = {}): Promise<RequestPlayer> {
  return (await requestPlayer(deps, true))!;
}

/**
 * The player making this request as getPlayer finds it, or null when neither cookie names one: no player is made. For
 * the routes that answer only a player who already exists (a five-map day's map and names, src/server/rounds.ts).
 */
export async function findPlayer(deps: IdentityDeps = {}): Promise<string | null> {
  return (await requestPlayer(deps, false))?.id ?? null;
}

async function requestPlayer(deps: IdentityDeps, create: boolean): Promise<RequestPlayer | null> {
  const jar = deps.cookies ?? (await requestCookies());
  const secret = checkSecret(deps.secret ?? playerSecret());
  const database = deps.db ?? defaultDb();
  const now = (deps.now ?? (() => new Date()))();

  // While sign-in is off, a session signs nobody in: SIGN_IN=off turns sign-in off for those already signed in too,
  // as its routes (sign-out and deletion among them) answer 404 then. The cookie is left as it is, so switching sign-in
  // back on signs the browser in again (the feature's security review).
  const token = (deps.signIn ?? signInOn()) ? jar.get(SESSION_COOKIE)?.value : undefined;
  if (token !== undefined) {
    const found = await validateSession(token, { db: database, now: () => now });
    if (found) {
      jar.set(SESSION_COOKIE, token, sessionCookieOptions(found.expiresAt, now));
      return { id: found.playerId, isNew: false, accountId: found.accountId, sessionToken: token };
    }
    jar.set(SESSION_COOKIE, "", expiredSessionCookie());
  }

  if (!create) {
    const id = await findAnonymousPlayer({ db: database, secret, cookies: jar });
    return id === null ? null : { id, isNew: false, accountId: null, sessionToken: null };
  }
  const anonymous = await getOrCreatePlayer({ db: database, secret, cookies: jar });
  return { ...anonymous, accountId: null, sessionToken: null };
}
