// Today's spread (src/server/spread.ts) and its route handler (spreadGet in src/server/api.ts), against Postgres: how
// a daily's players scored, by squares, their average, and the share of the other players the asking player beat.
// Each test has a database of its own (test/db/helpers.ts), a fixed clock and the fixture catalogue (1945 to 1960).
// Needs Postgres: `docker compose up -d --wait` in site/.
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, test } from "vitest";
import { dailyGet, guessPost, spreadGet, statsGet } from "../../src/server/api";
import type { ApiDeps } from "../../src/server/api";
import { loadCatalogue } from "../../src/server/catalogue";
import type { Db } from "../../src/server/db/client";
import { daily, player, puzzle, result } from "../../src/server/db/schema";
import { ApiError } from "../../src/server/errors";
import { PLAYER_COOKIE } from "../../src/server/player";
import { createLimiter } from "../../src/server/ratelimit";
import type { RoundDeps } from "../../src/server/rounds";
import { MIN_PLAYERS, SPREAD_PER_ADDRESS, getSpread } from "../../src/server/spread";
import type { Spread } from "../../src/server/spread";
import { cookieJar } from "../cookie-jar";
import { viaRailway } from "../forwarded-for";
import { ANSWER_WORDS, MAP_ID_ANYWHERE, headerText, yearsIn } from "../leaks";
import { seeded } from "../seeded";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);

const FIXTURE = fileURLToPath(new URL("../fixtures/data", import.meta.url));
const catalogue = loadCatalogue(FIXTURE);
const M1 = "m0f3a5c7e9b1d";
const NOW = new Date("2027-01-10T12:00:00Z");
const EPOCH = "2027-01-01";
const TODAY = "2027-01-10";
// A test secret, made up for these tests: 40 characters.
const SECRET = "test-secret-for-the-spread-db-tests!!!!!";
const SITE = "http://localhost:3000";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ZEROS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

function deps(db: Db): RoundDeps {
  return { db, catalogue, dataDir: FIXTURE, now: () => NOW, epoch: EPOCH, rng: seeded(1) };
}

async function newPlayer(db: Db): Promise<string> {
  const [row] = await db.insert(player).values({}).returning({ id: player.id });
  return row.id;
}

/** The daily puzzle of day `n`, made with its schedule row when it is not there yet. */
async function dailyPuzzle(db: Db, n: number): Promise<string> {
  await db.insert(daily).values({ number: n, mapId: M1, year: 1950, viewLon: 10.5, viewLat: 20.25 }).onConflictDoNothing();
  await db
    .insert(puzzle)
    .values({ kind: "daily", mapId: M1, year: 1950, viewLon: 10.5, viewLat: 20.25, dailyNumber: n })
    .onConflictDoNothing({ target: puzzle.dailyNumber, where: sql`kind = 'daily'` });
  const [row] = await db
    .select({ id: puzzle.id })
    .from(puzzle)
    .where(and(eq(puzzle.kind, "daily"), eq(puzzle.dailyNumber, n)));
  return row.id;
}

/**
 * Stores a result of `score` on `puzzleId` for `who`, or for a new player; returns the player. Counted in the spread
 * unless `counted` is false: a counted result carries a spread key (as one from a browser that sent its cookie back
 * does), here a random one of its own, so the cap per address never comes into these tests.
 */
async function store(db: Db, puzzleId: string, score: number, who?: string, counted = true): Promise<string> {
  const id = who ?? (await newPlayer(db));
  const spreadKey = counted ? randomBytes(32).toString("base64url") : null;
  await db.insert(result).values({ playerId: id, puzzleId, guessYear: 1950, distance: 0, score, localDate: TODAY, tookMs: 1000, spreadKey });
  return id;
}

