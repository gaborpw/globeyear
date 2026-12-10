// The five-map daily's server (docs/five-map-daily.md, step 3 of section 7): GET /api/day (getDay), the guess order
// rule and the next round in a guess's answer, GET /api/daily for a tab of the previous version, the stats (Peter's
// answers A1 and B1) and the day's spread, against Postgres with the fixture catalogue (three modern maps, 1945 to
// 1960, so a day repeats maps; two older eras of three maps). Each test has a database of its own and a fixed clock.
// The schedule itself (ensureDaySchedule) is tested in five-map-schedule.db.test.ts.
// Needs Postgres: `docker compose up -d --wait` in site/.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { dayScore } from "../../src/game/score";
import type { Era } from "../../src/game/eras";
import { dayGet, dailyGet, guessPost, mapGet, namesGet, spreadGet } from "../../src/server/api";
import type { ApiDeps } from "../../src/server/api";
import { loadCatalogue } from "../../src/server/catalogue";
import type { Catalogue } from "../../src/server/catalogue";
import type { Db } from "../../src/server/db/client";
import { account, daily, dayRound, eraDaily, player, puzzle, result } from "../../src/server/db/schema";
import { dayOrder } from "../../src/server/day-order";
import { ApiError } from "../../src/server/errors";
import { ensureDaySchedule } from "../../src/server/five-map-schedule";
import { PLAYER_COOKIE, signPlayer } from "../../src/server/player";
import { createLimiter } from "../../src/server/ratelimit";
import { SESSION_COOKIE, createSession } from "../../src/server/session";
import { getDaily, getDay, getMap, getNames, guess } from "../../src/server/rounds";
import type { DayView, GuessResult, RoundDeps } from "../../src/server/rounds";
import { getSpread } from "../../src/server/spread";
import { spreadKey } from "../../src/server/spread-count";
import { landShapes, onLand } from "../../src/server/start-view";
import { getStats } from "../../src/server/stats";
import { cookieJar } from "../cookie-jar";
import { viaRailway } from "../forwarded-for";
import { ANSWER_WORDS, MAP_ID_ANYWHERE, yearsIn } from "../leaks";
import { seeded } from "../seeded";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);
afterEach(() => {
  vi.unstubAllEnvs();
});

const FIXTURE = fileURLToPath(new URL("../fixtures/data", import.meta.url));
const catalogue = loadCatalogue(FIXTURE);
const M1 = "m0f3a5c7e9b1d";
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/** The server's clock: noon UTC on 10 January 2027, day 10 of a schedule that starts on 1 January. */
const NOW = new Date("2027-01-10T12:00:00Z");
const EPOCH = "2027-01-01";
const TODAY = "2027-01-10";
/** The switch: FIVE_MAP_FROM is 9 January 2027, day 9. */
const FROM = 9;
// A test secret, made up for these tests: 40 characters.
const SECRET = "test-secret-for-the-five-map-db-tests!!!";
const SITE = "http://localhost:3000";

/** Day `n`'s date: the epoch, 1 January 2027, is day 1 (n up to 31). */
const dateOf = (n: number) => `2027-01-${String(n).padStart(2, "0")}`;

function deps(db: Db, extra: Partial<RoundDeps> = {}): RoundDeps {
  return { db, catalogue, dataDir: FIXTURE, now: () => NOW, epoch: EPOCH, rng: seeded(1), fiveMapFrom: FROM, secret: SECRET, ...extra };
}

/** `who`'s own order of `era`'s day `n` (today's unless named): the day's round numbers as they play them. */
const orderOf = (who: string, n = 10, era: Era = "modern") => dayOrder(era, n, who, SECRET);

/** `who`'s map numbers (1 to 5) in the day's common order: what DayView's `common` should be once they finish. */
const commonOf = (order: number[]) => [1, 2, 3, 4, 5].map((k) => order.indexOf(k) + 1);

/** New players until two have different orders of today (each pair the same 1 in 120), and those two. */
async function twoOrders(db: Db): Promise<[string, string]> {
  const first = await newPlayer(db);
  for (;;) {
    const other = await newPlayer(db);
    if (orderOf(other).join() !== orderOf(first).join()) return [first, other];
  }
}

