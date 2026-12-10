// Joining a device to an account at sign-in (src/server/sign-in.ts; docs/sign-in-design.md, sections 6.1 and 6.3),
// against the database. A new account takes the device's anonymous games; an existing account wins and the device's
// anonymous games are deleted (Peter, section 13, Q3). Most tests are someone trying what section 6.3 says must not
// happen: a forged cookie, another account's player, a browser already signed in elsewhere, two sign-ins at once.
// Each test has a database of its own (test/db/helpers.ts). Needs Postgres: `docker compose up -d --wait` in site/.
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, test } from "vitest";
import type { Db } from "../../src/server/db/client";
import { account, player, puzzle, randomSet, result, session } from "../../src/server/db/schema";
import { LEGACY_PLAYER_COOKIES, PLAYER_COOKIE, getOrCreatePlayer, signPlayer } from "../../src/server/player";
import { SESSION_COOKIE, createSession, sessionCookieOptions, validateSession } from "../../src/server/session";
import { completeSignIn } from "../../src/server/sign-in";
import { cookieJar } from "../cookie-jar";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);

// A test secret, made up for these tests: 40 characters.
const SECRET = "test-secret-for-the-sign-in-db-tests!!!!";
const NOW = new Date("2027-03-01T12:00:00Z");
const MAP = "m0f3a5c7e9b1d";

async function newPlayer(db: Db): Promise<string> {
  const [row] = await db.insert(player).values({}).returning({ id: player.id });
  return row.id;
}

/** An account for `email` with a player of its own. */
async function newAccount(db: Db, email: string): Promise<{ accountId: string; playerId: string }> {
  const playerId = await newPlayer(db);
  const [a] = await db.insert(account).values({ playerId, email }).returning({ id: account.id });
  return { accountId: a.id, playerId };
}

/** A random puzzle owned by `playerId`, and that player's result on it. */
async function randomGame(db: Db, playerId: string, guessYear = 1960): Promise<{ puzzleId: string; resultId: string }> {
  const [p] = await db
    .insert(puzzle)
    .values({ kind: "random", mapId: MAP, year: 1962, viewLon: -40, viewLat: 5, playerId })
    .returning({ id: puzzle.id });
  const resultId = await resultOn(db, playerId, p.id, guessYear);
  return { puzzleId: p.id, resultId };
}

/** `playerId`'s result on puzzle `puzzleId`. */
async function resultOn(db: Db, playerId: string, puzzleId: string, guessYear = 1960): Promise<string> {
  const [r] = await db
    .insert(result)
    .values({ playerId, puzzleId, guessYear, distance: 2, score: 90, localDate: "2027-02-28", tookMs: 4000 })
    .returning({ id: result.id });
  return r.id;
}

async function playerExists(db: Db, id: string): Promise<boolean> {
  return (await db.select({ id: player.id }).from(player).where(eq(player.id, id))).length === 1;
}

async function resultsOf(db: Db, playerId: string): Promise<string[]> {
  return (await db.select({ id: result.id }).from(result).where(eq(result.playerId, playerId))).map((r) => r.id).sort();
}

/** A browser holding the anonymous cookie of `playerId` (signed with SECRET), and any other cookies given. */
function device(playerId: string | null, more: Record<string, string> = {}) {
  return cookieJar({ ...(playerId === null ? {} : { [PLAYER_COOKIE]: signPlayer(playerId, SECRET) }), ...more });
}

const deps = (db: Db, jar: ReturnType<typeof cookieJar>["jar"]) => ({ db, secret: SECRET, cookies: jar, now: () => NOW });

/** The session token the sign-in set, from the cookies it set. */
function sessionTokenSet(set: ReturnType<typeof cookieJar>["set"]): string {
  const cookie = set.find((c) => c.name === SESSION_COOKIE);
  if (!cookie) throw new Error("no session cookie set");
  return cookie.value;
}

