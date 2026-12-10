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
// Nothing here logs, and no error here holds a token or its hash: a database failure is a SessionStoreError that keeps
// only each cause's name, code and constraint.
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lte } from "drizzle-orm";
import { db as defaultDb } from "./db/client";
import type { Db, Tx } from "./db/client";
import { account, session } from "./db/schema";
import type { CookieOptions } from "./player";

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

/**
 * What the sessions work with; each defaults to the real one. Tests pass their own database and clock; sign-in passes
 * its transaction, so the session is made with the account it names (src/server/sign-in.ts).
 */
export type SessionDeps = { db?: Db | Tx; now?: () => Date };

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

/** A database failure while handling a session: the failed statement's parameters (a token's hash) stay out of it. */
export class SessionStoreError extends Error {
  constructor(cause: unknown) {
    super("the session store failed");
    this.name = "SessionStoreError";
    this.cause = scrubbed(cause);
  }
}

/**
 * The chain of causes behind `e`, each cut down to its name, code and constraint. Drizzle writes a failed statement's
 * parameters into its message ("Failed query: ... params: ..."), and the parameters here include a token's hash, so no
 * message is kept: only what src/server/errors.ts logs (describe there), which is enough to tell one failure from
 * another.
 */
function scrubbed(e: unknown, depth = 0): unknown {
  if (typeof e !== "object" || e === null || depth >= 4) return undefined;
  const from = e as { name?: unknown; code?: unknown; constraint_name?: unknown; cause?: unknown };
  const out: { name?: string; code?: string; constraint_name?: string; cause?: unknown } = {};
  if (typeof from.name === "string") out.name = from.name;
  if (typeof from.code === "string" || typeof from.code === "number") out.code = String(from.code);
  if (typeof from.constraint_name === "string") out.constraint_name = from.constraint_name;
  const cause = scrubbed(from.cause, depth + 1);
  if (cause !== undefined) out.cause = cause;
  return out;
}

/** Runs one session statement, turning a failure into a SessionStoreError that holds no parameter. */
async function guarded<T>(run: () => PromiseLike<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    throw new SessionStoreError(e);
  }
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
  await guarded(() =>
    database.insert(session).values({ id: sessionId(token), accountId, createdAt: now, lastUsedAt: now, expiresAt }),
  );
  return { token, expiresAt };
}

/**
 * The account and player a session token names, or null when the token is missing, malformed, unknown, or its session
 * has ended (that row is then deleted). A good session's end moves to 90 days from now, within its 400 days, written
 * only when that moves it by a day or more. A token that is not 43 base64url characters is refused before the
 * database is asked. A database failure is a SessionStoreError, never a null: it is not an invalid token.
 *
 * Two requests with the same cookie may overlap. Each write therefore says what it expects to find: an ended session
 * is deleted only while it has still ended (another request may just have moved its end), and an end is moved only
 * forward, and only while it is still a day or more short of the new one, so overlapping requests write it once.
 */
export async function validateSession(token: string | undefined, deps: SessionDeps = {}): Promise<ValidSession | null> {
  if (token === undefined || !SESSION_TOKEN.test(token)) return null;
  const now = (deps.now ?? (() => new Date()))();
  const database = deps.db ?? defaultDb();
  const id = sessionId(token);
  const read = () =>
    guarded(() =>
      database
        .select({ accountId: session.accountId, playerId: account.playerId, createdAt: session.createdAt, expiresAt: session.expiresAt })
        .from(session)
        .innerJoin(account, eq(session.accountId, account.id))
        .where(eq(session.id, id))
        .limit(1),
    );

  let [found] = await read();
  if (!found) return null;
  if (now.getTime() >= found.expiresAt.getTime()) {
    const gone = await guarded(() =>
      database
        .delete(session)
        .where(and(eq(session.id, id), lte(session.expiresAt, now)))
        .returning({ id: session.id }),
    );
    if (gone.length > 0) return null;
    // Not deleted: another request moved its end (or ended it) in between. Read it again; once only.
    [found] = await read();
    if (!found || now.getTime() >= found.expiresAt.getTime()) return null;
  }

  let expiresAt = found.expiresAt;
  const moved = endOf(found.createdAt, now);
  if (moved.getTime() - expiresAt.getTime() >= REFRESH_MS) {
    const [written] = await guarded(() =>
      database
        .update(session)
        .set({ lastUsedAt: now, expiresAt: moved })
        .where(and(eq(session.id, id), lte(session.expiresAt, new Date(moved.getTime() - REFRESH_MS))))
        .returning({ expiresAt: session.expiresAt }),
    );
    // Nothing written: another request moved it at least as far already. The end read above stands for this answer.
    if (written) expiresAt = written.expiresAt;
  }
  return { accountId: found.accountId, playerId: found.playerId, expiresAt };
}