async function newPlayer(db: Db): Promise<string> {
  const [row] = await db.insert(player).values({}).returning({ id: player.id });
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

/** Guesses, one a round, for this player's next `count` rounds of the day, each with the next year of `years`. */
async function play(db: Db, me: string, date: string, count: number, d: RoundDeps = deps(db), era: Era = "modern", years = [1950, 1946, 1958, 1953, 1960]) {
  let next = (await getDay(me, date, d, era)).next;
  const answers: GuessResult[] = [];
  for (let i = 0; i < count && next; i++) {
    const answer = await guess(me, next.puzzleId, years[i % years.length], 1000, date, d);
    answers.push(answer);
    next = answer.next ?? null;
  }
  return answers;
}

/**
 * Stores `who`'s results on the first `scores.length` rounds of five-map day `n` of `era`, making the day's schedule
 * rows and round puzzles first when they are not there, as a player playing on that day would store them.
 */
async function storeDay(db: Db, who: string, n: number, scores: number[], opts: { era?: Era; distances?: number[]; date?: string } = {}) {
  const era = opts.era ?? "modern";
  await db
    .insert(dayRound)
    .values([1, 2, 3, 4, 5].map((roundNo) => ({ era, number: n, roundNo, mapId: M1, year: 1950, viewLon: 0, viewLat: 0 })))
    .onConflictDoNothing();
  for (const [i, score] of scores.entries()) {
    await db
      .insert(puzzle)
      .values({ kind: "day_round", era, mapId: M1, year: 1950, viewLon: 0, viewLat: 0, roundDay: n, roundNo: i + 1 })
      .onConflictDoNothing({ target: [puzzle.era, puzzle.roundDay, puzzle.roundNo] });
    const [row] = await db
      .select({ id: puzzle.id })
      .from(puzzle)
      .where(and(eq(puzzle.kind, "day_round"), eq(puzzle.era, era), eq(puzzle.roundDay, n), eq(puzzle.roundNo, i + 1)));
    const distance = opts.distances?.[i] ?? 0;
    await db.insert(result).values({ playerId: who, puzzleId: row.id, guessYear: 1950, distance, score, localDate: opts.date ?? dateOf(n), tookMs: 1000 });
  }
}

/** Stores `who`'s result on one-map daily day `n` (the modern one), as stats.db.test.ts does. */
async function storeOneMapDay(db: Db, who: string, n: number, score: number, distance = 0): Promise<void> {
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

/** The round puzzles of `era`'s day `n`, by round. */
async function roundIds(db: Db, n: number, era: Era = "modern"): Promise<Map<number, string>> {
  const rows = await db
    .select({ round: puzzle.roundNo, id: puzzle.id })
    .from(puzzle)
    .where(and(eq(puzzle.kind, "day_round"), eq(puzzle.era, era), eq(puzzle.roundDay, n)));
  return new Map(rows.map((r) => [r.round ?? 0, r.id]));
}

describe("getDay and the rounds of a five-map day", () => {
  test("a whole day: the player's first map alone before any guess, each next one only in the answer to the guess before, then the day's score", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const order = orderOf(me);
      const fresh = await getDay(me, TODAY, deps(db));
      expect(fresh).toEqual({
        era: "modern",
        number: 10,
        maps: 5,
        range: { min: 1945, max: 1960 },
        eras: expect.any(Array),
        played: [],
        next: { round: 1, puzzleId: expect.stringMatching(UUID), view: { lon: expect.any(Number), lat: expect.any(Number) } },
        score: null,
        common: null,
      });
      // Nothing that hints at the answer, and one puzzle id only: the player's first map's.
      const text = JSON.stringify(fresh);
      expect(text).not.toMatch(ANSWER_WORDS);
      expect(text).not.toMatch(MAP_ID_ANYWHERE);
      expect(yearsIn(JSON.stringify({ ...fresh, range: undefined, eras: undefined }), 1945, 1960)).toEqual([]);
      expect(text.match(UUID)).toEqual([fresh.next?.puzzleId]);
      // only the puzzle of the day's round the player's order starts with is made so far
      expect([...(await roundIds(db, 10)).entries()]).toEqual([[order[0], fresh.next?.puzzleId]]);

      const answers: GuessResult[] = [];
      let next = fresh.next;
      for (let k = 1; k <= 5; k++) {
        // "Map k of 5" is the place in the player's order, and the puzzle is the day's round at that place
        expect(next?.round).toBe(k);
        expect(next?.puzzleId).toBe((await roundIds(db, 10)).get(order[k - 1]));
        const answer = await guess(me, next!.puzzleId, 1950, 1000, TODAY, deps(db));
        expect(Object.keys(answer).sort()).toEqual(k < 5 ? ["clues", "distance", "guess", "next", "score", "span"] : ["clues", "common", "distance", "guess", "next", "score", "span"]);
        answers.push(answer);
        // the round after it in the player's order exists now, and no other
        expect([...(await roundIds(db, 10)).keys()].sort()).toEqual(order.slice(0, Math.min(k + 1, 5)).sort());
        next = answer.next ?? null;
      }
      expect(next).toBeNull();
      expect(answers[4].next).toBeNull();
      // once the day is finished, and only then, the common order: for the share text's rows
      expect(answers[4].common).toEqual(commonOf(order));
      expect(answers.slice(0, 4).every((a) => a.common === undefined)).toBe(true);

      const done = await getDay(me, TODAY, deps(db));
      expect(done.next).toBeNull();
      expect(done.played.map((p) => p.round)).toEqual([1, 2, 3, 4, 5]);
      const ids = await roundIds(db, 10);
      expect(done.played.map((p) => p.puzzleId)).toEqual(order.map((k) => ids.get(k)));
      expect(done.played.map((p, i) => ({ ...p.result, next: answers[i].next, ...(i === 4 ? { common: answers[4].common } : {}) }))).toEqual(answers);
      expect(done.score).toBe(dayScore(answers.map((a) => a.score)));
      expect(done.common).toEqual(commonOf(order));
      // the five rounds are stored under the day's date, one result each
      const stored = await db.select().from(result);
      expect(stored.map((r) => r.localDate)).toEqual(Array(5).fill(TODAY));
    });
  });

  // Peter's phone test, 5 December 2026: maps 2 and 3 of a day opened facing the Pacific, map 5 the Atlantic. A round
  // whose stored view is on the sea opens on land of its map; the stored round keeps its own view.
  test("every round opens with land in the middle, even one the schedule stored facing the sea", async () => {
    await withDb(async (db) => {
      await ensureDaySchedule("modern", 10, { db, catalogue, rng: seeded(1), dataDir: FIXTURE, from: FROM });
      const sea = { lon: -150, lat: -45 };
      await db.update(dayRound).set({ viewLon: sea.lon, viewLat: sea.lat }).where(and(eq(dayRound.era, "modern"), eq(dayRound.number, 10)));
      const me = await newPlayer(db);
      await play(db, me, TODAY, 5);
      const rounds = await db.select().from(puzzle).where(and(eq(puzzle.kind, "day_round"), eq(puzzle.roundDay, 10)));
      expect(rounds).toHaveLength(5);
      for (const r of rounds) {
        const land = landShapes(JSON.parse(readFileSync(join(FIXTURE, "maps", `${r.mapId}.play.json`), "utf8")), "modern");
        expect(onLand(land, sea)).toBe(false);
        expect(onLand(land, { lon: r.viewLon, lat: r.viewLat }), `round ${r.roundNo}`).toBe(true);
      }
      const stored = await db.select().from(dayRound).where(and(eq(dayRound.era, "modern"), eq(dayRound.number, 10)));
      expect(stored.map((r) => ({ lon: r.viewLon, lat: r.viewLat }))).toEqual(Array(5).fill(sea));
    });
  });

  test("a half-played day resumes: the rounds played with their results, and the same next round", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const order = orderOf(me);
      const [one, two] = await play(db, me, TODAY, 2);
      const again = await getDay(me, TODAY, deps(db));
      expect(again.played.map((p) => p.round)).toEqual([1, 2]);
      expect(again.played.map((p) => p.result.score)).toEqual([one.score, two.score]);
      expect(again.next).toEqual(two.next);
      expect(again.next?.round).toBe(3);
      expect(again.score).toBeNull();
      expect(again.common).toBeNull();
      // a later round's id is in no answer yet: only the first three of the player's order are made
      const ids = await roundIds(db, 10);
      expect([...ids.keys()].sort()).toEqual(order.slice(0, 3).sort());
      expect(again.next?.puzzleId).toBe(ids.get(order[2]));
      // everyone gets the same round puzzles: another player's first map is the day's round their order starts with
      const other = await newPlayer(db);
      expect((await getDay(other, TODAY, deps(db))).next?.puzzleId).toBe((await roundIds(db, 10)).get(orderOf(other)[0]));
    });
  });

  test("requests at once all get the same puzzle for each of the day's rounds", async () => {
    await withDb(async (db) => {
      const players = await Promise.all(Array.from({ length: 12 }, () => newPlayer(db)));
      const days = await Promise.all(players.map((p) => getDay(p, TODAY, deps(db))));
      const ids = await roundIds(db, 10);
      // each player's first map is the day's round their own order starts with, and one puzzle per round is made
      players.forEach((p, i) => expect(days[i].next?.puzzleId).toBe(ids.get(orderOf(p)[0])));
      expect(await db.select().from(puzzle)).toHaveLength(new Set(players.map((p) => orderOf(p)[0])).size);
    });
  });

  // Peter, 5 December 2026: "Shuffle per player". The same five maps for everyone, each in their own order.
  test("two players play the same five maps of the day in their own orders", async () => {
    await withDb(async (db) => {
      const [one, two] = await twoOrders(db);
      const ids = async (who: string) => {
        await play(db, who, TODAY, 5);
        return (await getDay(who, TODAY, deps(db))).played.map((p) => p.puzzleId);
      };
      const [a, b] = [await ids(one), await ids(two)];
      expect([...a].sort()).toEqual([...b].sort());
      expect(a).not.toEqual(b);
      const rounds = await roundIds(db, 10);
      expect(a).toEqual(orderOf(one).map((k) => rounds.get(k)));
      expect(b).toEqual(orderOf(two).map((k) => rounds.get(k)));
      // their orders stay the same all day: asked again, nothing moves
      expect((await getDay(one, TODAY, deps(db))).played.map((p) => p.puzzleId)).toEqual(a);
      // and the day's rounds are still the five the schedule stored, one puzzle each
      expect(await db.select().from(puzzle)).toHaveLength(5);
    });
  });

  test("a guess out of order is bad_request and stores nothing, even with a later round's id from another player", async () => {
    await withDb(async (db) => {
      const ahead = await newPlayer(db);
      // all five of the day's puzzles exist
      await play(db, ahead, TODAY, 5);
      const ids = await roundIds(db, 10);
      const me = await newPlayer(db);
      const mine = orderOf(me);
      await play(db, me, TODAY, 1);
      const before = await db.select().from(result);
      // each of the day's rounds after my second, with my second unplayed
      for (const k of mine.slice(2)) expect(await codeOf(() => guess(me, ids.get(k)!, 1950, 0, TODAY, deps(db))), `round ${k}`).toBe("bad_request");
      const nobody = await newPlayer(db);
      for (const k of orderOf(nobody).slice(1)) expect(await codeOf(() => guess(nobody, ids.get(k)!, 1950, 0, TODAY, deps(db))), `round ${k}`).toBe("bad_request");
      expect(await db.select().from(result)).toEqual(before);
      // a round already played answers what is stored
      expect(await codeOf(() => guess(me, ids.get(mine[0])!, 1950, 0, TODAY, deps(db)))).toBe("no error");
      // in my order it takes it
      expect(await codeOf(() => guess(me, ids.get(mine[1])!, 1950, 0, TODAY, deps(db)))).toBe("no error");
      expect(await db.select().from(result)).toHaveLength(before.length + 1);
    });
  });

  // Players part-way through the day when the order per player was deployed played the day's rounds 1, 2, ... in that
  // order. Their played rounds stay played and first; the rest come in their own order.
  test("a day half-played in the common order before the deploy goes on in the player's own order", async () => {
    await withDb(async (db) => {
      // a player whose own order does not start with rounds 1 and 2, so the two orders differ
      let me = await newPlayer(db);
      while (orderOf(me)[0] === 1 || orderOf(me)[0] === 2) me = await newPlayer(db);
      const ahead = await newPlayer(db);
      await play(db, ahead, TODAY, 5);
      const ids = await roundIds(db, 10);
      // rounds 1 and 2 as the previous version stored them, a minute apart, with round 1's spread key carried to round 2
      const key = "k".repeat(43);
      for (const [i, k] of [1, 2].entries()) {
        await db.insert(result).values({
          playerId: me,
          puzzleId: ids.get(k)!,
          guessYear: 1950,
          distance: 0,
          score: 90 + i,
          localDate: TODAY,
          tookMs: 1000,
          spreadKey: key,
          // stored by the database's clock, as the guesses after them will be
          createdAt: new Date(Date.now() - (2 - i) * 60_000),
        });
      }
      const rest = orderOf(me).filter((k) => k > 2);
      const day = await getDay(me, TODAY, deps(db));
      expect(day.played.map((p) => [p.round, p.puzzleId, p.result.score])).toEqual([
        [1, ids.get(1), 90],
        [2, ids.get(2), 91],
      ]);
      // next is the first unplayed round of the player's own order, as their map 3
      expect(day.next).toMatchObject({ round: 3, puzzleId: ids.get(rest[0]) });
      // the other unplayed rounds are refused until it is played
      for (const k of rest.slice(1)) expect(await codeOf(() => guess(me, ids.get(k)!, 1950, 0, TODAY, deps(db))), `round ${k}`).toBe("bad_request");
      // the old tab's /api/daily answers the same round
      expect((await getDaily(me, TODAY, deps(db))).puzzleId).toBe(ids.get(rest[0]));
      const answers = await play(db, me, TODAY, 3);
      expect(answers.map((a) => a.next?.round ?? null)).toEqual([4, 5, null]);
      const done = await getDay(me, TODAY, deps(db));
      expect(done.played.map((p) => p.puzzleId)).toEqual([1, 2, ...rest].map((k) => ids.get(k)));
      expect(done.common).toEqual(commonOf([1, 2, ...rest]));
      expect(answers[2].common).toEqual(done.common);
      // the key of the day's first round is carried to the rest
      const keys = await db.select({ key: result.spreadKey }).from(result).where(eq(result.playerId, me));
      expect(keys.map((r) => r.key)).toEqual(Array(5).fill(key));
    });
  });

  test("one result per round: a second guess answers the first, with the same next round", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const { next } = await getDay(me, TODAY, deps(db));
      const first = await guess(me, next!.puzzleId, 1946, 100, TODAY, deps(db));
      const second = await guess(me, next!.puzzleId, 1959, 200, TODAY, deps(db));
      expect(second).toEqual(first);
      const twenty = await Promise.all(Array.from({ length: 20 }, (_, i) => guess(me, first.next!.puzzleId, 1945 + (i % 16), i, TODAY, deps(db))));
      expect(new Set(twenty.map((a) => JSON.stringify(a))).size).toBe(1);
      expect(await db.select().from(result)).toHaveLength(2);
    });
  });

  test("a round takes a guess only on its day's date: another date the server takes is bad_date", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const { next } = await getDay(me, TODAY, deps(db));
      for (const date of ["2027-01-09", "2027-01-11"]) expect(await codeOf(() => guess(me, next!.puzzleId, 1950, 0, date, deps(db))), date).toBe("bad_date");
      expect(await db.select().from(result)).toHaveLength(0);
      // and a date the server does not take is bad_date for the day too
      expect(await codeOf(() => getDay(me, "2027-01-12", deps(db)))).toBe("bad_date");
      expect(await codeOf(() => getDay(me, "2027-1-10", deps(db)))).toBe("bad_date");
    });
  });

  test("a day started before midnight and finished after it counts for its own date, while the server takes that date", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      await play(db, me, TODAY, 2);
      // the next day, at noon UTC: the 10th is still taken, the page still holds it
      const later = deps(db, { now: () => new Date("2027-01-11T12:00:00Z") });
      const resumed = await getDay(me, TODAY, later);
      expect(resumed.played).toHaveLength(2);
      expect(await codeOf(() => guess(me, resumed.next!.puzzleId, 1950, 0, "2027-01-11", later))).toBe("bad_date");
      let next = resumed.next;
      for (let k = 3; k <= 5; k++) next = (await guess(me, next!.puzzleId, 1950, 0, TODAY, later)).next ?? null;
      expect(next).toBeNull();
      const stats = await getStats(me, "2027-01-11", later);
      expect(stats.daily).toMatchObject({ played: 1, current: 1, best: 1 });
      expect(stats.daily.days).toEqual([{ date: TODAY, score: expect.any(Number), distance: expect.any(Number), maps: 5 }]);
      // two days on, the 10th is no longer taken: an unfinished day can no longer be finished
      const other = await newPlayer(db);
      await play(db, other, TODAY, 1);
      const tooLate = deps(db, { now: () => new Date("2027-01-12T12:00:00Z") });
      const [{ id }] = await db
        .select({ id: puzzle.id })
        .from(puzzle)
        .where(and(eq(puzzle.kind, "day_round"), eq(puzzle.roundDay, 10), eq(puzzle.roundNo, 2)));
      expect(await codeOf(() => guess(other, id, 1950, 0, TODAY, tooLate))).toBe("bad_date");
    });
  });

  test("a day before the switch is one map: the day's daily as its one round", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const switchTomorrow = deps(db, { fiveMapFrom: 11 });
      const day = await getDay(me, TODAY, switchTomorrow);
      expect(day).toMatchObject({ number: 10, maps: 1, played: [], score: null });
      const view = await getDaily(me, TODAY, switchTomorrow);
      expect(day.next).toEqual({ round: 1, puzzleId: view.puzzleId, view: view.view });
      const answer = await guess(me, view.puzzleId, 1950, 0, TODAY, switchTomorrow);
      expect(answer).not.toHaveProperty("next");
      const played = await getDay(me, TODAY, switchTomorrow);
      expect(played).toMatchObject({ maps: 1, next: null, score: answer.score, played: [{ round: 1, puzzleId: view.puzzleId, result: answer }] });
      expect(await db.select().from(dayRound)).toEqual([]);
      // the day of the switch is five
      expect((await getDay(me, "2027-01-11", switchTomorrow)).maps).toBe(5);
    });
  });

  test("a next round whose map the data no longer has is puzzle_retired in the guess's answer, as in /api/day", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const GONE = "m111111111111";
      // gone: the day's round that is this player's second map
      await db
        .insert(dayRound)
        .values([1, 2, 3, 4, 5].map((roundNo) => ({ era: "modern" as const, number: 10, roundNo, mapId: roundNo === orderOf(me)[1] ? GONE : M1, year: 1947, viewLon: 0, viewLat: 0 })));
      const { next } = await getDay(me, TODAY, deps(db));
      expect(await codeOf(() => guess(me, next!.puzzleId, 1947, 0, TODAY, deps(db)))).toBe("puzzle_retired");
      // the first map's result is stored; the day answers the same
      expect(await db.select().from(result)).toHaveLength(1);
      expect(await codeOf(() => getDay(me, TODAY, deps(db)))).toBe("puzzle_retired");
    });
  });

  test("an older era has five-map days of its own", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const answers = await play(db, me, TODAY, 5, deps(db), "medieval", [505, 515, 525, 500, 529]);
      expect(answers).toHaveLength(5);
      const day = await getDay(me, TODAY, deps(db), "medieval");
      expect(day).toMatchObject({ era: "medieval", maps: 5, next: null, score: dayScore(answers.map((a) => a.score)) });
      // the modern day is untouched by it
      expect((await getDay(me, TODAY, deps(db))).played).toEqual([]);
      expect((await getStats(me, TODAY, deps(db), "medieval")).daily.played).toBe(1);
      expect((await getStats(me, TODAY, deps(db))).daily.played).toBe(0);
    });
  });

  test("a round whose map a later release renamed (an alias) still plays, as a one-map daily does", async () => {
    const dir = mkdtempSync(join(tmpdir(), "globeyear-fixture-"));
    try {
      cpSync(FIXTURE, dir, { recursive: true });
      const NEW = "m0f3a5c7e9b1e";
      for (const kind of ["play", "reveal"]) {
        writeFileSync(join(dir, "maps", `${NEW}.${kind}.json`), readFileSync(join(dir, "maps", `${M1}.${kind}.json`)));
        rmSync(join(dir, "maps", `${M1}.${kind}.json`));
      }
      const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as Catalogue;
      index.maps = index.maps.map((m) => (m.id === M1 ? { ...m, id: NEW } : m));
      index.aliases = [{ id: M1, startYear: 1945, endYear: 1950, to: NEW }];
      writeFileSync(join(dir, "index.json"), JSON.stringify(index));
      const after = (db: Db) => deps(db, { catalogue: loadCatalogue(dir), dataDir: dir });
      await withDb(async (db) => {
        const me = await newPlayer(db);
        // day 10 scheduled before the release, every round on the old id
        await db.insert(dayRound).values([1, 2, 3, 4, 5].map((roundNo) => ({ era: "modern" as const, number: 10, roundNo, mapId: M1, year: 1947, viewLon: 0, viewLat: 0 })));
        const { next } = await getDay(me, TODAY, after(db));
        expect(await getMap(next!.puzzleId, after(db), async () => me)).toEqual(readFileSync(join(dir, "maps", `${NEW}.play.json`)));
        expect(await codeOf(() => getNames(next!.puzzleId, after(db), async () => me))).toBe("no error");
        const answer = await guess(me, next!.puzzleId, 1947, 0, TODAY, after(db));
        expect(answer).toMatchObject({ distance: 0, score: 100, span: { startYear: 1945, endYear: 1950 }, next: { round: 2 } });
        expect((await getDay(me, TODAY, after(db))).played).toHaveLength(1);
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("GET /api/daily for a tab of the previous version", () => {
  test("on a five-map day it answers the player's current round, in their own order, as a one-map daily; its guess is stored as that round", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const ids: string[] = [];
      for (let k = 1; k <= 5; k++) {
        const view = await getDaily(me, TODAY, deps(db));
        expect(view).toMatchObject({ kind: "daily", era: "modern", number: 10, result: null });
        ids.push(view.puzzleId);
        await guess(me, view.puzzleId, 1950, 0, TODAY, deps(db));
      }
      const rounds = await roundIds(db, 10);
      expect(ids).toEqual(orderOf(me).map((k) => rounds.get(k)));
      // all five played: the last round, with its result
      const last = await getDaily(me, TODAY, deps(db));
      expect(last.puzzleId).toBe(ids[4]);
      expect(last.result).toMatchObject({ guess: 1950 });
      expect((await getDay(me, TODAY, deps(db))).next).toBeNull();
      // and no one-map daily was made
      expect(await db.select().from(daily)).toEqual([]);
    });
  });
});

describe("GET /api/day", () => {
  const at = (path: string, ip = "203.0.113.10") => new Request(`${SITE}${path}`, { headers: { host: "localhost:3000", "x-forwarded-for": viaRailway(ip) } });
  const base = (db: Db): ApiDeps => ({ ...deps(db), secret: SECRET, limiter: createLimiter(), cookies: cookieJar().jar });

  test("answers a DayView, no-store; a bad date, a bad era or an era the data lacks is refused before a player is made", async () => {
    await withDb(async (db) => {
      const answer = await dayGet(at(`/api/day?date=${TODAY}&era=medieval`), base(db));
      expect(answer.status).toBe(200);
      expect(answer.headers.get("cache-control")).toBe("private, no-store");
      const body = (await answer.json()) as DayView;
      expect(Object.keys(body).sort()).toEqual(["common", "era", "eras", "maps", "next", "number", "played", "range", "score"]);
      expect(body).toMatchObject({ era: "medieval", number: 10, maps: 5, played: [], score: null, next: { round: 1 } });
      expect(await db.select().from(player)).toHaveLength(1);
      const refused = [
        [`/api/day`, 400, "bad_date"],
        [`/api/day?date=2027-01-13`, 400, "bad_date"],
        [`/api/day?date=${TODAY}&date=${TODAY}`, 400, "bad_date"],
        [`/api/day?date=${TODAY}&era=renaissance`, 400, "bad_request"],
        [`/api/day?date=${TODAY}&era=early-modern`, 404, "not_found"],
      ] as const;
      for (const [path, status, code] of refused) {
        const r = await dayGet(at(path), base(db));
        expect(r.status, path).toBe(status);
        expect((await r.json()).code, path).toBe(code);
      }
      expect(await db.select().from(player)).toHaveLength(1);
    });
  });

  // 301 requests: 30 seconds, for slower machines (here under a second)
  test("is counted with the new puzzles: 300 a minute per address", async () => {
    await withDb(async (db) => {
      const limiter = createLimiter();
      const statuses: number[] = [];
      // each a new player (no cookie), so only the address's count is reached
      for (let i = 0; i < 301; i++) statuses.push((await dayGet(at(`/api/day?date=${TODAY}`, "203.0.113.77"), { ...base(db), limiter })).status);
      expect(statuses.slice(0, 300).every((s) => s === 200)).toBe(true);
      expect(statuses[300]).toBe(429);
      // the old tab's daily shares the count
      expect((await dailyGet(at(`/api/daily?date=${TODAY}`, "203.0.113.77"), { ...base(db), limiter })).status).toBe(429);
    });
  }, 30_000);
});

describe("FIVE_MAP_FROM off or unset", () => {
  test("off: every day is one map, exactly as before: the same daily, a guess's answer without `next`, and no round written", async () => {
    await withDb(async (db) => {
      vi.stubEnv("FIVE_MAP_FROM", "off");
      // left to the environment, as the server leaves it
      const unset = deps(db, { fiveMapFrom: undefined });
      const me = await newPlayer(db);
      const day = await getDay(me, TODAY, unset);
      expect(day.maps).toBe(1);
      const view = await getDaily(me, TODAY, unset);
      expect(view.kind).toBe("daily");
      expect(day.next?.puzzleId).toBe(view.puzzleId);
      const answer = await guess(me, view.puzzleId, 1950, 0, TODAY, unset);
      expect(Object.keys(answer).sort()).toEqual(["clues", "distance", "guess", "score", "span"]);
      expect(await db.select().from(dayRound)).toEqual([]);
      expect(await db.select().from(puzzle).where(eq(puzzle.kind, "day_round"))).toEqual([]);
      expect((await getStats(me, TODAY, unset)).daily.days).toEqual([{ date: TODAY, score: answer.score, distance: answer.distance, maps: 1 }]);
    });
  });

  test("unset in the environment: every day from DAILY_EPOCH's is five maps", async () => {
    await withDb(async (db) => {
      vi.stubEnv("FIVE_MAP_FROM", "");
      vi.stubEnv("DAILY_EPOCH", EPOCH);
      const fromEnv = deps(db, { fiveMapFrom: undefined });
      const me = await newPlayer(db);
      expect((await getDay(me, TODAY, fromEnv)).maps).toBe(5);
      expect((await getDay(me, "2027-01-09", fromEnv)).maps).toBe(5);
    });
  });

  test("set in the environment, its day is five maps", async () => {
    await withDb(async (db) => {
      vi.stubEnv("FIVE_MAP_FROM", "2027-01-10");
      vi.stubEnv("DAILY_EPOCH", EPOCH);
      const fromEnv = deps(db, { fiveMapFrom: undefined });
      const me = await newPlayer(db);
      expect((await getDay(me, TODAY, fromEnv)).maps).toBe(5);
      expect((await getDay(me, "2027-01-09", fromEnv)).maps).toBe(1);
    });
  });
});

describe("stats over days (A1, B1)", () => {
  test("a five-map day counts once all five rounds are played; an unfinished one is not played and keeps no streak", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      await storeDay(db, me, 8, [80, 60, 100, 40, 92], { distances: [3, 7, 0, 12, 1] });
      await storeDay(db, me, 9, [90, 90, 90]);
      const stats = await getStats(me, "2027-01-09", deps(db));
      expect(stats.daily).toEqual({
        played: 1,
        // day 9 unfinished: the streak runs to yesterday, day 8
        current: 1,
        best: 1,
        average: 74,
        bestScore: 74,
        buckets: [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        days: [{ date: dateOf(8), score: 74, distance: 5, maps: 5 }],
      });
      // the next day, day 9 never finished: the streak is over
      expect((await getStats(me, TODAY, deps(db))).daily).toMatchObject({ played: 1, current: 0, best: 1 });
    });
  });

  test("one-map days before the switch are played days with their one score; average, best and buckets are over day scores", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      await storeOneMapDay(db, me, 6, 100, 0);
      await storeOneMapDay(db, me, 7, 30, 20);
      // day 8 not played; days 9 and 10 five-map
      await storeDay(db, me, 9, [50, 50, 50, 50, 52], { distances: [5, 5, 5, 5, 4] });
      await storeDay(db, me, 10, [70, 71, 72, 73, 74]);
      const stats = await getStats(me, TODAY, deps(db));
      expect(stats.daily).toEqual({
        played: 4,
        current: 2,
        best: 2,
        // (100 + 30 + 50 + 72) / 4 = 63
        average: 63,
        bestScore: 100,
        buckets: [0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1],
        days: [
          { date: dateOf(6), score: 100, distance: 0, maps: 1 },
          { date: dateOf(7), score: 30, distance: 20, maps: 1 },
          { date: dateOf(9), score: 50, distance: 5, maps: 5 },
          { date: dateOf(10), score: 72, distance: 0, maps: 5 },
        ],
      });
    });
  });

  test("a streak runs across the switch date", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      for (const n of [5, 6, 7, 8]) await storeOneMapDay(db, me, n, 80);
      for (const n of [9, 10]) await storeDay(db, me, n, [80, 80, 80, 80, 80]);
      expect((await getStats(me, TODAY, deps(db))).daily).toMatchObject({ played: 6, current: 6, best: 6 });
    });
  });

  test("a day with both a one-map result and five rounds (a rollback past the switch) counts once, as five", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      await storeOneMapDay(db, me, 10, 10);
      await storeDay(db, me, 10, [90, 90, 90, 90, 90]);
      expect((await getStats(me, TODAY, deps(db))).daily).toMatchObject({ played: 1, average: 90, days: [{ date: TODAY, score: 90, distance: 0, maps: 5 }] });
      // four rounds only: the one-map result is the day
      const other = await newPlayer(db);
      await storeOneMapDay(db, other, 10, 10);
      await storeDay(db, other, 10, [90, 90, 90, 90]);
      expect((await getStats(other, TODAY, deps(db))).daily).toMatchObject({ played: 1, average: 10, days: [{ maps: 1 }] });
    });
  });

  test("an older era's streak runs across the switch too: its one-map days in era_daily, then five-map days", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      for (const n of [7, 8]) {
        await db.insert(eraDaily).values({ era: "medieval", number: n, mapId: M1, year: 505, viewLon: 0, viewLat: 0 });
        const [row] = await db
          .insert(puzzle)
          .values({ kind: "daily", era: "medieval", mapId: M1, year: 505, viewLon: 0, viewLat: 0, eraDay: n })
          .returning({ id: puzzle.id });
        await db.insert(result).values({ playerId: me, puzzleId: row.id, guessYear: 505, distance: 0, score: 100, localDate: dateOf(n), tookMs: 1000 });
      }
      for (const n of [9, 10]) await storeDay(db, me, n, [60, 60, 60, 60, 60], { era: "medieval" });
      const stats = await getStats(me, TODAY, deps(db), "medieval");
      expect(stats.daily).toMatchObject({ played: 4, current: 4, best: 4, average: 80 });
      expect(stats.daily.days.map((d) => d.maps)).toEqual([1, 1, 5, 5]);
      expect((await getStats(me, TODAY, deps(db))).daily.played).toBe(0);
    });
  });

  test("each era on its own, and each player's own results only", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const other = await newPlayer(db);
      await storeDay(db, me, 10, [60, 60, 60, 60, 60], { era: "medieval" });
      await storeDay(db, other, 10, [20, 20, 20, 20, 20]);
      expect((await getStats(me, TODAY, deps(db))).daily.played).toBe(0);
      expect((await getStats(me, TODAY, deps(db), "medieval")).daily).toMatchObject({ played: 1, average: 60 });
      expect((await getStats(other, TODAY, deps(db))).daily).toMatchObject({ played: 1, average: 20 });
      expect((await getStats(other, TODAY, deps(db), "medieval")).daily.played).toBe(0);
    });
  });
});