describe("a new account", () => {
  test("takes the device's anonymous games into a new player; the anonymous player is gone", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      const games = [await randomGame(db, p, 1950), await randomGame(db, p, 1970)];
      const { jar, set } = device(p);

      const signedIn = await completeSignIn("new@example.com", deps(db, jar));

      expect(signedIn.created).toBe(true);
      expect(signedIn.joined).toBe(2);
      expect(signedIn.playerId).not.toBe(p);
      const [a] = await db.select().from(account).where(eq(account.email, "new@example.com"));
      expect(a).toMatchObject({ id: signedIn.accountId, playerId: signedIn.playerId });
      expect(await playerExists(db, p)).toBe(false);
      expect(await resultsOf(db, signedIn.playerId)).toEqual(games.map((g) => g.resultId).sort());
      const owners = await db.select({ playerId: puzzle.playerId }).from(puzzle);
      expect(owners.every((o) => o.playerId === signedIn.playerId)).toBe(true);

      // the session cookie names a good session of the new account
      const token = sessionTokenSet(set);
      expect(await validateSession(token, { db, now: () => NOW })).toMatchObject({ accountId: a.id, playerId: signedIn.playerId });
      const cookie = set.find((c) => c.name === SESSION_COOKIE)!;
      expect(cookie.options).toEqual(sessionCookieOptions(signedIn.expiresAt, NOW));
      // and the anonymous cookie is expired
      expect(set).toContainEqual(expect.objectContaining({ name: PLAYER_COOKIE, value: "", options: expect.objectContaining({ maxAge: 0 }) }));
    });
  });

  test("takes the device's random sets of five too, with their puzzles and results", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      const [set] = await db.insert(randomSet).values({ playerId: p, era: "modern" }).returning({ id: randomSet.id });
      const [round] = await db
        .insert(puzzle)
        .values({ kind: "random", mapId: MAP, year: 1962, viewLon: -40, viewLat: 5, playerId: p, setId: set.id, roundNo: 1 })
        .returning({ id: puzzle.id });
      const played = await resultOn(db, p, round.id);
      const { jar } = device(p);

      const signedIn = await completeSignIn("sets@example.com", deps(db, jar));

      expect(signedIn.joined).toBe(1);
      expect(await db.select({ playerId: randomSet.playerId }).from(randomSet)).toEqual([{ playerId: signedIn.playerId }]);
      expect(await db.select({ id: puzzle.id, playerId: puzzle.playerId }).from(puzzle)).toEqual([{ id: round.id, playerId: signedIn.playerId }]);
      expect(await resultsOf(db, signedIn.playerId)).toEqual([played]);
    });
  });

  test("with no anonymous cookie, the account gets a new empty player", async () => {
    await withDb(async (db) => {
      const { jar } = device(null);
      const signedIn = await completeSignIn("fresh@example.com", deps(db, jar));
      expect(signedIn).toMatchObject({ created: true, joined: 0 });
      expect(await resultsOf(db, signedIn.playerId)).toEqual([]);
    });
  });

  test("an old copy of the device's anonymous cookie, kept from before sign-up, gets a new empty player, never the account's", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      await randomGame(db, p);
      const { jar } = device(p);
      const signedIn = await completeSignIn("kept@example.com", deps(db, jar));

      const { jar: oldCopy } = device(p);
      const again = await getOrCreatePlayer({ db, secret: SECRET, cookies: oldCopy });
      expect(again.isNew).toBe(true);
      expect(again.id).not.toBe(p);
      expect(again.id).not.toBe(signedIn.playerId);
      expect(await resultsOf(db, again.id)).toEqual([]);
    });
  });

  test.each(LEGACY_PLAYER_COOKIES)("the old cookie name %s counts as the device's anonymous cookie too, and every name is expired", async (legacy) => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      await randomGame(db, p);
      const { jar, set } = cookieJar({ [legacy]: signPlayer(p, SECRET) });
      const signedIn = await completeSignIn("legacy@example.com", deps(db, jar));
      expect(signedIn.joined).toBe(1);
      for (const name of [PLAYER_COOKIE, ...LEGACY_PLAYER_COOKIES]) {
        expect(set).toContainEqual(expect.objectContaining({ name, value: "", options: expect.objectContaining({ maxAge: 0 }) }));
      }
    });
  });
});