/** Day `n`'s puzzle with one new player per score, the first of them returned as "me". */
async function day(db: Db, n: number, scores: number[]): Promise<{ puzzleId: string; me: string }> {
  const puzzleId = await dailyPuzzle(db, n);
  const [me] = await Promise.all(scores.map((score) => store(db, puzzleId, score)));
  return { puzzleId, me };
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

/** Buckets with `counts` at their squares: { 7: 2 } is two scores that fill seven squares. */
function buckets(counts: Record<number, number>): number[] {
  return ZEROS.map((_, i) => counts[i] ?? 0);
}

describe("getSpread", () => {
  test("counts only that puzzle's results: not another day's, and not a random round's", async () => {
    await withDb(async (db) => {
      const { puzzleId, me } = await day(db, 10, [70, 100, 90, 80, 60]);
      // another day, played by me and others
      const other = await dailyPuzzle(db, 9);
      await store(db, other, 10, me);
      for (const score of [0, 5, 15]) await store(db, other, score);
      // a random round of mine
      const [random] = await db
        .insert(puzzle)
        .values({ kind: "random", mapId: M1, year: 1950, viewLon: 0, viewLat: 0, playerId: me })
        .returning({ id: puzzle.id });
      await store(db, random.id, 0, me);

      expect(await getSpread(me, puzzleId, deps(db))).toEqual({
        players: 5,
        average: 80,
        buckets: buckets({ 6: 1, 7: 1, 8: 1, 9: 1, 10: 1 }),
        // 60 of the four others is lower than 70
        beaten: 25,
      });
    });
  });

  test("buckets are squares filled, as the share text counts them, and add up to the players", async () => {
    await withDb(async (db) => {
      // squares are Math.round(score / 10): 100 and 95 fill ten, 94 nine, 65 seven, 64 six, 5 one, 4 and 0 none
      const scores = [65, 100, 95, 94, 64, 5, 4, 0];
      const { puzzleId, me } = await day(db, 10, scores);
      const spread = await getSpread(me, puzzleId, deps(db));
      expect(spread.buckets).toEqual(buckets({ 0: 2, 1: 1, 6: 1, 7: 1, 9: 1, 10: 2 }));
      expect(spread.buckets.reduce((a, b) => a + b, 0)).toBe(spread.players);
      expect(spread.average).toBe(Math.round(scores.reduce((a, b) => a + b, 0) / scores.length));
    });
  });

  test("beaten counts strictly lower scores only: a tie is not beaten", async () => {
    await withDb(async (db) => {
      // me 70; the others 70, 70, 50, 30, 90: two of the five are strictly lower
      const { puzzleId, me } = await day(db, 10, [70, 70, 70, 50, 30, 90]);
      expect((await getSpread(me, puzzleId, deps(db))).beaten).toBe(40);
      // every other player tied: nobody beaten
      const tied = await day(db, 9, [80, 80, 80, 80, 80]);
      expect((await getSpread(tied.me, tied.puzzleId, deps(db))).beaten).toBe(0);
      // the top score beats everyone else, the bottom one nobody
      const ends = await day(db, 8, [100, 99, 98, 97, 96]);
      expect((await getSpread(ends.me, ends.puzzleId, deps(db))).beaten).toBe(100);
      const last = await day(db, 7, [10, 99, 98, 97, 96]);
      expect((await getSpread(last.me, last.puzzleId, deps(db))).beaten).toBe(0);
    });
  });

  test("beaten is rounded down", async () => {
    await withDb(async (db) => {
      // me 70; two of the six others lower: 33.3 is 33
      const { puzzleId, me } = await day(db, 10, [70, 10, 20, 90, 95, 99, 80]);
      expect((await getSpread(me, puzzleId, deps(db))).beaten).toBe(33);
      // five of the six lower: 83.3 is 83
      const high = await day(db, 9, [70, 10, 20, 30, 40, 50, 80]);
      expect((await getSpread(high.me, high.puzzleId, deps(db))).beaten).toBe(83);
    });
  });

  test(`under ${MIN_PLAYERS} results nothing but the count is given: beaten is null, and so are the average and the bars`, async () => {
    await withDb(async (db) => {
      expect(MIN_PLAYERS).toBe(5);
      const { puzzleId, me } = await day(db, 10, [70, 10, 90, 95]);
      const four: Spread = { players: 4, average: null, buckets: ZEROS, beaten: null };
      expect(await getSpread(me, puzzleId, deps(db))).toEqual(four);
      const alone = await day(db, 9, [55]);
      expect(await getSpread(alone.me, alone.puzzleId, deps(db))).toEqual({ ...four, players: 1 });
      // the fifth result opens it
      await store(db, puzzleId, 20);
      expect(await getSpread(me, puzzleId, deps(db))).toEqual({
        players: 5,
        average: 57,
        buckets: buckets({ 1: 1, 2: 1, 7: 1, 9: 1, 10: 1 }),
        beaten: 50,
      });
    });
  });

  test("a player with no result for the puzzle is not_found, however many others played it", async () => {
    await withDb(async (db) => {
      const { puzzleId } = await day(db, 10, [70, 60, 50, 40, 30, 20]);
      const stranger = await newPlayer(db);
      expect(await codeOf(() => getSpread(stranger, puzzleId, deps(db)))).toBe("not_found");
      // a player who played another day is a stranger to this one too
      const other = await day(db, 9, [80]);
      expect(await codeOf(() => getSpread(other.me, puzzleId, deps(db)))).toBe("not_found");
      // an id that is not a uuid, or names no puzzle
      expect(await codeOf(() => getSpread(stranger, "nope", deps(db)))).toBe("not_found");
      expect(await codeOf(() => getSpread(stranger, "3f2504e0-4f89-41d3-9a0c-0305e82c3301", deps(db)))).toBe("not_found");
    });
  });

  test("only counted results are in it; a player whose own result is not counted is compared with the counted ones", async () => {
    await withDb(async (db) => {
      const puzzleId = await dailyPuzzle(db, 10);
      for (const score of [10, 20, 30, 60, 90]) await store(db, puzzleId, score);
      // results that are not counted: they change nothing, however many there are
      for (const score of [0, 0, 100, 100]) await store(db, puzzleId, score, undefined, false);
      // my own result is not counted either: two of the five counted ones are lower than my 25
      const me = await store(db, puzzleId, 25, undefined, false);
      expect(await getSpread(me, puzzleId, deps(db))).toEqual({
        players: 5,
        average: 42,
        buckets: buckets({ 1: 1, 2: 1, 3: 1, 6: 1, 9: 1 }),
        beaten: 40,
      });
      // and four counted results with mine not among them stay under the minimum
      const other = await dailyPuzzle(db, 9);
      for (const score of [10, 20, 30, 60]) await store(db, other, score);
      const mine = await store(db, other, 25, undefined, false);
      expect(await getSpread(mine, other, deps(db))).toEqual({ players: 4, average: null, buckets: ZEROS, beaten: null });
    });
  });

  test("a random puzzle is not_found, even to the player who guessed it, with others guessing it too", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const [random] = await db
        .insert(puzzle)
        .values({ kind: "random", mapId: M1, year: 1950, viewLon: 0, viewLat: 0, playerId: me })
        .returning({ id: puzzle.id });
      await store(db, random.id, 80, me);
      for (const score of [10, 20, 30, 40, 50]) await store(db, random.id, score);
      expect(await codeOf(() => getSpread(me, random.id, deps(db)))).toBe("not_found");
    });
  });
});

