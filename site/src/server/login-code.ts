// The emailed sign-in code and the sign-in rate limits (docs/sign-in-design.md, sections 3.1 and 5). Server only.
//
// A code is 6 digits from crypto.randomInt. The database keeps only codeHash: an HMAC-SHA256, under the server's
// secret, of the address and the code together, so a code proves only the address it was sent to (a lesson from
// Peter's other app, where a code kept against the account confirmed an address it was never sent to). One code per
// address and purpose (sign-in or deletion): a new one replaces the old. It is good for CODE_TTL_MS and MAX_ATTEMPTS tries, and checkCode counts the try
// and spends the code in the one UPDATE that compares it, so racing tries can never get more than five between them.
//
// The limits are counted in Postgres, in the statement that counts them (countHit), so a restart or two requests at
// once cannot get past them. What they count is stored only as an HMAC (limitKey), never an address. Windows are fixed
// and aligned to the epoch, so a day is a UTC day.
//
// No new secret: both HMACs use PLAYER_COOKIE_SECRET with a label of their own, as spreadKey does, so neither can ever
// equal a cookie's signature. Nothing here logs.
import "server-only";
import { createHmac, randomInt } from "node:crypto";
import { and, eq, gt, isNull, lt, lte, sql } from "drizzle-orm";
import { db as defaultDb } from "./db/client";
import type { Db } from "./db/client";
import { authLimit, loginCode } from "./db/schema";
import { checkSecret } from "./env";
import { deleteExpiredSessions } from "./session";

/** How long a code is good for: 10 minutes, as NIST SP 800-63B allows for an out-of-band secret. */
export const CODE_TTL_MS = 10 * 60_000;

/** How many tries a code allows. */
export const MAX_ATTEMPTS = 5;

/** How long a code's row is kept, used or not: 24 hours (section 4). */
export const CODE_KEEP_MS = 24 * 60 * 60_000;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** One limit: at most `max` in each window of `windowMs`. */
export type SignInLimit = { max: number; windowMs: number };

/** Section 5's limits. Tests pass their own, smaller. */
export const SIGN_IN_LIMITS = {
  /** Codes sent to one address: 3 per 15 minutes. */
  addressShort: { max: 3, windowMs: 15 * MINUTE },
  /** Codes sent to one address: 10 a day. */
  addressDay: { max: 10, windowMs: DAY },
  /** Codes asked for from one client address: 10 an hour. */
  ipCodes: { max: 10, windowMs: HOUR },
  /**
   * Codes asked for from one client network a day: 20, so a few addresses cannot use up the site's cap. Counted by
   * network (an IPv6 client by its /48, ipNetwork), so rotating through one network's addresses does not help.
   */
  ipCodesDay: { max: 20, windowMs: DAY },
  /** Codes checked from one client address, across all codes: 30 an hour. */
  ipChecks: { max: 30, windowMs: HOUR },
  /** Codes sent by the whole site: 500 a day, then an alert to the contact address. */
  siteDay: { max: 500, windowMs: DAY },
} satisfies Record<string, SignInLimit>;

export type SignInLimits = typeof SIGN_IN_LIMITS;

/** The limit kinds a sign-in code is counted under, short and day, by its address. */
export const SIGN_IN_COUNTED = ["address-short", "address-day"] as const;

/**
 * The limit kinds a deletion code is counted under, short and day, by the account's id, not its address: so nobody can
 * block a deletion by asking for sign-in codes to the account's address (the feature's security review).
 */
export const DELETE_COUNTED = ["delete-short", "delete-day"] as const;

/** What the codes and limits work with; each defaults to the real one. */
export type CodeDeps = { db?: Db; secret?: string; now?: () => Date };

/**
 * What a code is for: signing in, or deleting the account it was sent to (section 9). The purpose is in the code's HMAC,
 * so a code proves only the one thing it was sent for: a sign-in code cannot delete an account, and a deletion code
 * cannot sign in.
 */
export type CodePurpose = "sign-in" | "delete";

/** The HMAC label of each purpose. The sign-in label is the one codes were first stored under. */
const CODE_LABEL: Record<CodePurpose, string> = { "sign-in": "globeyear login code", delete: "globeyear delete code" };

/**
 * The network a client address is counted by for the daily cap: an IPv4 address as it is, and an IPv6 client (which
 * clientIp in src/server/http.ts already gives as its /64, written like `2001:db8:1::/64`) by its /48, the block one
 * site is usually given. Anything else (`unknown`) as it is.
 */
export function ipNetwork(client: string): string {
  const match = /^([0-9a-f:]*)::\/64$/.exec(client);
  if (match === null) return client;
  const groups = match[1] === "" ? [] : match[1].split(":");
  while (groups.length < 3) groups.push("0");
  return `${groups.slice(0, 3).join(":")}::/48`;
}

