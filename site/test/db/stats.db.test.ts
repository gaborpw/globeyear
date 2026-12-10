// A player's stats (src/server/stats.ts) and their route handler (statsGet in src/server/api.ts), against Postgres.
// Each test has a database of its own (test/db/helpers.ts), a fixed clock and the fixture catalogue (1945 to 1960).
// Needs Postgres: `docker compose up -d --wait` in site/.
//
// Most tests store results directly, so each one says exactly which days and scores a player has; one plays through
// the real rounds (getDaily, newRandom, guess) to check the stats read what the game stores.
import { fileURLToPath } from "node:url";
import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, test } from "vitest";
import { dailyGet, randomPost, statsGet } from "../../src/server/api";
import type { ApiDeps } from "../../src/server/api";
import { loadCatalogue } from "../../src/server/catalogue";
import type { Db } from "../../src/server/db/client";
import { daily, player, puzzle, result } from "../../src/server/db/schema";
import { ApiError } from "../../src/server/errors";
import { PLAYER_COOKIE } from "../../src/server/player";
import { createLimiter } from "../../src/server/ratelimit";
import { getDaily, guess, newRandom } from "../../src/server/rounds";
import type { RoundDeps } from "../../src/server/rounds";
import { getStats } from "../../src/server/stats";
import type { Stats } from "../../src/server/stats";
import { cookieJar } from "../cookie-jar";
import { viaRailway } from "../forwarded-for";
import { ANSWER_WORDS, MAP_ID_ANYWHERE, yearsIn } from "../leaks";
import { seeded } from "../seeded";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);

const FIXTURE = fileURLToPath(new URL("../fixtures/data", import.meta.url));
const catalogue = loadCatalogue(FIXTURE);
const M1 = "m0f3a5c7e9b1d";

/** The server's clock: noon UTC on 10 January 2027, day 10 of a schedule that starts on 1 January. */
const NOW = new Date("2027-01-10T12:00:00Z");
const EPOCH = "2027-01-01";
const TODAY = "2027-01-10";
// A test secret, made up for these tests: 40 characters.
const SECRET = "test-secret-for-the-stats-db-tests!!!!!!";
const SITE = "http://localhost:3000";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A new player's stats: nothing played, so no average, no best score and no days. */
const NOTHING: Stats = {
  daily: { played: 0, current: 0, best: 0, average: null, bestScore: null, buckets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], days: [] },
  random: { played: 0, average: null },
};

function deps(db: Db, extra: Partial<RoundDeps> = {}): RoundDeps {
  return { db, catalogue, dataDir: FIXTURE, now: () => NOW, epoch: EPOCH, rng: seeded(1), ...extra };
}

async function newPlayer(db: Db): Promise<string> {
  const [row] = await db.insert(player).values({}).returning({ id: player.id });
  return row.id;
}

/** Day `n`'s date: the epoch, 1 January 2027, is day 1 (n up to 31). */
const dateOf = (n: number) => `2027-01-${String(n).padStart(2, "0")}`;

/**
 * Stores `who`'s result on daily day `n`, making the day's schedule row and puzzle first when they are not there. The
 * result's local date is the day's own date, as a player playing on that day would store it.
 */
async function playDaily(db: Db, who: string, n: number, score: number, distance = 0): Promise<void> {
  await db.insert(daily).values({ number: n, mapId: M1, year: 1950, viewLon: 10.5, viewLat: 20.25 }).onConflictDoNothing();
  await db
    .insert(puzzle)
    .values({ kind: "daily", mapId: M1, year: 1950, viewLon: 10.5, viewLat: 20.25, dailyNumber: n })
    .onConflictDoNothing({ target: puzzle.dailyNumber, where: sql`kind = 'daily'` });
  const [day] = await db
    .select({ id: puzzle.id })
    .from(puzzle)
    .where(and(eq(puzzle.kind, "daily"), eq(puzzle.dailyNumber, n)));
  await db.insert(result).values({ playerId: who, puzzleId: day.id, guessYear: 1950, distance, score, localDate: dateOf(n), tookMs: 1000 });
}

