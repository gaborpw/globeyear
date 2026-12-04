// A signed-in browser's session (docs/sign-in-design.md, section 8.1): a random token in the __Host-gy_session cookie,
// and a row of the `session` table that names the account. Server only.
//
// The token is 32 random bytes in base64url (256 bits; OWASP asks at least 128 for a session id). The database keeps
// only its SHA-256 in hex, as the row's id, so a leak of the database gives no working session: a token's hash is
// looked up, never compared character by character, and its 256 bits of entropy make a fast hash enough (Pilcrow's
// session guide, auth.pilcrowonpaper.com/sessions, which the Lucia library's authors now keep).
//
// A session ends 90 days after it was last used, and 400 days after sign-in in any case (Chrome keeps a cookie 400
// days at most). Each use moves the idle end, but the row is written at most once a day, so a busy player does not
// write on every request. An ended session is deleted when it is next seen; deleteExpiredSessions removes the rest.
// A new token is made at every sign-in (OWASP: renew the session id on any privilege change), never reused.
//
// Written by hand rather than with Better Auth, which the design proposed: Better Auth keeps the session token itself
// in its session table, and the client's IP address and user agent with it (createSession in its
// src/db/internal-adapter.ts), and the design stores none of the three.
//
// Nothing here logs, and no error here holds a token or its hash.
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { eq, lte } from "drizzle-orm";
import { db as defaultDb } from "./db/client";
import type { Db } from "./db/client";
import { account, session } from "./db/schema";
import type { PlayerCookieOptions } from "./player";

/** The session cookie. Its __Host- prefix makes the browser insist on Secure, Path=/ and no Domain (see PLAYER_COOKIE). */
export const SESSION_COOKIE = "__Host-gy_session";

const DAY_MS = 86_400_000;

/** A session ends this long after it was last used: 90 days. */
export const SESSION_IDLE_MS = 90 * DAY_MS;

/** A session ends this long after sign-in, however often it is used: 400 days, the longest Chrome keeps a cookie. */
export const SESSION_MAX_MS = 400 * DAY_MS;

/** A used session's end is written again only once it would move by this much: one day. */
const REFRESH_MS = DAY_MS;

/** A token's form: 32 bytes in base64url are 43 characters, with no padding. */
export const SESSION_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** What the sessions work with; each defaults to the real one. Tests pass their own database and clock. */
export type SessionDeps = { db?: Db; now?: () => Date };

/** A session that is still good: its account, the account's player, and when it ends. */
export type ValidSession = { accountId: string; playerId: string; expiresAt: Date };

/** A new session token: 32 random bytes in base64url. */
export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/** What the database keeps in place of `token`: its SHA-256, in lower-case hex. */
export function sessionId(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** When a session made at `createdAt` and last used at `now` ends: the earlier of its idle end and its last day. */
function endOf(createdAt: Date, now: Date): Date {
  return new Date(Math.min(now.getTime() + SESSION_IDLE_MS, createdAt.getTime() + SESSION_MAX_MS));
}

/**
 * A new session for `accountId`, and the token to put in the session cookie. Only the token's hash is stored. Called
 * once the sign-in is proved (the emailed code, step 3 of the build); it makes no cookie itself.
 */
export async function createSession(accountId: string, deps: SessionDeps = {}): Promise<{ token: string; expiresAt: Date }> {
  const now = (deps.now ?? (() => new Date()))();
  const database = deps.db ?? defaultDb();
  const token = newSessionToken();
  const expiresAt = endOf(now, now);
  await database.insert(session).values({ id: sessionId(token), accountId, createdAt: now, lastUsedAt: now, expiresAt });
  return { token, expiresAt };
}

/**
 * The account and player a session token names, or null when the token is missing, malformed, unknown, or its session
 * has ended (that row is then deleted). A good session's end moves to 90 days from now, within its 400 days, written
 * only when that moves it by a day or more. A token that is not 43 base64url characters is refused before the
 * database is asked.
 */
export async function validateSession(token: string | undefined, deps: SessionDeps = {}): Promise<ValidSession | null> {
  if (token === undefined || !SESSION_TOKEN.test(token)) return null;
  const now = (deps.now ?? (() => new Date()))();
  const database = deps.db ?? defaultDb();
  const id = sessionId(token);

  const [found] = await database
    .select({ accountId: session.accountId, playerId: account.playerId, createdAt: session.createdAt, expiresAt: session.expiresAt })
    .from(session)
    .innerJoin(account, eq(session.accountId, account.id))
    .where(eq(session.id, id))
    .limit(1);
  if (!found) return null;
  if (now.getTime() >= found.expiresAt.getTime()) {
    await database.delete(session).where(eq(session.id, id));
    return null;
  }

  let expiresAt = found.expiresAt;
  const moved = endOf(found.createdAt, now);
  if (moved.getTime() - expiresAt.getTime() >= REFRESH_MS) {
    await database.update(session).set({ lastUsedAt: now, expiresAt: moved }).where(eq(session.id, id));
    expiresAt = moved;
  }
  return { accountId: found.accountId, playerId: found.playerId, expiresAt };
}

/** Ends the session of `token`, if there is one. A malformed token ends nothing. */
export async function invalidateSession(token: string | undefined, deps: SessionDeps = {}): Promise<void> {
  if (token === undefined || !SESSION_TOKEN.test(token)) return;
  await (deps.db ?? defaultDb()).delete(session).where(eq(session.id, sessionId(token)));
}

/** Ends every session of `accountId` ("sign out everywhere"), and no other account's. */
export async function invalidateAccountSessions(accountId: string, deps: SessionDeps = {}): Promise<void> {
  await (deps.db ?? defaultDb()).delete(session).where(eq(session.accountId, accountId));
}

/** Deletes every session that has ended by now; returns how many. For a daily clean-up (section 4). */
export async function deleteExpiredSessions(deps: SessionDeps = {}): Promise<number> {
  const now = (deps.now ?? (() => new Date()))();
  const gone = await (deps.db ?? defaultDb())
    .delete(session)
    .where(lte(session.expiresAt, now))
    .returning({ id: session.id });
  return gone.length;
}

/**
 * The session cookie's attributes for a session ending at `expiresAt`: those of the player cookie (HttpOnly, Secure,
 * SameSite=Lax, Path=/, no Domain), and a Max-Age that runs to the session's end, in whole seconds rounded down, so the cookie never outlasts the session.
 */
export function sessionCookieOptions(expiresAt: Date, now: Date): PlayerCookieOptions {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000));
  return { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge };
}

/** The attributes that expire the session cookie: the same ones, with an age of zero. */
export function expiredSessionCookie(): PlayerCookieOptions {
  return { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 };
}
