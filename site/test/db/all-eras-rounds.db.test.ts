// The All eras daily on the server (docs/all-eras-daily.md; rounds.ts, stats.ts, spread.ts and api.ts), each test in a
// database of its own, on the fixture's data: the modern era (3 maps, 1945 to 1960), the ancient one (12 maps, 60 BC to
// AD 59) and the medieval one (3 maps, 500 to 529). The draw and its storage are tested in all-eras-day.test.ts and
// all-eras-schedule.db.test.ts; these check what the server adds: GET /api/day?era=all with each round's era and range,
// the order rule in each player's own order, map and names for a player's next or played round only, the guess in its
// own map's era, the stats and streak of the All eras daily alone, and its spread, counted under all:<day>.
// Needs Postgres: `docker compose up -d --wait` in site/.
import { fileURLToPath } from "node:url";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { Era } from "../../src/game/eras";
import { dayScore, distance as distanceOf, score as scoreOf } from "../../src/game/score";
import { dailyGet, dayGet, guessPost, mapGet, namesGet, spreadGet, statsGet } from "../../src/server/api";
import type { ApiDeps } from "../../src/server/api";
import { loadCatalogue, loadEra, playFile, spanFor } from "../../src/server/catalogue";
import type { Db } from "../../src/server/db/client";
import { allErasRound, dayRound, player, puzzle, result } from "../../src/server/db/schema";
import { dayOrder } from "../../src/server/day-order";
import { ApiError } from "../../src/server/errors";
import { PLAYER_COOKIE, signPlayer } from "../../src/server/player";
import { createLimiter } from "../../src/server/ratelimit";
import { getAllErasDay, getDay, guess } from "../../src/server/rounds";
import type { AllErasDayView, DayRound, GuessResult, RoundDeps } from "../../src/server/rounds";
import { getSpread } from "../../src/server/spread";
import { spreadKey } from "../../src/server/spread-count";
import { getStats } from "../../src/server/stats";
import { cookieJar } from "../cookie-jar";
import { viaRailway } from "../forwarded-for";
import { ANSWER_WORDS, MAP_ID_ANYWHERE } from "../leaks";
import { seeded } from "../seeded";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);
afterEach(() => {
  vi.restoreAllMocks();
});

const FIXTURE = fileURLToPath(new URL("../fixtures/data", import.meta.url));
const catalogue = loadCatalogue(FIXTURE);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The server's clock: noon UTC on 10 January 2027, day 10 of a schedule that starts on 1 January. */
const NOW = new Date("2027-01-10T12:00:00Z");
const EPOCH = "2027-01-01";
const TODAY = "2027-01-10";
const SECRET = "test-secret-for-the-all-eras-db-tests!!!";
const SITE = "http://localhost:3000";

/** The fixture's eras and their years. */
const RANGES: Partial<Record<Era, { min: number; max: number }>> = {
  modern: { min: 1945, max: 1960 },
  "classical-ancient": { min: -60, max: 59 },
  medieval: { min: 500, max: 529 },
};

function deps(db: Db, extra: Partial<RoundDeps> = {}): RoundDeps {
  return { db, catalogue, dataDir: FIXTURE, now: () => NOW, epoch: EPOCH, rng: seeded(1), fiveMapFrom: 9, secret: SECRET, ...extra };
}

/** `who`'s own order of the All eras day `n` (today's unless named): the day's round numbers as they play them. */
const orderOf = (who: string, n = 10) => dayOrder("all", n, who, SECRET);

async function newPlayer(db: Db): Promise<string> {
  const [row] = await db.insert(player).values({}).returning({ id: player.id });
  return row.id;
}

/** New players until two have different All eras orders of today, and those two. */
async function twoOrders(db: Db): Promise<[string, string]> {
  const first = await newPlayer(db);
  for (;;) {
    const other = await newPlayer(db);
    if (orderOf(other).join() !== orderOf(first).join()) return [first, other];
  }
}

/** A year inside a round's own era: its first year, or AD 1 when that would be year 0. */
const yearIn = (round: DayRound) => round.range!.min || 1;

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

/** Guesses `who`'s next `count` rounds of today's All eras day, each at its era's first year. */
async function play(db: Db, who: string, count: number, d: RoundDeps = deps(db), spreadKeyOf: ((subject: string) => string) | null = null) {
  let next: DayRound | null = (await getAllErasDay(who, TODAY, d)).next;
  const answers: GuessResult[] = [];
  for (let i = 0; i < count && next; i++) {
    const answer = await guess(who, next.puzzleId, yearIn(next), 1000, TODAY, d, spreadKeyOf);
    answers.push(answer);
    next = answer.next ?? null;
  }
  return answers;
}