/** A browser: the player cookie it holds, or none, and the address the platform's proxy saw. */
type Browser = { cookie?: string; ip?: string };

function setup(db: Db) {
  const base: ApiDeps = { ...deps(db), secret: SECRET, limiter: createLimiter() };
  async function as(browser: Browser, run: (d: ApiDeps) => Promise<Response>): Promise<Response> {
    const { jar, set } = cookieJar(browser.cookie ? { [PLAYER_COOKIE]: browser.cookie } : {});
    const answer = await run({ ...base, cookies: jar });
    if (set.length > 0) browser.cookie = set[set.length - 1].value;
    return answer;
  }
  return { as };
}

function get(browser: Browser, path: string): Request {
  return new Request(`${SITE}${path}`, { headers: { host: "localhost:3000", "x-forwarded-for": viaRailway(browser.ip ?? "203.0.113.10") } });
}

function post(browser: Browser, path: string, body: unknown): Request {
  return new Request(`${SITE}${path}`, {
    method: "POST",
    headers: { host: "localhost:3000", "x-forwarded-for": viaRailway(browser.ip ?? "203.0.113.10"), "content-type": "application/json", origin: SITE },
    body: JSON.stringify(body),
  });
}

const spread = (browser: Browser, puzzleId: string) => (d: ApiDeps) => spreadGet(get(browser, `/api/puzzle/${puzzleId}/spread`), puzzleId, d);