/** A new code: 6 digits, each from a cryptographic source, leading zeros kept. */
export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/**
 * What is stored in place of `code` sent to `email` for `purpose`: an HMAC of all three, so it matches only for that
 * address and that purpose.
 */
export function codeHash(email: string, code: string, secret: string, purpose: CodePurpose = "sign-in"): string {
  checkSecret(secret);
  return createHmac("sha256", secret).update(`${CODE_LABEL[purpose]}\n${email}\n${code}`, "utf8").digest("base64url");
}

/** The stored key of limit `kind` for `subject` (an address, a client's network, "site"): an HMAC, never the subject. */
export function limitKey(kind: string, subject: string, secret: string): string {
  checkSecret(secret);
  return createHmac("sha256", secret).update(`globeyear sign-in limit\n${kind}\n${subject}`, "utf8").digest("base64url");
}

/**
 * Counts one hit against `limit` for `kind` and `subject` in the current window, and returns the count after it, in
 * one statement: an insert of the window's row, or an increment of it.
 */
export async function countHit(kind: string, subject: string, limit: SignInLimit, deps: CodeDeps & { secret: string }): Promise<number> {
  const now = (deps.now ?? (() => new Date()))();
  const database = deps.db ?? defaultDb();
  const start = Math.floor(now.getTime() / limit.windowMs) * limit.windowMs;
  const [row] = await database
    .insert(authLimit)
    .values({ key: limitKey(kind, subject, deps.secret), windowStart: new Date(start), expiresAt: new Date(start + limit.windowMs), count: 1 })
    .onConflictDoUpdate({ target: [authLimit.key, authLimit.windowStart], set: { count: sql`${authLimit.count} + 1` } })
    .returning({ count: authLimit.count });
  return row.count;
}

/**
 * Makes a new code for `email` and `purpose`, replacing any code it had for that purpose (a code for the other purpose
 * stays), and returns it, to be emailed. Only its HMAC is stored.
 */
export async function issueCode(email: string, deps: CodeDeps & { secret: string }, purpose: CodePurpose = "sign-in"): Promise<string> {
  const now = (deps.now ?? (() => new Date()))();
  const database = deps.db ?? defaultDb();
  const code = newCode();
  const values = { codeHash: codeHash(email, code, deps.secret, purpose), createdAt: now, expiresAt: new Date(now.getTime() + CODE_TTL_MS), attempts: 0, usedAt: null };
  await database
    .insert(loginCode)
    .values({ email, purpose, ...values })
    .onConflictDoUpdate({ target: [loginCode.email, loginCode.purpose], set: values });
  return code;
}

/**
 * Whether `code` is the good code of `email`, spending it if so. One UPDATE counts the try and compares it: it touches
 * the row only while the code is unused, unexpired and under MAX_ATTEMPTS tries, adds one try, and marks the code used
 * when the HMAC matches. So no read-then-write: two tries at once are counted twice, and a right code sent twice at
 * once signs in once. A code is checked only against the code for its own purpose, and a code for the other purpose
 * is a wrong try. A code not in the form of 6 digits is false
 * without a try counted.
 */
export async function checkCode(email: string, code: string, deps: CodeDeps & { secret: string }, purpose: CodePurpose = "sign-in"): Promise<boolean> {
  if (!/^\d{6}$/.test(code)) return false;
  const now = (deps.now ?? (() => new Date()))();
  const database = deps.db ?? defaultDb();
  const hash = codeHash(email, code, deps.secret, purpose);
  const [row] = await database
    .update(loginCode)
    .set({
      attempts: sql`${loginCode.attempts} + 1`,
      usedAt: sql`case when ${loginCode.codeHash} = ${hash} then ${now.toISOString()}::timestamptz else null end`,
    })
    .where(and(eq(loginCode.email, email), eq(loginCode.purpose, purpose), isNull(loginCode.usedAt), gt(loginCode.expiresAt, now), lt(loginCode.attempts, MAX_ATTEMPTS)))
    .returning({ usedAt: loginCode.usedAt });
  return row !== undefined && row.usedAt !== null;
}

/** Removes codes over CODE_KEEP_MS old, limit counters whose window has ended, and sessions that have ended. */
export async function sweep(deps: CodeDeps = {}): Promise<void> {
  const now = (deps.now ?? (() => new Date()))();
  const database = deps.db ?? defaultDb();
  await database.delete(loginCode).where(lte(loginCode.createdAt, new Date(now.getTime() - CODE_KEEP_MS)));
  await database.delete(authLimit).where(lte(authLimit.expiresAt, now));
  await deleteExpiredSessions({ db: database, now: () => now });
}