/** The puzzles of today's All eras rounds, by the day's round number. */
async function roundIds(db: Db, n = 10): Promise<Map<number, string>> {
  const rows = await db
    .select({ round: puzzle.roundNo, id: puzzle.id })
    .from(puzzle)
    .where(and(eq(puzzle.kind, "all_eras_round"), eq(puzzle.allErasDay, n)));
  return new Map(rows.map((r) => [r.round ?? 0, r.id]));
}

describe("getAllErasDay", () => {
  test("five maps of the eras the data holds, each round naming its own era and range; only the next round's id, nothing of the answer", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const view = await getAllErasDay(me, TODAY, deps(db));
      expect(view).toEqual({
        era: "all",
        number: 10,
        maps: 5,
        range: { min: -60, max: 1960 },
        eras: [
          { era: "modern", min: 1945, max: 1960 },
          { era: "classical-ancient", min: -60, max: 59 },
          { era: "medieval", min: 500, max: 529 },
        ],
        played: [],
        next: { round: 1, puzzleId: expect.stringMatching(UUID), view: { lon: expect.any(Number), lat: expect.any(Number) }, era: expect.any(String), range: expect.any(Object) },
        score: null,
        common: null,
      });
      // the day is stored, five rounds of the held eras, at most two of one
      const rows = await db.select().from(allErasRound).where(eq(allErasRound.number, 10));
      expect(rows).toHaveLength(5);
      for (const era of new Set(rows.map((r) => r.era))) {
        expect(Object.keys(RANGES)).toContain(era);
        expect(rows.filter((r) => r.era === era).length).toBeLessThanOrEqual(2);
      }
      // the next round is the stored round first in my order, of its own era and range, and the only puzzle made
      const first = rows.find((r) => r.roundNo === orderOf(me)[0])!;
      expect(view.next!.era).toBe(first.era);
      expect(view.next!.range).toEqual(RANGES[first.era]);
      const made = await db.select().from(puzzle).where(eq(puzzle.kind, "all_eras_round"));
      expect(made.map((p) => [p.id, p.era, p.allErasDay, p.roundNo])).toEqual([[view.next!.puzzleId, first.era, 10, first.roundNo]]);
      const text = JSON.stringify(view);
      expect(text).not.toMatch(ANSWER_WORDS);
      expect(text).not.toMatch(MAP_ID_ANYWHERE);
      // a second request is the same day
      expect((await getAllErasDay(me, TODAY, deps(db, { rng: seeded(9) }))).next).toEqual(view.next);
    });
  });

  test("a whole day: each guess answers the next round with its era and range, scored on its own era's curve; then the day's score and common order", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const order = orderOf(me);
      const answers = await play(db, me, 5);
      expect(answers).toHaveLength(5);
      answers.slice(0, 4).forEach((a, i) => {
        expect(a.next, `after guess ${i + 1}`).toMatchObject({ round: i + 2, era: expect.any(String), range: expect.any(Object) });
        expect(a.common).toBeUndefined();
      });
      expect(answers[4].next).toBeNull();
      expect(answers[4].common).toEqual([1, 2, 3, 4, 5].map((k) => order.indexOf(k) + 1));

      const day: AllErasDayView = await getAllErasDay(me, TODAY, deps(db));
      expect(day.next).toBeNull();
      expect(day.played.map((p) => p.round)).toEqual([1, 2, 3, 4, 5]);
      expect(day.score).toBe(dayScore(day.played.map((p) => p.result.score)));
      expect(day.common).toEqual(answers[4].common);
      // each round in my order, of its stored era, scored with that era's curve on its own range
      const stored = await db.select().from(allErasRound).where(eq(allErasRound.number, 10));
      day.played.forEach((p, i) => {
        const row = stored.find((r) => r.roundNo === order[i])!;
        expect(p.era).toBe(row.era);
        expect(p.range).toEqual(RANGES[row.era]);
        expect(p.result.distance).toBe(distanceOf(p.result.guess, p.result.span));
        expect(p.result.score).toBe(scoreOf(p.result.distance, RANGES[row.era]!, row.era));
      });
    });
  });

  test("the data with fewer than two eras has no All eras day; FIVE_MAP_FROM off changes nothing of it", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      expect(await codeOf(() => getAllErasDay(me, TODAY, deps(db, { eras: { "classical-ancient": null, medieval: null } })))).toBe("not_found");
      expect(await db.select().from(allErasRound)).toEqual([]);
      const off = await getAllErasDay(me, TODAY, deps(db, { fiveMapFrom: null }));
      expect(off.maps).toBe(5);
      expect(await db.select().from(allErasRound)).toHaveLength(5);
      // with five-map days off, no era's own day is written for it
      expect(await db.select().from(dayRound)).toEqual([]);
      expect(await codeOf(() => getAllErasDay(me, "2027-01-13", deps(db)))).toBe("bad_date");
    });
  });
});