/** Stores `who`'s result on a new random puzzle made for `owner` (by default `who`), and returns the puzzle's id. */
async function playRandom(db: Db, who: string, score: number, owner: string = who): Promise<string> {
  const [row] = await db
    .insert(puzzle)
    .values({ kind: "random", mapId: M1, year: 1950, viewLon: 10.5, viewLat: 20.25, playerId: owner })
    .returning({ id: puzzle.id });
  await db.insert(result).values({ playerId: who, puzzleId: row.id, guessYear: 1950, distance: 0, score, localDate: TODAY, tookMs: 1000 });
  return row.id;
}

/** The ApiError code a call fails with, or "no error". */
async function codeOf(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return "no error";
  } catch (e) {
    if (e instanceof ApiError) return e.code;
    throw e;
  }
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

describe("getStats", () => {
  test("a player with no results gets zeros and no averages, not an error", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      expect(await getStats(me, TODAY, deps(db))).toEqual(NOTHING);
      // and so does an id with no player behind it
      expect(await getStats("3f2504e0-4f89-41d3-9a0c-0305e82c3301", TODAY, deps(db))).toEqual(NOTHING);
    });
  });

  test("player B's stats do not count player A's results, even B's guess on A's own random puzzle", async () => {
    await withDb(async (db) => {
      const [a, b] = [await newPlayer(db), await newPlayer(db)];
      for (let n = 1; n <= 10; n++) await playDaily(db, a, n, 90);
      const owned = await playRandom(db, a, 80);
      await playRandom(db, a, 70);
      await playDaily(db, b, 10, 50);
      // B holds the id of A's random puzzle and guesses on it: the result is B's
      await db.insert(result).values({ playerId: b, puzzleId: owned, guessYear: 1950, distance: 0, score: 20, localDate: TODAY, tookMs: 1000 });

      expect(await getStats(b, TODAY, deps(db))).toEqual({
        daily: {
          played: 1,
          current: 1,
          best: 1,
          average: 50,
          bestScore: 50,
          buckets: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
          days: [{ date: "2027-01-10", score: 50, distance: 0, maps: 1 }],
        },
        random: { played: 1, average: 20 },
      });
      expect(await getStats(a, TODAY, deps(db))).toEqual({
        daily: {
          played: 10,
          current: 10,
          best: 10,
          average: 90,
          bestScore: 90,
          buckets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 10, 0],
          days: Array.from({ length: 10 }, (_, i) => ({ date: dateOf(i + 1), score: 90, distance: 0, maps: 1 })),
        },
        random: { played: 2, average: 75 },
      });
    });
  });

  test("buckets count the daily scores by squares filled, and add up to played", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      // squares are Math.round(score / 10): 100 and 95 fill ten, 94 nine, 66 and 65 seven, 64 six, 5 one, 4 and 0 none
      const scores = [100, 95, 94, 66, 65, 64, 5, 4, 0];
      for (const [i, score] of scores.entries()) await playDaily(db, me, i + 1, score);
      const stats = await getStats(me, TODAY, deps(db));
      expect(stats.daily.buckets).toEqual([2, 1, 0, 0, 0, 0, 1, 2, 0, 1, 2]);
      expect(stats.daily.buckets).toHaveLength(11);
      expect(sum(stats.daily.buckets)).toBe(stats.daily.played);
      expect(stats.daily.played).toBe(scores.length);
    });
  });

  test("the best score and the days played are this player's own dailies only, by their stored local date", async () => {
    await withDb(async (db) => {
      const [a, b] = [await newPlayer(db), await newPlayer(db)];
      for (const [n, score, distance] of [[3, 100, 0], [4, 98, 1], [8, 61, 18]]) await playDaily(db, a, n, score, distance);
      for (const [n, score, distance] of [[8, 86, 6], [9, 70, 12], [2, 93, 3]]) await playDaily(db, b, n, score, distance);
      // a random round of B's scores higher than any of B's dailies, and is not a day of the calendar
      await playRandom(db, b, 100);
      // a result stored with another local date than the day's (a player who changed time zone) keeps its own date
      const [late] = await db.select({ id: puzzle.id }).from(puzzle).where(and(eq(puzzle.kind, "daily"), eq(puzzle.dailyNumber, 9)));
      await db.insert(result).values({ playerId: a, puzzleId: late.id, guessYear: 1950, distance: 2, score: 95, localDate: "2027-01-08", tookMs: 1000 });

      const mine = (await getStats(b, TODAY, deps(db))).daily;
      expect(mine.bestScore).toBe(93);
      expect(mine.days).toEqual([
        { date: "2027-01-02", score: 93, distance: 3, maps: 1 },
        { date: "2027-01-08", score: 86, distance: 6, maps: 1 },
        { date: "2027-01-09", score: 70, distance: 12, maps: 1 },
      ]);
      const theirs = (await getStats(a, TODAY, deps(db))).daily;
      expect(theirs.bestScore).toBe(100);
      expect(theirs.days).toEqual([
        { date: "2027-01-03", score: 100, distance: 0, maps: 1 },
        { date: "2027-01-04", score: 98, distance: 1, maps: 1 },
        { date: "2027-01-08", score: 61, distance: 18, maps: 1 },
        { date: "2027-01-08", score: 95, distance: 2, maps: 1 },
      ]);
    });
  });

  test("averages are rounded to whole numbers", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      for (const [i, score] of [100, 93, 88].entries()) await playDaily(db, me, i + 1, score); // 93.67
      for (const score of [50, 51]) await playRandom(db, me, score); // 50.5
      const stats = await getStats(me, TODAY, deps(db));
      expect(stats.daily.average).toBe(94);
      expect(stats.random.average).toBe(51);
      for (const score of [0, 0]) await playRandom(db, me, score); // 101 / 4 = 25.25
      expect((await getStats(me, TODAY, deps(db))).random.average).toBe(25);
    });
  });

  test("random rounds do not count in the daily stats, and dailies do not count in the random ones", async () => {
    await withDb(async (db) => {
      const [onlyRandom, onlyDaily, both] = [await newPlayer(db), await newPlayer(db), await newPlayer(db)];
      for (const score of [100, 60, 20]) await playRandom(db, onlyRandom, score);
      for (const n of [9, 10]) await playDaily(db, onlyDaily, n, 40);
      await playDaily(db, both, 10, 100);
      for (const score of [10, 30]) await playRandom(db, both, score);

      expect(await getStats(onlyRandom, TODAY, deps(db))).toEqual({ daily: NOTHING.daily, random: { played: 3, average: 60 } });
      expect(await getStats(onlyDaily, TODAY, deps(db))).toEqual({
        daily: {
          played: 2,
          current: 2,
          best: 2,
          average: 40,
          bestScore: 40,
          buckets: [0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0],
          days: [9, 10].map((n) => ({ date: dateOf(n), score: 40, distance: 0, maps: 1 })),
        },
        random: NOTHING.random,
      });
      expect(await getStats(both, TODAY, deps(db))).toEqual({
        daily: {
          played: 1,
          current: 1,
          best: 1,
          average: 100,
          bestScore: 100,
          buckets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
          days: [{ date: "2027-01-10", score: 100, distance: 0, maps: 1 }],
        },
        random: { played: 2, average: 20 },
      });
    });
  });

  test("the current streak counts back from the player's own date over the stored dailies", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      for (const n of [4, 5, 6, 8, 9]) await playDaily(db, me, n, 70);
      const streak = async (date: string, now = NOW) => {
        const { current, best } = (await getStats(me, date, deps(db, { now: () => now }))).daily;
        return { current, best };
      };
      // day 10 not played yet: the streak runs to yesterday, days 8 and 9
      expect(await streak("2027-01-10")).toEqual({ current: 2, best: 3 });
      // a player whose date is still the 9th, behind UTC
      expect(await streak("2027-01-09")).toEqual({ current: 2, best: 3 });
      // a player whose date is already the 11th, ahead of UTC: days 10 and 11 unplayed, the streak is over
      expect(await streak("2027-01-11")).toEqual({ current: 0, best: 3 });

      await playDaily(db, me, 10, 70);
      expect(await streak("2027-01-10")).toEqual({ current: 3, best: 3 });
      expect(await streak("2027-01-11")).toEqual({ current: 3, best: 3 });
      expect(await streak("2027-01-12", new Date("2027-01-12T12:00:00Z"))).toEqual({ current: 0, best: 3 });
    });
  });

  test("the date is checked as the daily's is: more than a day off, not a real date, or before the epoch is bad_date", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      for (const date of ["2027-01-12", "2027-01-08", "2027-02-30", "not-a-date", ""]) {
        expect(await codeOf(() => getStats(me, date, deps(db))), date).toBe("bad_date");
      }
      expect(await codeOf(() => getStats(me, "2027-01-09", deps(db, { epoch: "2027-01-10" })))).toBe("bad_date");
      expect(await codeOf(() => getStats(me, "2027-01-10", deps(db, { epoch: "2027-01-10" })))).toBe("no error");
    });
  });

  test("reads what the real rounds store: a daily and a random round, each counted once in its own place", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const day = await getDaily(me, TODAY, deps(db));
      const scored = await guess(me, day.puzzleId, 1950, 4200, TODAY, deps(db));
      // a second guess at the same daily stores nothing, and counts nothing
      await guess(me, day.puzzleId, 1960, 4200, TODAY, deps(db));
      const random = await newRandom(me, deps(db));
      const other = await guess(me, random.puzzleId, 1945, 3000, TODAY, deps(db));

      const buckets = Array(11).fill(0);
      buckets[Math.round(scored.score / 10)] = 1;
      expect(await getStats(me, TODAY, deps(db))).toEqual({
        daily: {
          played: 1,
          current: 1,
          best: 1,
          average: scored.score,
          bestScore: scored.score,
          buckets,
          days: [{ date: TODAY, score: scored.score, distance: scored.distance, maps: 1 }],
        },
        random: { played: 1, average: other.score },
      });
    });
  });
});