describe("an existing account wins", () => {
  test("the device's anonymous player and its games are deleted; the account's games are untouched", async () => {
    await withDb(async (db) => {
      const { accountId, playerId: q } = await newAccount(db, "old@example.com");
      const kept = await randomGame(db, q);
      const p = await newPlayer(db);
      const dropped = await randomGame(db, p);
      // someone else's result on the device's random puzzle stays, with the puzzle, owner emptied (migration 0003)
      const other = await newPlayer(db);
      const othersResult = await resultOn(db, other, dropped.puzzleId);
      const { jar, set } = device(p);

      const signedIn = await completeSignIn("old@example.com", deps(db, jar));

      expect(signedIn).toMatchObject({ created: false, joined: 0, accountId, playerId: q });
      expect(await playerExists(db, p)).toBe(false);
      expect(await resultsOf(db, q)).toEqual([kept.resultId]);
      expect(await resultsOf(db, other)).toEqual([othersResult]);
      const [puzzleLeft] = await db.select({ playerId: puzzle.playerId }).from(puzzle).where(eq(puzzle.id, dropped.puzzleId));
      expect(puzzleLeft.playerId).toBeNull();
      expect(await validateSession(sessionTokenSet(set), { db, now: () => NOW })).toMatchObject({ accountId, playerId: q });
    });
  });

  test("a second device with no anonymous cookie just gets a session", async () => {
    await withDb(async (db) => {
      const { accountId, playerId } = await newAccount(db, "two@example.com");
      const { jar } = device(null);
      expect(await completeSignIn("two@example.com", deps(db, jar))).toMatchObject({ created: false, accountId, playerId });
    });
  });
});