describe("the guess on an All eras round", () => {
  test("takes a year of its own map's era only, and stores nothing otherwise", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const { next } = await getAllErasDay(me, TODAY, deps(db));
      // a year of another era the data holds: in range for some era, so it passes the body's check, but not this one's
      const elsewhere = next!.era === "modern" ? 500 : 1950;
      expect(await codeOf(() => guess(me, next!.puzzleId, elsewhere, 1000, TODAY, deps(db)))).toBe("bad_request");
      expect(await codeOf(() => guess(me, next!.puzzleId, 0, 1000, TODAY, deps(db)))).toBe("bad_request");
      // bound to its day's date, as a five-map round is
      expect(await codeOf(() => guess(me, next!.puzzleId, yearIn(next!), 1000, "2027-01-09", deps(db)))).toBe("bad_date");
      expect(await db.select().from(result)).toEqual([]);
      expect(await codeOf(() => guess(me, next!.puzzleId, yearIn(next!), 1000, TODAY, deps(db)))).toBe("no error");
    });
  });

  test("in each player's own order: the same five maps for two players, a round out of my order refused", async () => {
    await withDb(async (db) => {
      const [me, other] = await twoOrders(db);
      const mine = orderOf(me);
      await play(db, other, 5);
      const ids = await roundIds(db);
      // a round later in my order, before the ones before it: bad_request, nothing stored
      expect(await codeOf(() => guess(me, ids.get(mine[1])!, 1950, 1000, TODAY, deps(db)))).toBe("bad_request");
      expect(await db.select().from(result).where(eq(result.playerId, me))).toEqual([]);
      await play(db, me, 5);
      // the same five puzzles, played in two orders
      const playedBy = async (who: string) =>
        (await db.select({ id: result.puzzleId }).from(result).where(eq(result.playerId, who)).orderBy(result.createdAt)).map((r) => r.id);
      expect(await playedBy(me)).toEqual(mine.map((k) => ids.get(k)));
      expect(await playedBy(other)).toEqual(orderOf(other).map((k) => ids.get(k)));
      expect(new Set(await playedBy(me))).toEqual(new Set(await playedBy(other)));
    });
  });
});