describe("the day's spread", () => {
  function setup(db: Db) {
    const base: ApiDeps = { ...deps(db), secret: SECRET, limiter: createLimiter() };
    /** Runs one handler as `browser`, then keeps the cookie it set. */
    async function as(browser: { cookie?: string; ip: string }, run: (d: ApiDeps) => Promise<Response>): Promise<Response> {
      const { jar, set } = cookieJar(browser.cookie ? { [PLAYER_COOKIE]: browser.cookie } : {});
      const answer = await run({ ...base, cookies: jar });
      if (set.length > 0) browser.cookie = set[set.length - 1].value;
      return answer;
    }
    const headers = (ip: string, extra: Record<string, string> = {}) => ({ host: "localhost:3000", "x-forwarded-for": viaRailway(ip), ...extra });
    const get = (ip: string, path: string) => new Request(`${SITE}${path}`, { headers: headers(ip) });
    const post = (ip: string, path: string, body: unknown) =>
      new Request(`${SITE}${path}`, { method: "POST", headers: headers(ip, { "content-type": "application/json", origin: SITE }), body: JSON.stringify(body) });
    /** One browser plays `rounds` rounds of today through the API, each guess `years[k]`; returns the answers. */
    async function playVia(browser: { cookie?: string; ip: string }, rounds: number, years: number[]) {
      const day = (await (await as(browser, (d) => dayGet(get(browser.ip, `/api/day?date=${TODAY}`), d))).json()) as DayView;
      let next = day.next;
      const answers: GuessResult[] = [];
      for (let k = 0; k < rounds && next; k++) {
        const answer = await as(browser, (d) => guessPost(post(browser.ip, "/api/guess", { puzzleId: next!.puzzleId, year: years[k], tookMs: 1000, localDate: TODAY }), d));
        expect(answer.status).toBe(200);
        const body = (await answer.json()) as GuessResult;
        answers.push(body);
        next = body.next ?? null;
      }
      return answers;
    }
    const spreadVia = (browser: { cookie?: string; ip: string }, id: string) => as(browser, (d) => spreadGet(get(browser.ip, `/api/puzzle/${id}/spread`), id, d));
    return { as, get, playVia, spreadVia };
  }

  test("counts finished days only, one per player, by day scores; any round's id answers it once the player has finished", async () => {
    await withDb(async (db) => {
      const { playVia, spreadVia, as, get } = setup(db);
      // a browser has its cookie before it plays, so its guesses may count
      const browsers = Array.from({ length: 7 }, (_, i) => ({ ip: `203.0.113.${10 + i}` }) as { cookie?: string; ip: string });
      for (const b of browsers) await as(b, (d) => dayGet(get(b.ip, `/api/day?date=${TODAY}`), d));
      const days: number[] = [];
      // five finish, with different years so their day scores differ
      for (const [i, b] of browsers.slice(0, 5).entries()) days.push(dayScore((await playVia(b, 5, Array(5).fill(1945 + 3 * i))).map((a) => a.score)));
      // two play three rounds only
      for (const b of browsers.slice(5)) await playVia(b, 3, [1950, 1950, 1950]);
      const ids = await roundIds(db, 10);
      const answers = await Promise.all([1, 3, 5].map(async (k) => (await spreadVia(browsers[0], ids.get(k)!)).json()));
      expect(answers[1]).toEqual(answers[0]);
      expect(answers[2]).toEqual(answers[0]);
      const mine = days[0];
      expect(answers[0]).toEqual({
        players: 5,
        average: Math.round(days.reduce((a, b) => a + b, 0) / 5),
        buckets: expect.any(Array),
        beaten: Math.floor((100 * days.slice(1).filter((s) => s < mine).length) / 4),
      });
      expect(answers[0].buckets.reduce((a: number, b: number) => a + b, 0)).toBe(5);
      // a player who has not finished: not_found, on every round, played or not
      for (const k of [1, 3, 4]) expect((await spreadVia(browsers[5], ids.get(k)!)).status, `round ${k}`).toBe(404);
    });
  });

  test("under five finished days, only the count", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const others = await Promise.all(Array.from({ length: 3 }, () => newPlayer(db)));
      const key = "k".repeat(43);
      for (const who of [me, ...others]) await storeDay(db, who, 10, [50, 60, 70, 80, 90]);
      await db.update(result).set({ spreadKey: key });
      const ids = await roundIds(db, 10);
      expect(await getSpread(me, ids.get(2)!, deps(db))).toEqual({ players: 4, average: null, buckets: Array(11).fill(0), beaten: null });
    });
  });

  test("three per address per day, counted at each player's first map and carried to the rest, whatever address they come from", async () => {
    await withDb(async (db) => {
      const { playVia, as, get } = setup(db);
      const shared = Array.from({ length: 4 }, () => ({ ip: "198.51.100.7" }) as { cookie?: string; ip: string });
      for (const b of shared) await as(b, (d) => dayGet(get(b.ip, `/api/day?date=${TODAY}`), d));
      for (const b of shared) {
        await playVia(b, 1, [1950]);
        // the rest of the day from another address (a phone that left the wifi)
        b.ip = "192.0.2.99";
        await playVia(b, 4, [1950, 1950, 1950, 1950]);
      }
      const keys = await db
        .select({ player: result.playerId, round: puzzle.roundNo, key: result.spreadKey })
        .from(result)
        .innerJoin(puzzle, eq(result.puzzleId, puzzle.id));
      const byPlayer = new Map<string, (string | null)[]>();
      for (const k of keys) byPlayer.set(k.player, [...(byPlayer.get(k.player) ?? []), k.key]);
      const counted = [...byPlayer.values()].filter((ks) => ks.every((k) => k !== null));
      const uncounted = [...byPlayer.values()].filter((ks) => ks.every((k) => k === null));
      expect(counted).toHaveLength(3);
      expect(uncounted).toHaveLength(1);
      // one key for the day's rounds: the first map's address's
      expect(new Set(counted.flat()).size).toBe(1);
    });
  });

  // The cap is per day, whichever of the day's rounds each player's order starts with: four players from one address
  // who start the day on different rounds still count three, not three per round.
  test("the cap counts players of the day, not results of one round: four first maps on different rounds count three", async () => {
    await withDb(async (db) => {
      // four players whose first maps are at least three different rounds of the day
      const four: string[] = [];
      while (four.length < 4 || new Set(four.map((p) => orderOf(p)[0])).size < 3) {
        if (four.length === 4) four.shift();
        four.push(await newPlayer(db));
      }
      const keyAt = (ip: string) => (subject: string) => spreadKey(subject, ip, SECRET);
      for (const me of four) {
        const { next } = await getDay(me, TODAY, deps(db));
        await guess(me, next!.puzzleId, 1950, 0, TODAY, deps(db), keyAt("198.51.100.7"));
      }
      const firsts = await db
        .select({ player: result.playerId, round: puzzle.roundNo, key: result.spreadKey })
        .from(result)
        .innerJoin(puzzle, eq(result.puzzleId, puzzle.id));
      const firstOf = new Map(firsts.map((r) => [r.player, r]));
      expect(four.map((p) => firstOf.get(p)?.round)).toEqual(four.map((p) => orderOf(p)[0]));
      // the first three in are counted, whatever round each started on, and the fourth is not
      expect(four.map((p) => firstOf.get(p)?.key === null)).toEqual([false, false, false, true]);
      // their other rounds, from another address, carry the first map's key (or none)
      for (const me of four) await play(db, me, TODAY, 4, { ...deps(db) });
      const all = await db.select({ player: result.playerId, key: result.spreadKey }).from(result);
      for (const me of four) {
        const mine = all.filter((r) => r.player === me).map((r) => r.key);
        expect(mine).toHaveLength(5);
        expect(new Set(mine).size).toBe(1);
      }
      // another address has a count of its own
      const fifth = await newPlayer(db);
      const { next } = await getDay(fifth, TODAY, deps(db));
      await guess(fifth, next!.puzzleId, 1950, 0, TODAY, deps(db), keyAt("192.0.2.99"));
      expect((await db.select({ key: result.spreadKey }).from(result).where(eq(result.playerId, fifth)))[0].key).not.toBeNull();
    });
  });

  // A browser with no cookie is a new player on every request, each with an order of its own: its guess plays only
  // when the new player's order starts with the round it sends (1 in 5), and is bad_request, storing nothing, otherwise.
  test("a cookieless guess on a player's first map is stored and scored, never counted", async () => {
    await withDb(async (db) => {
      const { as, get } = setup(db);
      const day = (await (await as({ ip: "203.0.113.50" }, (d) => dayGet(get("203.0.113.50", `/api/day?date=${TODAY}`), d))).json()) as DayView;
      const statuses: number[] = [];
      // a new address each time, so the limiter never stops it; 60 tries miss a first map 1 time in 650 million
      for (let i = 0; i < 60 && !statuses.includes(200); i++) {
        const ip = `203.0.113.${100 + i}`;
        const answer = await as({ ip }, (d) =>
          guessPost(
            new Request(`${SITE}/api/guess`, {
              method: "POST",
              headers: { host: "localhost:3000", "x-forwarded-for": viaRailway(ip), "content-type": "application/json", origin: SITE },
              body: JSON.stringify({ puzzleId: day.next!.puzzleId, year: 1950, tookMs: 0, localDate: TODAY }),
            }),
            d,
          ),
        );
        statuses.push(answer.status);
      }
      expect(statuses.at(-1)).toBe(200);
      expect(statuses.slice(0, -1).every((s) => s === 400)).toBe(true);
      const stored = await db.select({ key: result.spreadKey }).from(result);
      expect(stored).toEqual([{ key: null }]);
    });
  });
});

