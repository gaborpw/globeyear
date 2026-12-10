// What happens once a sign-in is proved (docs/sign-in-design.md, sections 6.1 and 6.3): the browser's anonymous games
// join a new account, or are dropped when the account already exists, and the browser gets a new session. Server only.
// The proof itself (the emailed code) is checked before this is called, by the code-check route; this never proves
// anything, and is given only an address that was.
//
// The device's anonymous player P comes only from the signed anonymous cookie of this request, read here, never from
// the request's body or any parameter, and only when P has no account (as in getOrCreatePlayer). So a second account
// can never move or delete anyone else's games: a forged cookie names nobody, and another account's player is refused.
//
// - A new account gets a new player Q. P's results, random puzzles and random sets move to Q, and P is deleted, all in the one
//   transaction that makes the account: signing up loses no game, and any old copy of P's cookie now names nobody.
// - An existing account wins (Peter, section 13, Q3): P is deleted with its results, and the browser plays as the
//   account's player. Others' results on P's random puzzles stay, with the puzzle's owner emptied (migration 0003).
// - A browser already signed in is signed out of that session first, in the same transaction, and its account's
//   player is never P (it has an account), so signing in to B never moves A's games.
//
// Two sign-ins at once are safe. P's row is locked first, so a second sign-in from the same browser waits and then
// finds P gone. Two browsers signing up the same address meet on the account's unique email: the second waits for the
// first, finds its account, and goes the existing-account way.
//
// Nothing here logs. The address is checked to be lower-case and shaped like the account table's rule before anything
// is read or written; the error names the rule, never the address.
import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { cookies as requestCookies } from "next/headers";
import { db as defaultDb } from "./db/client";
import type { Db } from "./db/client";
import { account, player, puzzle, randomSet, result } from "./db/schema";
import { checkSecret, playerSecret } from "./env";
import { LEGACY_PLAYER_COOKIES, LEGACY_PLAYER_COOKIE_EXPIRED, PLAYER_COOKIE, PLAYER_COOKIE_OPTIONS, readPlayer } from "./player";
import type { CookieJar } from "./player";
import { SESSION_COOKIE, createSession, invalidateSession, sessionCookieOptions } from "./session";

/** What completeSignIn works with; each defaults to the real one. Tests pass their own. */
export type SignInDeps = { db?: Db; secret?: string; cookies?: CookieJar; now?: () => Date };

/**
 * A finished sign-in: the account, its player, whether the account is new, how many of the browser's results joined
 * it (0 for an existing account, whose browser games are dropped), and when the new session ends.
 */
export type SignedIn = { accountId: string; playerId: string; created: boolean; joined: number; expiresAt: Date };

/** An address as the account table keeps it: lower-case, one @ with something on each side, no space, 254 at most. */
const ACCOUNT_EMAIL = /^[^@\s]+@[^@\s]+$/;

/** Whether `email` is already in the form the account table keeps (its account_email_check). */
export function isAccountEmail(email: string): boolean {
  return email.length <= 254 && email === email.toLowerCase() && ACCOUNT_EMAIL.test(email);
}

/**
 * Signs this browser in to the account of `email`, an address the caller has just proved, lower-cased: makes the
 * account if there is none, joins or drops the browser's anonymous games (see the top of this file), and starts a new
 * session. Then sets the session cookie and expires the anonymous cookie, under both its names.
 *
 * As getPlayer: the cookie store is asked for first, then the secret is checked, then the address, before any cookie is
 * read or the database is touched. Cookies are set only once the transaction has committed, so a failure sets none.
 */
export async function completeSignIn(email: string, deps: SignInDeps = {}): Promise<SignedIn> {
  const jar = deps.cookies ?? (await requestCookies());
  const secret = checkSecret(deps.secret ?? playerSecret());
  if (!isAccountEmail(email)) throw new Error("completeSignIn needs a proved address, lower-cased, as the account table keeps it");
  const database = deps.db ?? defaultDb();
  const now = (deps.now ?? (() => new Date()))();

  const sessionToken = jar.get(SESSION_COOKIE)?.value;
  // Every name, as getOrCreatePlayer reads them; each is used only if it names an anonymous player (checked below).
  const candidates = [PLAYER_COOKIE, ...LEGACY_PLAYER_COOKIES]
    .map((name) => jar.get(name)?.value)
    .map((value) => readPlayer(value, secret))
    .filter((id): id is string => id !== null);

  const signedIn = await database.transaction(async (tx) => {
    // Signed out of whatever session this browser had, before anything else.
    await invalidateSession(sessionToken, { db: tx });

    // The browser's anonymous player, locked so a second sign-in from this browser waits for this one.
    let device: string | null = null;
    for (const id of candidates) {
      const [found] = await tx
        .select({ id: player.id })
        .from(player)
        .leftJoin(account, eq(account.playerId, player.id))
        .where(and(eq(player.id, id), isNull(account.id)))
        .for("update", { of: player })
        .limit(1);
      if (found) {
        device = found.id;
        break;
      }
    }

    // Held FOR SHARE until the session is made: a deletion of this account (deleteAccount, FOR UPDATE) waits for this
    // sign-in, or this waits for it and then finds no account and makes a new one, rather than failing on the
    // session's foreign key after the code was spent.
    let [existing] = await tx
      .select({ id: account.id, playerId: account.playerId })
      .from(account)
      .where(eq(account.email, email))
      .for("share")
      .limit(1);
    let created = false;
    let joined = 0;

    if (!existing) {
      const [fresh] = await tx.insert(player).values({}).returning({ id: player.id });
      // Another sign-up of this address may be under way: this waits for it, and makes no account if it made one.
      const [made] = await tx
        .insert(account)
        .values({ playerId: fresh.id, email })
        .onConflictDoNothing({ target: account.email })
        .returning({ id: account.id, playerId: account.playerId });
      if (made) {
        existing = made;
        created = true;
        if (device !== null) {
          const moved = await tx.update(result).set({ playerId: made.playerId }).where(eq(result.playerId, device)).returning({ id: result.id });
          joined = moved.length;
          await tx.update(puzzle).set({ playerId: made.playerId }).where(eq(puzzle.playerId, device));
          await tx.update(randomSet).set({ playerId: made.playerId }).where(eq(randomSet.playerId, device));
        }
      } else {
        // Lost the race: the other sign-up's account stands, and this one's player is not needed.
        await tx.delete(player).where(eq(player.id, fresh.id));
        [existing] = await tx
          .select({ id: account.id, playerId: account.playerId })
          .from(account)
          .where(eq(account.email, email))
          .for("share")
          .limit(1);
        if (!existing) throw new Error("the account of a sign-up that won the race is not there");
      }
    }

    // The device's anonymous player goes: emptied into the new account, or dropped for the existing one.
    if (device !== null) await tx.delete(player).where(eq(player.id, device));

    const started = await createSession(existing.id, { db: tx, now: () => now });
    return { accountId: existing.id, playerId: existing.playerId, created, joined, ...started };
  });

  jar.set(SESSION_COOKIE, signedIn.token, sessionCookieOptions(signedIn.expiresAt, now));
  jar.set(PLAYER_COOKIE, "", { ...PLAYER_COOKIE_OPTIONS, maxAge: 0 });
  for (const name of LEGACY_PLAYER_COOKIES) jar.set(name, "", LEGACY_PLAYER_COOKIE_EXPIRED);
  return { accountId: signedIn.accountId, playerId: signedIn.playerId, created: signedIn.created, joined: signedIn.joined, expiresAt: signedIn.expiresAt };
}