/** The id of the player a browser's cookie names (the part before the dot). */
const idOf = (browser: Browser) => browser.cookie!.split(".")[0];

async function expectError(answer: Response, status: number, code: string): Promise<void> {
  expect(answer.status, code).toBe(status);
  expect(answer.headers.get("cache-control")).toBe("private, no-store");
  expect(await answer.json()).toEqual({ error: expect.any(String), code, requestId: expect.stringMatching(UUID) });
}

describe("GET /api/puzzle/{id}/spread", () => {
  test("answers the cookie's player, private and no-store, with counts and nothing that names the answer", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const { puzzleId } = await day(db, 10, [10, 20, 30, 40, 50, 60]);
      const me: Browser = {};
      // the first request makes the player: it has no result yet, so not_found
      await expectError(await as(me, spread(me, puzzleId)), 404, "not_found");
      await store(db, puzzleId, 45, idOf(me));

      const answer = await as(me, spread(me, puzzleId));
      expect(answer.status).toBe(200);
      expect(answer.headers.get("cache-control")).toBe("private, no-store");
      const text = await answer.text();
      expect(JSON.parse(text)).toEqual({ players: 7, average: 36, buckets: buckets({ 1: 1, 2: 1, 3: 1, 4: 1, 5: 2, 6: 1 }), beaten: 66 });
      expect(Object.keys(JSON.parse(text)).sort()).toEqual(["average", "beaten", "buckets", "players"]);
      expect(text).not.toMatch(MAP_ID_ANYWHERE);
      expect(text).not.toMatch(ANSWER_WORDS);
      expect(yearsIn(text, 1945, 1960)).toEqual([]);
      expect(yearsIn(headerText(answer.headers), 1945, 1960)).toEqual([]);
    });
  });

  test("a malformed or unknown id, or a random puzzle, is not_found", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      for (const id of ["nope", "3F2504E0-4F89-41D3-9A0C-0305E82C3301", "3f2504e0-4f89-41d3-9a0c-0305e82c3301"]) {
        await expectError(await as(me, spread(me, id)), 404, "not_found");
      }
      const [random] = await db
        .insert(puzzle)
        .values({ kind: "random", mapId: M1, year: 1950, viewLon: 0, viewLat: 0, playerId: idOf(me) })
        .returning({ id: puzzle.id });
      await store(db, random.id, 80, idOf(me));
      await expectError(await as(me, spread(me, random.id)), 404, "not_found");
    });
  });

  test("is limited with new puzzles and stats: 60 a minute from one player, together, and from any address", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const { puzzleId } = await day(db, 10, [10, 20, 30, 40, 50]);
      const me: Browser = {};
      for (let i = 0; i < 30; i++) expect((await as(me, (d) => statsGet(get(me, `/api/stats?date=${TODAY}`), d))).status).toBe(200);
      await store(db, puzzleId, 60, idOf(me));
      for (let i = 0; i < 30; i++) expect((await as(me, spread(me, puzzleId))).status).toBe(200);
      await expectError(await as(me, spread(me, puzzleId)), 429, "too_many");
      await expectError(await as(me, (d) => statsGet(get(me, `/api/stats?date=${TODAY}`), d)), 429, "too_many");
      // the same player from another address is limited too: 60 a minute per player
      const elsewhere: Browser = { cookie: me.cookie, ip: "198.51.100.7" };
      await expectError(await as(elsewhere, spread(elsewhere, puzzleId)), 429, "too_many");
    });
  });
});