/** A browser: the player cookie it holds, or none, and the address the platform's proxy saw. */
type Browser = { cookie?: string; ip?: string };

function setup(db: Db, extra: Partial<ApiDeps> = {}) {
  const base: ApiDeps = { ...deps(db), secret: SECRET, limiter: createLimiter(), ...extra };
  let lastSet: string[] = [];
  /** Runs one handler as `browser`, then keeps the cookie it set, as a browser that accepts cookies would. */
  async function as(browser: Browser, run: (d: ApiDeps) => Promise<Response>): Promise<Response> {
    const { jar, set } = cookieJar(browser.cookie ? { [PLAYER_COOKIE]: browser.cookie } : {});
    const answer = await run({ ...base, cookies: jar });
    if (set.length > 0) browser.cookie = set[set.length - 1].value;
    lastSet = set.map((s) => s.name);
    return answer;
  }
  return { as, setCookies: () => lastSet };
}

function get(browser: Browser, path: string): Request {
  return new Request(`${SITE}${path}`, { headers: { host: "localhost:3000", "x-forwarded-for": viaRailway(browser.ip ?? "203.0.113.10") } });
}

function postRandom(browser: Browser): Request {
  return new Request(`${SITE}/api/random`, {
    method: "POST",
    headers: { host: "localhost:3000", "x-forwarded-for": viaRailway(browser.ip ?? "203.0.113.10"), "content-type": "application/json", origin: SITE },
    body: "{}",
  });
}