describe("an All eras round's map and names, for its player only", () => {
  const headers = { host: "localhost:3000", "x-forwarded-for": viaRailway("203.0.113.80") };
  const get = (path: string) => new Request(`${SITE}${path}`, { headers });
  /** API deps for a browser sending `who`'s signed cookie, or none. */
  const as = (db: Db, who: string | null): ApiDeps => ({
    ...deps(db),
    limiter: createLimiter(),
    cookies: cookieJar(who === null ? {} : { [PLAYER_COOKIE]: signPlayer(who, SECRET) }).jar,
  });
  const map = (db: Db, who: string | null, id: string) => mapGet(get(`/api/puzzle/${id}/map`), id, as(db, who));
  const names = (db: Db, who: string | null, id: string) => namesGet(get(`/api/puzzle/${id}/names`), id, as(db, who));
  const both = async (db: Db, who: string | null, id: string) => [(await map(db, who, id)).status, (await names(db, who, id)).status];

  test("my next and played rounds only: not another player's, not one later in my order, not without a cookie", async () => {
    await withDb(async (db) => {
      const [me, other] = await twoOrders(db);
      await play(db, await newPlayer(db), 5);
      const ids = await roundIds(db);
      const mine = orderOf(me);
      const first = await map(db, me, ids.get(mine[0])!);
      expect(first.status).toBe(200);
      expect(first.headers.get("cache-control")).toBe("private, no-store");
      // every later round of my order, before I have played the first: not_found, as an unknown id
      for (const k of mine.slice(1)) {
        const answer = await map(db, me, ids.get(k)!);
        expect(answer.status, `round ${k}`).toBe(404);
        expect((await answer.json()).code).toBe("not_found");
        expect((await names(db, me, ids.get(k)!)).status, `round ${k}`).toBe(404);
      }
      // another player's next round, when it is not mine
      const theirs = orderOf(other)[0];
      if (theirs !== mine[0]) expect(await both(db, me, ids.get(theirs)!)).toEqual([404, 404]);
      // with no cookie (cookies blocked): no player, and none is made; a cookie that names no player is none either
      const players = (await db.select().from(player)).length;
      for (const k of mine) expect(await both(db, null, ids.get(k)!), `round ${k}`).toEqual([404, 404]);
      expect(await db.select().from(player)).toHaveLength(players);
      expect(await both(db, "3f2504e0-4f89-41d3-9a0c-0305e82c3301", ids.get(mine[0])!)).toEqual([404, 404]);
      // once I guess my first round, my second opens and my first stays open; my third does not
      await play(db, me, 1);
      expect(await both(db, me, ids.get(mine[1])!)).toEqual([200, 200]);
      expect(await both(db, me, ids.get(mine[0])!)).toEqual([200, 200]);
      expect(await both(db, me, ids.get(mine[2])!)).toEqual([404, 404]);
    });
  });

  test("a round of an older era serves its own era's map and names, and is scored on that era's curve", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      // with at most two modern rounds, at least three of the five are of an older era: play up to the first
      let next: DayRound = (await getAllErasDay(me, TODAY, deps(db))).next!;
      while (next.era === "modern") next = (await guess(me, next.puzzleId, yearIn(next), 1000, TODAY, deps(db))).next!;
      const era = next.era!;
      expect(era).not.toBe("modern");
      const [row] = await db.select().from(puzzle).where(eq(puzzle.id, next.puzzleId));
      expect(row.era).toBe(era);
      const entry = spanFor(loadEra(era as Exclude<Era, "modern">, FIXTURE)!, row.mapId, row.year)!;
      const answer = await map(db, me, next.puzzleId);
      expect(answer.status).toBe(200);
      expect(Buffer.from(await answer.arrayBuffer())).toEqual(await playFile(entry.id, FIXTURE, era));
      expect((await names(db, me, next.puzzleId)).status).toBe(200);
      const scored = await guess(me, next.puzzleId, RANGES[era]!.max, 1000, TODAY, deps(db));
      expect(scored.span).toEqual({ startYear: entry.startYear, endYear: entry.endYear });
      expect(scored.score).toBe(scoreOf(distanceOf(RANGES[era]!.max, entry), RANGES[era]!, era));
    });
  });
});