/** The page's way into a daily: GET /api/daily, which gives a new browser its player cookie. Returns the puzzle id. */
async function open(as: Setup["as"], browser: Browser, date = TODAY): Promise<string> {
  const answer = await as(browser, (d) => dailyGet(get(browser, `/api/daily?date=${date}`), d));
  expect(answer.status).toBe(200);
  return ((await answer.json()) as { puzzleId: string }).puzzleId;
}

/** POST /api/guess as `browser`, answered 200 with a score; returns the score. */
async function play(as: Setup["as"], browser: Browser, puzzleId: string, year = 1950, date = TODAY): Promise<number> {
  const answer = await as(browser, (d) => guessPost(post(browser, "/api/guess", { puzzleId, year, tookMs: 1000, localDate: date }), d));
  expect(answer.status).toBe(200);
  const { score } = (await answer.json()) as { score: number };
  expect(score).toBeGreaterThanOrEqual(0);
  return score;
}

/** The spread `browser` is answered. */
async function spreadOf(as: Setup["as"], browser: Browser, puzzleId: string): Promise<Spread> {
  const answer = await as(browser, spread(browser, puzzleId));
  expect(answer.status).toBe(200);
  return (await answer.json()) as Spread;
}

/** How many results the puzzle holds, and how many of them the spread counts. */
async function rows(db: Db, puzzleId: string): Promise<{ stored: number; counted: number }> {
  const [row] = await db
    .select({
      stored: sql<number>`count(*)`.mapWith(Number),
      counted: sql<number>`count(*) filter (where ${result.spreadKey} is not null)`.mapWith(Number),
    })
    .from(result)
    .where(eq(result.puzzleId, puzzleId));
  return row;
}

type Setup = ReturnType<typeof setup>;