const stats = (browser: Browser, query = `?date=${TODAY}`) => (d: ApiDeps) => statsGet(get(browser, `/api/stats${query}`), d);

/** The id of the player a browser's cookie names (the part before the dot). */
const idOf = (browser: Browser) => browser.cookie!.split(".")[0];

async function playerCount(db: Db): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(player);
  return row.n;
}

async function expectError(answer: Response, status: number, code: string): Promise<void> {
  expect(answer.status, code).toBe(status);
  expect(answer.headers.get("cache-control")).toBe("private, no-store");
  expect(await answer.json()).toEqual({ error: expect.any(String), code, requestId: expect.stringMatching(UUID) });
}

describe("GET /api/stats", () => {
  test("answers for the cookie's player only, whatever else the address names, and with no cookie for a new player", async () => {
    await withDb(async (db) => {
      const { as, setCookies } = setup(db);
      const [a, b]: Browser[] = [{}, {}];
      // each browser becomes a player by asking for the daily, as the page does
      for (const browser of [a, b]) expect((await as(browser, (d) => dailyGet(get(browser, `/api/daily?date=${TODAY}`), d))).status).toBe(200);
      for (let n = 1; n <= 10; n++) await playDaily(db, idOf(a), n, 90);
      await playDaily(db, idOf(b), 10, 50);

      const mine = await as(b, stats(b));
      expect(mine.status).toBe(200);
      expect(mine.headers.get("cache-control")).toBe("private, no-store");
      expect(setCookies()).toEqual([PLAYER_COOKIE]);
      const body: Stats = await mine.json();
      expect(body).toEqual(await getStats(idOf(b), TODAY, deps(db)));
      expect(body.daily.played).toBe(1);

      // naming another player in the address changes nothing: only the cookie says who is asking
      const named: Stats = await (await as(b, stats(b, `?date=${TODAY}&player=${idOf(a)}&playerId=${idOf(a)}`))).json();
      expect(named).toEqual(body);
      expect((await (await as(a, stats(a))).json()).daily.played).toBe(10);

      // no cookie: a new player, with nothing played, and the cookie set
      const before = await playerCount(db);
      const stranger: Browser = {};
      const fresh = await as(stranger, stats(stranger));
      expect(fresh.status).toBe(200);
      expect(await fresh.json()).toEqual(NOTHING);
      expect(setCookies()).toEqual([PLAYER_COOKIE]);
      expect(await playerCount(db)).toBe(before + 1);
    });
  });

  test("holds the counts and nothing else: no year, span, clue or map id", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      const view = await (await as(me, (d) => dailyGet(get(me, `/api/daily?date=${TODAY}`), d))).json();
      await guess(idOf(me), view.puzzleId, 1950, 4200, TODAY, deps(db));
      const random = await (await as(me, (d) => randomPost(postRandom(me), d))).json();
      await guess(idOf(me), random.puzzleId, 1955, 4200, TODAY, deps(db));

      const text = await (await as(me, stats(me))).text();
      const body = JSON.parse(text);
      expect(Object.keys(body).sort()).toEqual(["daily", "random"]);
      expect(Object.keys(body.daily).sort()).toEqual(["average", "best", "bestScore", "buckets", "current", "days", "played"]);
      expect(Object.keys(body.daily.days[0]).sort()).toEqual(["date", "distance", "maps", "score"]);
      expect(Object.keys(body.random).sort()).toEqual(["average", "played"]);
      expect(text).not.toMatch(MAP_ID_ANYWHERE);
      expect(text).not.toMatch(ANSWER_WORDS);
      // no puzzle or player id either
      expect(text).not.toMatch(new RegExp(UUID.source.slice(1, -1)));
      expect(yearsIn(text, 1945, 1960)).toEqual([]);
    });
  });

  test("a date more than a day off, missing, given twice or not a date is bad_date, and makes no player", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      for (const query of ["?date=2027-01-12", "?date=2027-01-08", "", "?date=", `?date=${TODAY}&date=${TODAY}`, "?date=10-01-2027"]) {
        const me: Browser = {};
        await expectError(await as(me, stats(me, query)), 400, "bad_date");
      }
      expect(await playerCount(db)).toBe(0);
      const me: Browser = {};
      for (const date of ["2027-01-09", "2027-01-11"]) expect((await as(me, stats(me, `?date=${date}`))).status).toBe(200);
    });
  });

  // 300 requests: 30 seconds, for slower machines (here under a second)
  test("is limited with new puzzles: 300 a minute from one address, refused before a player is made", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      for (let i = 0; i < 299; i++) {
        // a new player each time, as with cookies blocked
        const tab: Browser = {};
        expect((await as(tab, (d) => randomPost(postRandom(tab), d))).status).toBe(200);
      }
      const one: Browser = {};
      expect((await as(one, stats(one))).status).toBe(200);
      const before = await playerCount(db);
      const late: Browser = {};
      await expectError(await as(late, stats(late)), 429, "too_many");
      await expectError(await as(late, (d) => randomPost(postRandom(late), d)), 429, "too_many");
      expect(await playerCount(db)).toBe(before);
      const other: Browser = { ip: "198.51.100.7" };
      expect((await as(other, stats(other))).status).toBe(200);
    });
  }, 30_000);

  test("is limited with new puzzles: 60 a minute from one player, from any address", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      for (let i = 0; i < 60; i++) {
        const tab: Browser = { cookie: me.cookie, ip: `198.51.100.${i + 1}` };
        expect((await as(tab, stats(tab))).status).toBe(200);
        if (!me.cookie) me.cookie = tab.cookie;
      }
      const tab: Browser = { cookie: me.cookie, ip: "198.51.100.250" };
      await expectError(await as(tab, stats(tab)), 429, "too_many");
    });
  });
});