// CodeRabbit on PR 55, and the fix chosen for it: with an order per player, each new player's first map is a different
// one of the day's five, so ids from new players (or passed around) could give every map of the day before a guess.
// A round of a five-map day's map and names answer only the player for whom it is the next round or a played one.
describe("a five-map day's map and names, for their player only", () => {
  const headers = { host: "localhost:3000", "x-forwarded-for": viaRailway("203.0.113.70") };
  const get = (path: string) => new Request(`${SITE}${path}`, { headers });
  /** API deps for a browser sending `who`'s signed cookie, or none. */
  const as = (db: Db, who: string | null): ApiDeps => ({
    ...deps(db),
    limiter: createLimiter(),
    cookies: cookieJar(who === null ? {} : { [PLAYER_COOKIE]: signPlayer(who, SECRET) }).jar,
  });
  const map = (db: Db, who: string | null, id: string) => mapGet(get(`/api/puzzle/${id}/map`), id, as(db, who));
  const names = (db: Db, who: string | null, id: string) => namesGet(get(`/api/puzzle/${id}/names`), id, as(db, who));
  /** The statuses of the map and the names of `id` for `who`. */
  const both = async (db: Db, who: string | null, id: string) => [(await map(db, who, id)).status, (await names(db, who, id)).status];

  test("its own next and played rounds only: not another's, not one later in its order, not without a cookie", async () => {
    await withDb(async (db) => {
      const [me, other] = await twoOrders(db);
      // all five of the day's puzzles exist
      const ahead = await newPlayer(db);
      await play(db, ahead, TODAY, 5);
      const ids = await roundIds(db, 10);
      const mine = orderOf(me);

      // my first map: mine, private and never stored by a cache between
      const first = await map(db, me, ids.get(mine[0])!);
      expect(first.status).toBe(200);
      expect(first.headers.get("cache-control")).toBe("private, no-store");
      expect((await names(db, me, ids.get(mine[0])!)).headers.get("cache-control")).toBe("private, no-store");
      // every later map of my order, before I have played the first: not_found, as an unknown id
      for (const k of mine.slice(1)) {
        const answer = await map(db, me, ids.get(k)!);
        expect(answer.status, `round ${k}`).toBe(404);
        expect((await answer.json()).code).toBe("not_found");
        expect((await names(db, me, ids.get(k)!)).status, `round ${k}`).toBe(404);
      }
      // another player's first map, when it is not mine
      const theirs = orderOf(other)[0];
      if (theirs !== mine[0]) expect(await both(db, me, ids.get(theirs)!)).toEqual([404, 404]);
      // no cookie: no player, and none is made
      const players = (await db.select().from(player)).length;
      for (const k of mine) expect(await both(db, null, ids.get(k)!), `round ${k}`).toEqual([404, 404]);
      expect(await db.select().from(player)).toHaveLength(players);
      // a cookie that names no player is no player either
      expect(await both(db, "3f2504e0-4f89-41d3-9a0c-0305e82c3301", ids.get(mine[0])!)).toEqual([404, 404]);

      // once I guess my first map, my second opens, and my first stays open
      await guess(me, ids.get(mine[0])!, 1950, 0, TODAY, deps(db));
      expect(await both(db, me, ids.get(mine[1])!)).toEqual([200, 200]);
      expect(await both(db, me, ids.get(mine[0])!)).toEqual([200, 200]);
      expect(await both(db, me, ids.get(mine[2])!)).toEqual([404, 404]);
    });
  });

  test("the guess flow through the API: each next map opens as it comes, all five are open once the day is played", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const post = (body: unknown) =>
        new Request(`${SITE}/api/guess`, { method: "POST", headers: { ...headers, "content-type": "application/json", origin: SITE }, body: JSON.stringify(body) });
      const day = (await (await dayGet(get(`/api/day?date=${TODAY}`), as(db, me))).json()) as DayView;
      let next = day.next;
      const seen: string[] = [];
      while (next) {
        expect(await both(db, me, next.puzzleId)).toEqual([200, 200]);
        seen.push(next.puzzleId);
        const answer = await guessPost(post({ puzzleId: next.puzzleId, year: 1950, tookMs: 0, localDate: TODAY }), as(db, me));
        expect(answer.status).toBe(200);
        next = ((await answer.json()) as GuessResult).next ?? null;
      }
      expect(seen).toHaveLength(5);
      for (const id of seen) expect(await both(db, me, id)).toEqual([200, 200]);
    });
  });

  test("an old tab's /api/daily: its current round's map and names open for its player", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      for (let k = 1; k <= 2; k++) {
        const view = (await (await dailyGet(get(`/api/daily?date=${TODAY}`), as(db, me))).json()) as { puzzleId: string };
        expect(await both(db, me, view.puzzleId)).toEqual([200, 200]);
        await guess(me, view.puzzleId, 1950, 0, TODAY, deps(db));
      }
    });
  });

  test("a one-map daily's map and names still need no player", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const view = await getDaily(me, TODAY, deps(db, { fiveMapFrom: 11 }));
      expect(await both(db, null, view.puzzleId)).toEqual([200, 200]);
    });
  });
});