describe("which results the spread counts", () => {
  test("a guess sent without a cookie is stored and scored as before, but not counted", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = { ip: "198.51.100.1" };
      const puzzleId = await open(as, me);
      await play(as, me, puzzleId);
      // one address, no cookie kept: each guess is a new player, stored and scored, and none is counted
      for (let i = 0; i < 10; i++) await play(as, { ip: "203.0.113.66" }, puzzleId, 1945 + i);
      expect(await rows(db, puzzleId)).toEqual({ stored: 11, counted: 1 });
      expect(await spreadOf(as, me, puzzleId)).toEqual({ players: 1, average: null, buckets: ZEROS, beaten: null });
    });
  });

  test(`one address adds at most ${SPREAD_PER_ADDRESS} counted results to a daily; the rest are stored, not counted`, async () => {
    await withDb(async (db) => {
      // three: a household or an office behind one address still counts, and one address alone can never supply the
      // MIN_PLAYERS - 1 results it would take to read back the one result that is not its own
      expect(SPREAD_PER_ADDRESS).toBe(3);
      expect(SPREAD_PER_ADDRESS).toBeLessThan(MIN_PLAYERS - 1);
      const { as } = setup(db);
      const home = Array.from({ length: 5 }, (): Browser => ({ ip: "203.0.113.20" }));
      let puzzleId = "";
      for (const browser of home) {
        puzzleId = await open(as, browser);
        await play(as, browser, puzzleId);
      }
      expect(await rows(db, puzzleId)).toEqual({ stored: 5, counted: 3 });
      expect((await spreadOf(as, home[0], puzzleId)).players).toBe(3);
      // two more from other addresses open it, for the counted players and for the two the cap left out alike
      for (const ip of ["198.51.100.2", "198.51.100.3"]) {
        const browser: Browser = { ip };
        await open(as, browser);
        await play(as, browser, puzzleId);
      }
      expect(await rows(db, puzzleId)).toEqual({ stored: 7, counted: 5 });
      for (const browser of [home[0], home[4]]) {
        const answer = await spreadOf(as, browser, puzzleId);
        expect(answer.players).toBe(5);
        expect(answer.average).not.toBeNull();
        expect(answer.beaten).not.toBeNull();
      }
    });
  });

  test("the cap holds when one address's guesses arrive at once", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const tabs = Array.from({ length: 8 }, (): Browser => ({ ip: "203.0.113.30" }));
      let puzzleId = "";
      for (const browser of tabs) puzzleId = await open(as, browser);
      await Promise.all(tabs.map((browser, i) => play(as, browser, puzzleId, 1945 + i)));
      expect(await rows(db, puzzleId)).toEqual({ stored: 8, counted: SPREAD_PER_ADDRESS });
    });
  });

  test("the cap is per daily, and an address's key on one day does not match its key on another", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const ip = "203.0.113.40";
      const tabs = Array.from({ length: 4 }, (): Browser => ({ ip }));
      const days: string[] = [];
      for (const date of [TODAY, "2027-01-11"]) {
        for (const browser of tabs) {
          const puzzleId = await open(as, browser, date);
          await play(as, browser, puzzleId, 1950, date);
          if (!days.includes(puzzleId)) days.push(puzzleId);
        }
      }
      expect(days).toHaveLength(2);
      for (const puzzleId of days) expect(await rows(db, puzzleId)).toEqual({ stored: 4, counted: 3 });
      const keys = await db
        .selectDistinct({ puzzleId: result.puzzleId, key: result.spreadKey })
        .from(result)
        .where(sql`${result.spreadKey} is not null`);
      // one key per day for the one address, and not the same key
      expect(keys).toHaveLength(2);
      expect(keys[0].key).not.toBe(keys[1].key);
    });
  });

  test("four throwaway players and one real player from one address no longer reach the minimum", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      // the real player, at home
      const victim: Browser = { ip: "198.51.100.9" };
      const puzzleId = await open(as, victim);
      await play(as, victim, puzzleId, 1953);
      // h-privacy's read-back: one client makes four players that keep their cookies, each guessing a year of its
      // choosing, and then asks for the spread; with cookieless guesses on top for good measure
      const ip = "203.0.113.50";
      const throwaways = Array.from({ length: 4 }, (): Browser => ({ ip }));
      for (const [i, browser] of throwaways.entries()) {
        await open(as, browser);
        await play(as, browser, puzzleId, 1945 + i * 5);
      }
      for (let i = 0; i < 5; i++) await play(as, { ip }, puzzleId, 1960);
      expect(await rows(db, puzzleId)).toEqual({ stored: 10, counted: 4 });
      const under: Spread = { players: 4, average: null, buckets: ZEROS, beaten: null };
      for (const browser of throwaways) expect(await spreadOf(as, browser, puzzleId)).toEqual(under);
      expect(await spreadOf(as, victim, puzzleId)).toEqual(under);
    });
  });

  test("no address is stored: a counted result keeps a keyed hash of it, and nothing in the tables holds the address", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const ip = "203.0.113.77";
      const me: Browser = { ip };
      const puzzleId = await open(as, me);
      await play(as, me, puzzleId);
      const [{ key }] = await db.select({ key: result.spreadKey }).from(result).where(eq(result.puzzleId, puzzleId));
      expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
      const dump = await db.execute<{ row: string }>(sql`
        select row_to_json(r)::text as row from ${result} r
        union all select row_to_json(p)::text from ${player} p
        union all select row_to_json(z)::text from ${puzzle} z`);
      expect(dump.length).toBeGreaterThan(0);
      for (const { row } of dump) expect(row).not.toContain(ip);
    });
  });
});