/** A write refused because its session was signed out, or ended, before the write could be made. */
export class SignedOutError extends Error {
  constructor() {
    super("the session has ended");
    this.name = "SignedOutError";
  }
}

/**
 * Runs `write` in a transaction that holds the row of `token`'s session (FOR SHARE) until the write commits, and
 * rejects with SignedOutError, running nothing, when that session is gone or has ended (docs/sign-in-design.md,
 * section 7). A sign-out deletes the row, so it waits for a write already holding it, and a write that comes after it
 * finds nothing: a guess still in flight when its browser signs out lands before the sign-out, or not at all, never in
 * the account afterwards.
 */
export async function whileSignedIn<T>(token: string, deps: SessionDeps & { db?: Db }, write: (tx: Tx) => Promise<T>): Promise<T> {
  const now = (deps.now ?? (() => new Date()))();
  const database = deps.db ?? defaultDb();
  const id = sessionId(token);
  return database.transaction(async (tx) => {
    const held = await guarded(() =>
      tx.select({ id: session.id }).from(session).where(and(eq(session.id, id), gt(session.expiresAt, now))).for("share").limit(1),
    );
    if (held.length === 0) throw new SignedOutError();
    return write(tx);
  });
}

/** Ends the session of `token`, if there is one. A malformed token ends nothing. */
export async function invalidateSession(token: string | undefined, deps: SessionDeps = {}): Promise<void> {
  if (token === undefined || !SESSION_TOKEN.test(token)) return;
  const database = deps.db ?? defaultDb();
  await guarded(() => database.delete(session).where(eq(session.id, sessionId(token))));
}

/** Ends every session of `accountId` ("sign out everywhere"), and no other account's. */
export async function invalidateAccountSessions(accountId: string, deps: SessionDeps = {}): Promise<void> {
  const database = deps.db ?? defaultDb();
  await guarded(() => database.delete(session).where(eq(session.accountId, accountId)));
}

/** Deletes every session that has ended by now; returns how many. For a daily clean-up (section 4). */
export async function deleteExpiredSessions(deps: SessionDeps = {}): Promise<number> {
  const now = (deps.now ?? (() => new Date()))();
  const database = deps.db ?? defaultDb();
  const gone = await guarded(() => database.delete(session).where(lte(session.expiresAt, now)).returning({ id: session.id }));
  return gone.length;
}

/**
 * The session cookie's attributes for a session ending at `expiresAt`: HttpOnly, Secure, SameSite=Lax, Path=/, no
 * Domain, not partitioned (unlike the player cookie, so a session never works in a frame under another site), and a
 * Max-Age that runs to the session's end, in whole seconds rounded down, so the cookie never outlasts the session.
 */
export function sessionCookieOptions(expiresAt: Date, now: Date): CookieOptions {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000));
  return { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge };
}

/** The attributes that expire the session cookie: the same ones, with an age of zero. */
export function expiredSessionCookie(): CookieOptions {
  return { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 };
}