describe("GET /api/day?era=all and the other endpoints", () => {
  const headers = (ip = "203.0.113.90") => ({ host: "localhost:3000", "x-forwarded-for": viaRailway(ip) });
  const get = (path: string, ip?: string) => new Request(`${SITE}${path}`, { headers: headers(ip) });
  const as = (db: Db, who: string | null, extra: Partial<ApiDeps> = {}): ApiDeps => ({
    ...deps(db),
    limiter: createLimiter(),
    cookies: cookieJar(who === null ? {} : { [PLAYER_COOKIE]: signPlayer(who, SECRET) }).jar,
    ...extra,
  });

  test("era=all answers the All eras day; with fewer than two eras it is not_found before any player is made; /api/daily has none", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const answer = await dayGet(get(`/api/day?date=${TODAY}&era=all`), as(db, me));
      expect(answer.status).toBe(200);
      const view: AllErasDayView = await answer.json();
      expect([view.era, view.maps, view.number]).toEqual(["all", 5, 10]);
      expect(Object.keys(view.next!).sort()).toEqual(["era", "puzzleId", "range", "round", "view"]);

      const players = (await db.select().from(player)).length;
      const lonely = await dayGet(get(`/api/day?date=${TODAY}&era=all`), as(db, null, { eras: { "classical-ancient": null, medieval: null } }));
      expect(lonely.status).toBe(404);
      expect((await lonely.json()).code).toBe("not_found");
      expect(await db.select().from(player)).toHaveLength(players);
      for (const query of [`/api/daily?date=${TODAY}&era=all`, `/api/day?date=${TODAY}&era=all&era=all`, `/api/day?date=${TODAY}&era=everything`]) {
        const refused = await (query.startsWith("/api/daily") ? dailyGet : dayGet)(get(query), as(db, me));
        expect(refused.status, query).toBe(400);
        expect((await refused.json()).code, query).toBe("bad_request");
      }
      // an era's own day is as it was: no round of it names an era
      const modern = await (await dayGet(get(`/api/day?date=${TODAY}`), as(db, me))).json();
      expect(Object.keys(modern.next).sort()).toEqual(["puzzleId", "round", "view"]);
    });
  });

  test("a whole day through the API: guesses in order, then the day's stats and streak of its own, which no era's stats count", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const browser = as(db, me);
      let next: DayRound | null = ((await (await dayGet(get(`/api/day?date=${TODAY}&era=all`), browser)).json()) as AllErasDayView).next;
      for (let i = 0; i < 5; i++) {
        expect((await mapGet(get(`/api/puzzle/${next!.puzzleId}/map`), next!.puzzleId, browser)).status).toBe(200);
        const body = { puzzleId: next!.puzzleId, year: yearIn(next!), tookMs: 1000, localDate: TODAY };
        const request = new Request(`${SITE}/api/guess`, {
          method: "POST",
          headers: { ...headers(), "content-type": "application/json", origin: SITE },
          body: JSON.stringify(body),
        });
        const answer = await guessPost(request, as(db, me));
        expect(answer.status, `guess ${i + 1}`).toBe(200);
        next = ((await answer.json()) as GuessResult).next ?? null;
        // a day counts once all five are played
        const stats = await (await statsGet(get(`/api/stats?date=${TODAY}&era=all`), as(db, me))).json();
        expect(stats.daily.played, `after guess ${i + 1}`).toBe(i === 4 ? 1 : 0);
      }
      const stats = await getStats(me, TODAY, deps(db), "all");
      const day = await getAllErasDay(me, TODAY, deps(db));
      expect(stats.daily).toMatchObject({ played: 1, current: 1, best: 1, average: day.score, bestScore: day.score });
      expect(stats.daily.days).toEqual([{ date: TODAY, score: day.score, distance: expect.any(Number), maps: 5 }]);
      expect(stats.random).toEqual({ played: 0, average: null });
      // no era's stats count it, the eras its maps are of included
      for (const era of ["modern", "classical-ancient", "medieval"] as const) expect((await getStats(me, TODAY, deps(db), era)).daily.played, era).toBe(0);
    });
  });

  test("an era's own five-map day does not count in the All eras stats", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      let next = (await getDay(me, TODAY, deps(db))).next;
      while (next) next = (await guess(me, next.puzzleId, 1950, 1000, TODAY, deps(db))).next ?? null;
      expect((await getStats(me, TODAY, deps(db))).daily.played).toBe(1);
      expect((await getStats(me, TODAY, deps(db), "all")).daily.played).toBe(0);
    });
  });
});

describe("the All eras day's spread", () => {
  /** A guess's spread key from `address`, as the API makes it for a browser that sent its cookie back. */
  const keyFrom = (address: string) => (subject: string) => spreadKey(subject, address, SECRET);

  test("counted under all:<day>, for players who finished the day, at most three from one address; not_found before the day is finished", async () => {
    await withDb(async (db) => {
      // four players from one address, two from another, all finishing the day
      const players = await Promise.all(Array.from({ length: 6 }, () => newPlayer(db)));
      for (const [i, who] of players.entries()) await play(db, who, i === 5 ? 4 : 5, deps(db), keyFrom(i < 4 ? "198.51.100.1" : "198.51.100.2"));
      const ids = await roundIds(db);
      // every result of the day carries its player's key of all:10, the subject of the All eras day
      const keys = new Set((await db.select({ key: result.spreadKey }).from(result)).map((r) => r.key));
      expect(keys).toEqual(new Set([spreadKey("all:10", "198.51.100.1", SECRET), null, spreadKey("all:10", "198.51.100.2", SECRET)]));
      // the first three from the first address and the one finisher from the second are counted: 4, under five
      const spread = await getSpread(players[0], ids.get(1)!, { db });
      expect(spread.players).toBe(4);
      expect(spread.average).toBeNull();
      // the sixth has four rounds of five: not_found, on any round of the day
      expect(await codeOf(() => getSpread(players[5], ids.get(1)!, { db }))).toBe("not_found");
      // a fifth counted finisher from a third address opens the average
      const fifth = await newPlayer(db);
      await play(db, fifth, 5, deps(db), keyFrom("198.51.100.3"));
      const full = await getSpread(fifth, ids.get(2)!, { db });
      expect(full.players).toBe(5);
      expect(full.average).not.toBeNull();
      expect((await spreadGet(new Request(`${SITE}/api/puzzle/${ids.get(3)}/spread`, { headers: { host: "localhost:3000", "x-forwarded-for": viaRailway("198.51.100.3") } }), ids.get(3)!, {
        ...deps(db),
        limiter: createLimiter(),
        cookies: cookieJar({ [PLAYER_COOKIE]: signPlayer(fifth, SECRET) }).jar,
      })).status).toBe(200);
    });
  });
});