// CodeRabbit on PR 57: a signed-in guess is stored inside whileSignedIn's transaction, so an API error after the store
// (the next map retired) must not roll the stored guess back. It is kept, as an anonymous player's is.
describe("a signed-in guess whose next map is retired", () => {
  test("is stored, as an anonymous one is, and answers puzzle_retired", async () => {
    await withDb(async (db) => {
      const [p] = await db.insert(player).values({}).returning({ id: player.id });
      const [a] = await db.insert(account).values({ playerId: p.id, email: "ann@example.com" }).returning({ id: account.id });
      const { token } = await createSession(a.id, { db, now: () => NOW });
      const me = p.id;
      const GONE = "m111111111111";
      await db
        .insert(dayRound)
        .values([1, 2, 3, 4, 5].map((roundNo) => ({ era: "modern" as const, number: 10, roundNo, mapId: roundNo === orderOf(me)[1] ? GONE : M1, year: 1947, viewLon: 0, viewLat: 0 })));
      const { next } = await getDay(me, TODAY, deps(db));
      const request = new Request(`${SITE}/api/guess`, {
        method: "POST",
        headers: { host: "localhost:3000", "x-forwarded-for": viaRailway("203.0.113.71"), "content-type": "application/json", origin: SITE },
        body: JSON.stringify({ puzzleId: next!.puzzleId, year: 1947, tookMs: 0, localDate: TODAY }),
      });
      const answer = await guessPost(request, { ...deps(db), limiter: createLimiter(), cookies: cookieJar({ [SESSION_COOKIE]: token }).jar });
      expect(answer.status).toBe(410);
      expect((await answer.json()).code).toBe("puzzle_retired");
      expect(await db.select({ playerId: result.playerId }).from(result)).toEqual([{ playerId: me }]);
    });
  });
});