describe("what it must not allow (section 6.3)", () => {
  test("a forged anonymous cookie naming someone else's player moves and deletes nothing of theirs", async () => {
    await withDb(async (db) => {
      const victim = await newPlayer(db);
      const games = [await randomGame(db, victim)];
      const forged = `${victim}.${"A".repeat(43)}`;
      const { jar } = cookieJar({ [PLAYER_COOKIE]: forged });

      const signedIn = await completeSignIn("attacker@example.com", deps(db, jar));

      expect(signedIn.joined).toBe(0);
      expect(await playerExists(db, victim)).toBe(true);
      expect(await resultsOf(db, victim)).toEqual(games.map((g) => g.resultId));
    });
  });

  test("a validly signed cookie of another account's player is never merged or deleted", async () => {
    await withDb(async (db) => {
      const b = await newAccount(db, "b@example.com");
      const bGames = [await randomGame(db, b.playerId)];
      // B's player's own old anonymous cookie, from before B signed up
      const { jar } = device(b.playerId);

      const toNew = await completeSignIn("c@example.com", deps(db, jar));
      expect(toNew.joined).toBe(0);
      const { jar: again } = device(b.playerId);
      await completeSignIn("a@example.com", deps(db, again));
      await newAccount(db, "d@example.com");
      const { jar: third } = device(b.playerId);
      await completeSignIn("d@example.com", deps(db, third));

      expect(await playerExists(db, b.playerId)).toBe(true);
      expect(await resultsOf(db, b.playerId)).toEqual(bGames.map((g) => g.resultId));
      const [stillB] = await db.select().from(account).where(eq(account.id, b.accountId));
      expect(stillB.playerId).toBe(b.playerId);
    });
  });

  test("a browser signed in to account A that signs in to B is signed out of A first, and A's games stay A's", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "a@example.com");
      const aGames = [await randomGame(db, a.playerId)];
      const aSession = await createSession(a.accountId, { db, now: () => NOW });
      const b = await newAccount(db, "b@example.com");
      const { jar } = cookieJar({ [SESSION_COOKIE]: aSession.token });

      const signedIn = await completeSignIn("b@example.com", deps(db, jar));

      expect(signedIn).toMatchObject({ accountId: b.accountId, playerId: b.playerId, joined: 0 });
      expect(await validateSession(aSession.token, { db, now: () => NOW })).toBeNull();
      expect(await resultsOf(db, a.playerId)).toEqual(aGames.map((g) => g.resultId));
      expect(await resultsOf(db, b.playerId)).toEqual([]);
    });
  });

  test("signing in to a new account from a browser signed in to A does not move A's games either", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "a@example.com");
      const aGames = [await randomGame(db, a.playerId)];
      const aSession = await createSession(a.accountId, { db, now: () => NOW });
      const { jar } = cookieJar({ [SESSION_COOKIE]: aSession.token, [PLAYER_COOKIE]: signPlayer(a.playerId, SECRET) });

      const signedIn = await completeSignIn("brand-new@example.com", deps(db, jar));

      expect(signedIn).toMatchObject({ created: true, joined: 0 });
      expect(await resultsOf(db, a.playerId)).toEqual(aGames.map((g) => g.resultId));
      expect(await validateSession(aSession.token, { db, now: () => NOW })).toBeNull();
    });
  });

  test("an address that is not lower-case or not an address is refused before anything is written", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      await randomGame(db, p);
      for (const bad of ["Mixed@Example.com", " a@example.com", "no-at-sign", "", `${"a".repeat(250)}@example.com`]) {
        const { jar, set } = device(p);
        await expect(completeSignIn(bad, deps(db, jar)), JSON.stringify(bad)).rejects.toThrow();
        expect(set).toEqual([]);
      }
      expect(await playerExists(db, p)).toBe(true);
      expect(await db.select().from(account)).toEqual([]);
      expect(await db.select().from(session)).toEqual([]);
    });
  });

  test("the secret is checked before any cookie is read or the database is touched", async () => {
    let read = 0;
    const jar = {
      get: () => {
        read++;
        return undefined;
      },
      set: () => {},
    };
    await expect(completeSignIn("a@example.com", { db: {} as Db, secret: "short", cookies: jar, now: () => NOW })).rejects.toThrow(
      "PLAYER_COOKIE_SECRET is under",
    );
    expect(read).toBe(0);
  });
});

describe("two sign-ins at once", () => {
  test("two devices signing up the same new address make one account: the first device's games join, the other's are dropped", async () => {
    await withDb(async (db) => {
      const [p1, p2] = [await newPlayer(db), await newPlayer(db)];
      await randomGame(db, p1);
      await randomGame(db, p2);
      const [one, two] = [device(p1), device(p2)];

      const both = await Promise.all([completeSignIn("race@example.com", deps(db, one.jar)), completeSignIn("race@example.com", deps(db, two.jar))]);

      const accounts = await db.select().from(account);
      expect(accounts).toHaveLength(1);
      expect(both.map((s) => s.accountId)).toEqual([accounts[0].id, accounts[0].id]);
      expect(both.filter((s) => s.created)).toHaveLength(1);
      expect(await resultsOf(db, accounts[0].playerId)).toHaveLength(1);
      expect(await playerExists(db, p1)).toBe(false);
      expect(await playerExists(db, p2)).toBe(false);
      for (const { set } of [one, two]) expect(await validateSession(sessionTokenSet(set), { db, now: () => NOW })).not.toBeNull();
    });
  });

  test("one device signing up twice at once moves its games once, and leaves no empty account player behind", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      const games = [await randomGame(db, p), await randomGame(db, p)];
      const [one, two] = [device(p), device(p)];

      await Promise.all([completeSignIn("twice@example.com", deps(db, one.jar)), completeSignIn("twice@example.com", deps(db, two.jar))]);

      const [a] = await db.select().from(account);
      expect(await resultsOf(db, a.playerId)).toEqual(games.map((g) => g.resultId).sort());
      // only the account's player is left: no stray player from the sign-up that lost the race
      expect((await db.select({ id: player.id }).from(player)).map((r) => r.id)).toEqual([a.playerId]);
    });
  });
});
