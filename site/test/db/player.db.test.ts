// The anonymous player against the database (getOrCreatePlayer in src/server/player.ts), each test in a database of
// its own (test/db/helpers.ts) and with a stand-in cookie store (test/cookie-jar.ts) that records what is set.
// Needs Postgres: `docker compose up -d --wait` in site/.
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, test } from "vitest";
import type { Db } from "../../src/server/db/client";
import { player } from "../../src/server/db/schema";
import { PLAYER_COOKIE, PLAYER_COOKIE_OPTIONS, getOrCreatePlayer, readPlayer, signPlayer } from "../../src/server/player";
import { cookieJar } from "../cookie-jar";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);

// Test secrets, made up for these tests: 40 and 39 characters.
const SECRET = "test-secret-for-the-player-cookie-tests!";
const OTHER = "another-test-secret-for-the-cookie-test";

async function playerIds(db: Db): Promise<string[]> {
  return (await db.select({ id: player.id }).from(player)).map((r) => r.id).sort();
}

/** A player made the way a first visit makes one, and the cookie value it was given. */
async function firstVisit(db: Db): Promise<{ id: string; cookie: string }> {
  const { jar, set } = cookieJar();
  const { id } = await getOrCreatePlayer({ db, secret: SECRET, cookies: jar });
  return { id, cookie: set[0].value };
}

describe("getOrCreatePlayer", () => {
  test("with no cookie, makes a new player and sets the cookie", async () => {
    await withDb(async (db) => {
      const { jar, set } = cookieJar();
      const { id, isNew } = await getOrCreatePlayer({ db, secret: SECRET, cookies: jar });
      expect(isNew).toBe(true);
      expect(await playerIds(db)).toEqual([id]);
      expect(set).toHaveLength(1);
      expect(set[0].name).toBe(PLAYER_COOKIE);
      expect(readPlayer(set[0].value, SECRET)).toBe(id);
      expect(set[0].options).toEqual(PLAYER_COOKIE_OPTIONS);
    });
  });

  test("a valid cookie for an existing player returns it with isNew: false and sets the same cookie again with every attribute", async () => {
    await withDb(async (db) => {
      const first = await firstVisit(db);
      const { jar, set } = cookieJar({ [PLAYER_COOKIE]: first.cookie });
      expect(await getOrCreatePlayer({ db, secret: SECRET, cookies: jar })).toEqual({ id: first.id, isNew: false });
      // Set again so its expiry slides: same name, the value unchanged, and the attributes it was created with.
      expect(set).toEqual([{ name: PLAYER_COOKIE, value: first.cookie, options: PLAYER_COOKIE_OPTIONS }]);
      expect(set[0].options).toEqual({ httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 63_072_000 });
      expect(await playerIds(db)).toEqual([first.id]);
    });
  });

  test("a valid cookie whose player row is gone gets a new player", async () => {
    await withDb(async (db) => {
      const first = await firstVisit(db);
      await db.delete(player).where(eq(player.id, first.id));
      const { jar, set } = cookieJar({ [PLAYER_COOKIE]: first.cookie });
      const { id, isNew } = await getOrCreatePlayer({ db, secret: SECRET, cookies: jar });
      expect(isNew).toBe(true);
      expect(id).not.toBe(first.id);
      expect(await playerIds(db)).toEqual([id]);
      expect(set).toHaveLength(1);
      expect(readPlayer(set[0].value, SECRET)).toBe(id);
    });
  });

  test("a cookie signed with another secret gets a new player, even when it names a player that exists", async () => {
    await withDb(async (db) => {
      const first = await firstVisit(db);
      const { jar, set } = cookieJar({ [PLAYER_COOKIE]: signPlayer(first.id, OTHER) });
      const { id, isNew } = await getOrCreatePlayer({ db, secret: SECRET, cookies: jar });
      expect(isNew).toBe(true);
      expect(id).not.toBe(first.id);
      expect(await playerIds(db)).toEqual([first.id, id].sort());
      expect(set).toHaveLength(1);
      expect(readPlayer(set[0].value, SECRET)).toBe(id);
    });
  });

  test("two calls with no cookie, one after the other or at once, make different players (cookies blocked)", async () => {
    await withDb(async (db) => {
      const visit = () => getOrCreatePlayer({ db, secret: SECRET, cookies: cookieJar().jar });
      const one = await visit();
      const two = await visit();
      const [three, four] = await Promise.all([visit(), visit()]);
      const ids = [one, two, three, four].map((p) => p.id);
      expect([one, two, three, four].every((p) => p.isNew)).toBe(true);
      expect(new Set(ids).size).toBe(4);
      expect(await playerIds(db)).toEqual([...ids].sort());
    });
  });
});
