// The one-off redraw of the modern days from day 8 on, at the modern gap of 8 places (migration
// 0009_redraw-modern-days-8-apart). Peter, 10 December 2026: "Do 8 apart and can you update today's so it has the 1880
// ones as well", and, told it deletes today's plays, "Redraw today too". Day 8 (10 December 2026) was drawn before
// data release v0.4.0 added 1880 to 1944, and the days after it at the old gap of 5.
//
// The migration's guard goes by the database's clock: before 12:00 UTC on 11 December 2026, when day 8 can still be
// played somewhere, it deletes every modern day from day 8 on, played or not, with their rounds' puzzles and results;
// from then on it deletes only the days after the last one anyone opened, as 0008 does. Days 1 to 7, the older eras'
// days, and everything else stay. Both branches are run here against Postgres, the clock set for the migration's
// transaction by a now() of the test's own ahead of Postgres's on the search path (`at`, below), and once through
// Drizzle's migrator with the real clock, as the deploy runs it.
//
// Each test in a database of its own. Needs Postgres: `docker compose up -d --wait` in site/.
import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { and, asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { beforeAll, describe, expect, test } from "vitest";
import type { Era, OlderEra } from "../../src/game/eras";
import { spanFor } from "../../src/server/catalogue";
import type { Catalogue } from "../../src/server/catalogue";
import type { Db } from "../../src/server/db/client";
import { daily, dayRound, eraDaily, player, result } from "../../src/server/db/schema";
// the puzzle table as these migrations know it: the database here stops before 0010, which added a column
import { puzzleBefore0010 as puzzle } from "./puzzle-before-0010";
import { DAY_GAP, DAY_MAPS, MODERN_DAY_GAP, repeatWindow } from "../../src/server/day-schedule";
import { ensureDaySchedule } from "../../src/server/five-map-schedule";
import { getDay } from "../../src/server/rounds";
import type { RoundDeps } from "../../src/server/rounds";
import { ensureEraSchedule, ensureSchedule } from "../../src/server/schedule";
import { getStats } from "../../src/server/stats";
import { seeded } from "../seeded";
import { MIGRATIONS, olderMigrations, requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);

const TAG = "0009_redraw-modern-days-8-apart";
const FIXTURE = fileURLToPath(new URL("../fixtures/data", import.meta.url));
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const clues: string[] = [];
const idOf = (prefix: string, i: number) => `m${prefix}${(i + 1).toString(16).padStart(11, "0")}`;

/** The modern catalogue before v0.4.0, in small: 46 one-year maps from 1945. */
const OLD: Catalogue = { era: "modern", firstYear: 1945, lastYear: 1990, maps: range(46).map((i) => ({ id: idOf("0", i), startYear: 1945 + i, endYear: 1945 + i, clues })) };
/** The 59 maps v0.4.0 added, in small: one-year maps from 1880, ids of their own. */
const ADDED = range(59).map((i) => ({ id: idOf("b", i), startYear: 1880 + i, endYear: 1880 + i, clues }));
/** The modern catalogue the site reads now, in small: 105 places, as v0.4.0's. */
const NEW: Catalogue = { era: "modern", firstYear: 1880, lastYear: 1990, maps: [...ADDED, ...OLD.maps] };
const ADDED_IDS = new Set(ADDED.map((m) => m.id));
/** An older era of 116 three-year spans, each its own map. */
const EARLY: Catalogue = {
  era: "early-modern",
  firstYear: 1492,
  lastYear: 1492 + 3 * 116 - 1,
  maps: range(116).map((i) => ({ id: idOf("a", i), startYear: 1492 + 3 * i, endYear: 1492 + 3 * i + 2, clues })),
};

/** DAILY_EPOCH: day 1 is 3 December 2026, so day 8 is 10 December, Daily #8. */
const EPOCH = "2026-12-03";
/** The first five-map day: days 1 and 2 are one-map days of the `daily` table. */
const FROM = 3;
/** The guard's time: from then on day 8 is over everywhere, and no played day is deleted. */
const GUARD = "2026-12-11 12:00:00+00";
/** A minute before and after it, and the morning of the deploy. */
const BEFORE = "2026-12-11 11:59:00+00";
const AFTER = "2026-12-11 12:00:00+00";
const MORNING = "2026-12-10 17:00:00+00";
/** The player's date of day `n`. */
const dateOf = (n: number) => new Date(Date.parse(`${EPOCH}T00:00:00Z`) + (n - 1) * 86_400_000).toISOString().slice(0, 10);
// A test secret, made up for these tests: 40 characters.
const SECRET = "test-secret-for-the-redraw-8-apart-test!";

type Round = typeof dayRound.$inferSelect;

const roundsOf = (db: Db, era: Era): Promise<Round[]> =>
  db.select().from(dayRound).where(eq(dayRound.era, era)).orderBy(asc(dayRound.number), asc(dayRound.roundNo));
const dailies = (db: Db) => db.select().from(daily).orderBy(asc(daily.number));
const eraDailies = (db: Db, era: OlderEra) => db.select().from(eraDaily).where(eq(eraDaily.era, era)).orderBy(asc(eraDaily.number));
const puzzles = (db: Db) => db.select().from(puzzle).orderBy(asc(puzzle.id));
const results = (db: Db) => db.select().from(result).orderBy(asc(result.id));

/** The stored rounds by day, in order. */
function byDay(stored: Round[]): Round[][] {
  const days = new Map<number, Round[]>();
  for (const r of stored) days.set(r.number, [...(days.get(r.number) ?? []), r]);
  return [...days.values()];
}

/** A stored map's place in NEW: its id's, in time order (a modern place is a map id). */
const ids = [...new Set([...NEW.maps].sort((a, b) => a.startYear - b.startYear).map((m) => m.id))];
const place = (r: { mapId: string; year: number }) => ids.indexOf(spanFor(NEW, r.mapId, r.year)?.id ?? "");

/** The migration's statements, as Drizzle's migrator cuts them (readMigrationFiles: at each statement breakpoint). */
async function statements(): Promise<string[]> {
  const text = await readFile(join(MIGRATIONS, `${TAG}.sql`), "utf8");
  return text
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Runs the migration's statements in one transaction, as the migrator does, with the database's clock at `when`: a
 * now() of the test's own, in a schema put ahead of pg_catalog on the search path for that transaction only, so the
 * migration's own text is run as it is. `whileOpen` runs before the commit, the migration's locks still held.
 */
async function applyAt(db: Db, when: string, whileOpen: () => Promise<void> = async () => {}): Promise<void> {
  const sqls = await statements();
  await db.transaction(async (tx) => {
    await tx.execute(sql.raw("create schema if not exists test_clock"));
    await tx.execute(sql.raw(`create or replace function test_clock.now() returns timestamptz language sql stable as $$ select timestamptz '${when}' $$`));
    await tx.execute(sql.raw("set local search_path = test_clock, pg_catalog, public"));
    const [clock] = await tx.execute<{ now: string }>(sql`select (now() = ${when}::timestamptz)::text as now`);
    expect(clock.now, "the migration reads the test's clock").toBe("true");
    for (const s of sqls) await tx.execute(sql.raw(s));
    await whileOpen();
  });
}

/** How many committed migrations come before this one, as olderMigrations counts. */
async function migrationsBefore(): Promise<number> {
  const journal = JSON.parse(await readFile(join(MIGRATIONS, "meta", "_journal.json"), "utf8")) as { entries: Array<{ tag: string }> };
  const index = journal.entries.findIndex((e) => e.tag === TAG);
  if (index < 0) throw new Error(`no committed migration ${TAG}`);
  return index;
}

const newPlayer = async (db: Db): Promise<string> => (await db.insert(player).values({}).returning({ id: player.id }))[0].id;

/**
 * Opens round `k` of day `n` of `era` as the server does: its puzzle, shared by everyone, made from its day_round row
 * the first time (on conflict do nothing, then read). Returns its id.
 */
async function openRound(db: Db, n: number, k: number, era: Era = "modern"): Promise<string> {
  const [planned] = await db
    .select()
    .from(dayRound)
    .where(and(eq(dayRound.era, era), eq(dayRound.number, n), eq(dayRound.roundNo, k)));
  await db
    .insert(puzzle)
    .values({ kind: "day_round", era, mapId: planned.mapId, year: planned.year, viewLon: planned.viewLon, viewLat: planned.viewLat, roundDay: n, roundNo: k })
    .onConflictDoNothing({ target: [puzzle.era, puzzle.roundDay, puzzle.roundNo] });
  const [row] = await db
    .select({ id: puzzle.id })
    .from(puzzle)
    .where(and(eq(puzzle.kind, "day_round"), eq(puzzle.era, era), eq(puzzle.roundDay, n), eq(puzzle.roundNo, k)));
  return row.id;
}

/** Plays one-map modern day `n` (its daily puzzle, made from its `daily` row) and returns the puzzle's id. */
async function openOneMapDay(db: Db, n: number): Promise<string> {
  const [planned] = await db.select().from(daily).where(eq(daily.number, n));
  const [row] = await db
    .insert(puzzle)
    .values({ kind: "daily", mapId: planned.mapId, year: planned.year, viewLon: planned.viewLon, viewLat: planned.viewLat, dailyNumber: n })
    .returning({ id: puzzle.id });
  return row.id;
}

const guess = (db: Db, playerId: string, puzzleId: string, date: string) =>
  db.insert(result).values({ playerId, puzzleId, guessYear: 1960, distance: 2, score: 95, localDate: date, tookMs: 5_000 });

/** Plays rounds `ks` of modern day `n` for the player, each guessed on the day's own date. */
async function play(db: Db, playerId: string, n: number, ks: number[]): Promise<void> {
  for (const k of ks) await guess(db, playerId, await openRound(db, n, k), dateOf(n));
}

/** Who played what on the live site in small. */
type Players = { early: string; peter: string; partway: string; east: string; random: string };

/**
 * The live site in small, on 10 December 2026: one-map days 1 and 2 played; five-map days from day 3, one cycle of the
 * old catalogue (days 3 to 11 and the open day 12) and one of the new (day 12 finished, then to day 32 and the open day
 * 33), as 0008's redraw left them; the one-map schedule's cycle through day 46; an older era's days. Days 3 to 7 are
 * played through, day 8 (today) by Peter and part-way by another player, and day 9 by a player east of UTC, whose date
 * is already 11 December. With `day10`, a round of day 10 is opened too, as a player at UTC+14 could from 10:00 UTC on
 * 11 December.
 */
async function liveInSmall(db: Db, { day10 = false } = {}): Promise<Players> {
  await ensureSchedule(2, { db, catalogue: OLD, rng: seeded(11) });
  const early = await newPlayer(db);
  for (const n of [1, 2]) await guess(db, early, await openOneMapDay(db, n), dateOf(n));

  expect(await ensureDaySchedule("modern", FROM, { db, catalogue: OLD, rng: seeded(12), from: FROM })).toBe(true);
  expect(await ensureDaySchedule("modern", 12, { db, catalogue: NEW, rng: seeded(13), from: FROM })).toBe(true);
  expect(await ensureDaySchedule("early-modern", 12, { db, catalogue: EARLY, rng: seeded(14), from: FROM, dataDir: FIXTURE })).toBe(true);
  await ensureEraSchedule("early-modern", 2, { db, catalogue: EARLY, rng: seeded(15), dataDir: FIXTURE });

  for (let n = FROM; n <= 7; n++) await play(db, early, n, [1, 2, 3, 4, 5]);
  const [peter, partway, east, random] = [await newPlayer(db), await newPlayer(db), await newPlayer(db), await newPlayer(db)];
  await play(db, peter, 8, [3, 1, 5, 2, 4]);
  await play(db, partway, 8, [2, 4]);
  await play(db, east, 9, [1]);
  if (day10) await openRound(db, 10, 3);
  // an older era's round of day 10 (its schedule starts two days before the day first asked for), and a random round:
  // neither is the modern daily's
  await guess(db, early, await openRound(db, 10, 1, "early-modern"), dateOf(10));
  const [mine] = await db.insert(puzzle).values({ kind: "random", mapId: OLD.maps[0].id, year: 1945, viewLon: 0, viewLat: 0, playerId: random }).returning({ id: puzzle.id });
  await guess(db, random, mine.id, dateOf(8));

  // the schedule as it stands: modern days 3 to 33, the last short; the one-map cycle through day 46
  const days = byDay(await roundsOf(db, "modern"));
  expect(days.map((d) => d[0].number)).toEqual(range(31).map((i) => FROM + i));
  expect(days.at(-1)!.length).toBeLessThan(DAY_MAPS);
  expect((await dailies(db)).map((d) => d.number)).toEqual(range(46).map((i) => i + 1));
  return { early, peter, partway, east, random };
}

/** Everything in the database the migration may touch, read before it runs. */
async function snapshot(db: Db) {
  return {
    modern: await roundsOf(db, "modern"),
    early: await roundsOf(db, "early-modern"),
    eraDaily: await eraDailies(db, "early-modern"),
    daily: await dailies(db),
    puzzles: await puzzles(db),
    results: await results(db),
  };
}

/**
 * What the migration leaves when it keeps the modern days up to `kept`: those days, and every row of everything else,
 * exactly as they were; no modern day after it; the one-map days up to it. When `kept` is 7, the rounds of days 8 on
 * are gone with their results; otherwise no puzzle or result is.
 */
async function expectKept(db: Db, before: Awaited<ReturnType<typeof snapshot>>, kept: number): Promise<void> {
  expect(await roundsOf(db, "modern")).toEqual(before.modern.filter((r) => r.number <= kept));
  expect(await roundsOf(db, "early-modern")).toEqual(before.early);
  expect(await eraDailies(db, "early-modern")).toEqual(before.eraDaily);
  expect(await dailies(db)).toEqual(before.daily.filter((d) => d.number <= kept));
  const gone = (p: typeof puzzle.$inferSelect) => p.kind === "day_round" && p.era === "modern" && p.roundDay! > kept;
  const keptPuzzles = before.puzzles.filter((p) => !gone(p));
  expect(await puzzles(db)).toEqual(keptPuzzles);
  const ids = new Set(keptPuzzles.map((p) => p.id));
  expect(await results(db)).toEqual(before.results.filter((r) => ids.has(r.puzzleId)));
}

/**
 * What the days drawn after the cut must keep, read back from the database: they follow day `kept` with no hole, five
 * rounds each; the first 105 rounds are one whole cycle of the new catalogue (every map once, the 59 maps of 1880 to
 * 1944 among them); no map twice in a day, 8 places apart inside a day, at least 5 from the day before (the last kept
 * day too); and no map again within R days, counted over the kept days and the one-map days before them.
 */
async function expectRedrawn(db: Db, kept: number): Promise<void> {
  const key = (r: { mapId: string; year: number }) => spanFor(NEW, r.mapId, r.year)?.id;
  const all = byDay(await roundsOf(db, "modern"));
  expect(all.map((d) => d[0].number)).toEqual(range(all.length).map((i) => FROM + i));
  const drawn = all.filter((d) => d[0].number > kept);
  expect(drawn[0][0].number).toBe(kept + 1);
  expect(drawn.length).toBeGreaterThanOrEqual(21);
  for (const d of drawn.slice(0, -1)) expect(d.map((r) => r.roundNo), `day ${d[0].number}`).toEqual([1, 2, 3, 4, 5]);

  const cycle = drawn.flat().slice(0, 105);
  expect(cycle.map(place).sort((x, y) => x - y)).toEqual(range(105));
  expect(cycle.filter((r) => ADDED_IDS.has(r.mapId)).length).toBe(59);

  const keptDays = all.filter((d) => d[0].number <= kept);
  const complete = [...keptDays, ...drawn].filter((d) => d.length === DAY_MAPS);
  for (let i = keptDays.length; i < complete.length; i++) {
    const day = complete[i];
    expect(new Set(day.map(key)).size, `day ${day[0].number}`).toBe(DAY_MAPS);
    for (const x of day) for (const y of day) if (x !== y) expect(Math.abs(place(x) - place(y)), `day ${x.number}`).toBeGreaterThanOrEqual(MODERN_DAY_GAP);
    for (const x of day) for (const y of complete[i - 1]) expect(Math.abs(place(x) - place(y)), `day ${x.number} after ${y.number}`).toBeGreaterThanOrEqual(DAY_GAP);
  }

  const r = repeatWindow(105);
  const oneMap = (await dailies(db)).filter((d) => d.number < FROM).map((d) => ({ number: d.number, ids: [key(d)] }));
  const shown = [...oneMap, ...complete.map((d) => ({ number: d[0].number, ids: d.map(key) }))];
  const seen = new Map<string | undefined, number>();
  for (const { number, ids: shownIds } of shown) {
    if (number > kept) for (const id of shownIds) if (seen.has(id)) expect(number - seen.get(id)!, `${id} on days ${seen.get(id)} and ${number}`).toBeGreaterThan(r);
    for (const id of shownIds) seen.set(id, number);
  }
}

/** A data folder whose every NEW map has a play file (a copy of the fixture's), so the rounds can be opened and played. */
async function withPlayFiles<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "globeyear-redraw-"));
  try {
    await mkdir(join(dir, "maps"));
    for (const m of NEW.maps) await copyFile(join(FIXTURE, "maps", "m0f3a5c7e9b1d.play.json"), join(dir, "maps", `${m.id}.play.json`));
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("migration 0009_redraw-modern-days-8-apart", () => {
  test("before 12:00 UTC on 11 December: every modern day from day 8 goes, played or not, and is drawn again 8 apart", async () => {
    for (const when of [MORNING, BEFORE]) {
      await withDb(async (db) => {
        const players = await liveInSmall(db, { day10: when === BEFORE });
        const before = await snapshot(db);
        const statsBefore = await getStats(players.peter, dateOf(8), { db, now: () => new Date(`${dateOf(8)}T17:00:00Z`), epoch: EPOCH });
        expect(statsBefore.daily.days.map((d) => d.date)).toEqual([dateOf(8)]);

        await applyAt(db, when);

        // days 1 to 7 and everything else as they were; days 8 on gone, with today's plays and day 9's (and day 10's,
        // opened at UTC+14 in the last two hours), and the one-map days after day 7
        await expectKept(db, before, 7);
        expect(before.puzzles.filter((p) => p.kind === "day_round" && p.era === "modern" && p.roundDay! >= 8).length).toBeGreaterThan(0);
        expect((await results(db)).some((r) => r.playerId === players.peter || r.playerId === players.partway || r.playerId === players.east)).toBe(false);

        // the next request draws day 8 again from the catalogue the server reads now, 8 places apart, the 1880s in reach
        await withPlayFiles(async (dir) => {
          const deps: RoundDeps = { db, catalogue: NEW, dataDir: dir, now: () => new Date(`${dateOf(8)}T17:00:00Z`), epoch: EPOCH, rng: seeded(21), fiveMapFrom: FROM, secret: SECRET };
          // Peter, who finished day 8, finds it unplayed: no round played, round 1 of his order next, no score
          const day = await getDay(players.peter, dateOf(8), deps);
          expect(day).toMatchObject({ number: 8, maps: 5, played: [], score: null, common: null });
          expect(day.next?.round).toBe(1);
          // and his stats count day 8 no more, until he plays it again
          const stats = await getStats(players.peter, dateOf(8), deps);
          expect(stats.daily.days).toEqual([]);
          // whoever played days 3 to 7 keeps them
          expect((await getStats(players.early, dateOf(8), deps)).daily.days.map((d) => d.date)).toEqual(range(7).map((i) => dateOf(i + 1)));
        });
        await expectRedrawn(db, 7);
      });
    }
  }, 60_000);

  test("from 12:00 UTC on 11 December: no played day is deleted, only the days after the last one opened, as 0008", async () => {
    for (const [day10, kept] of [[false, 9], [true, 10]] as const) {
      await withDb(async (db) => {
        await liveInSmall(db, { day10 });
        const before = await snapshot(db);

        await applyAt(db, AFTER);

        // day 8 played, day 9 played at UTC+ and, with day10, a round of day 10 opened: kept up to the last of them
        await expectKept(db, before, kept);
        expect(await puzzles(db)).toEqual(before.puzzles);
        expect(await results(db)).toEqual(before.results);
        await ensureDaySchedule("modern", kept + 1, { db, catalogue: NEW, rng: seeded(31), from: FROM });
        await expectRedrawn(db, kept);
      });
    }
  }, 60_000);

  test("never touches days 1 to 7, opened or not, and leaves a fresh database empty", async () => {
    for (const when of [MORNING, AFTER]) {
      await withDb(async (db) => {
        // withDb has applied every migration, this one included, to an empty database
        expect(await dailies(db)).toEqual([]);
        expect(await db.select().from(dayRound)).toEqual([]);
        expect(await puzzles(db)).toEqual([]);

        // stored days 3 to 12, nobody past day 5
        await ensureSchedule(2, { db, catalogue: OLD, rng: seeded(41) });
        await ensureDaySchedule("modern", FROM, { db, catalogue: OLD, rng: seeded(42), from: FROM });
        const me = await newPlayer(db);
        await play(db, me, 5, [1]);
        const before = await snapshot(db);
        await applyAt(db, when);
        await expectKept(db, before, 7);
      });
    }
  });

  test("runs once, through Drizzle's migrator, by the database's own clock", async () => {
    const parent = await mkdtemp(join(tmpdir(), "globeyear-migrations-"));
    try {
      await withDb(async (db) => {
        await liveInSmall(db, { day10: true });
        const before = await snapshot(db);
        const [{ early }] = await db.execute<{ early: boolean }>(sql`select now() < ${GUARD}::timestamptz as early`);

        // the deploy's pre-deploy command: Drizzle's migrator applies what this database does not have yet
        await migrate(db, { migrationsFolder: MIGRATIONS });
        // before the guard's time (as on 10 December) day 7 is the last kept; after it, day 10, the last opened
        await expectKept(db, before, early ? 7 : 10);

        // a later deploy does not run it again: the days drawn since, which nobody has opened, stay
        await ensureDaySchedule("modern", 12, { db, catalogue: NEW, rng: seeded(51), from: FROM });
        const drawn = await roundsOf(db, "modern");
        await migrate(db, { migrationsFolder: MIGRATIONS });
        expect(await roundsOf(db, "modern")).toEqual(drawn);
      }, await olderMigrations(parent, await migrationsBefore()));
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  }, 60_000);

  test("waits for the five-map schedule's lock, so a day drawn at the same time follows day 7 with no hole", async () => {
    await withDb(async (db) => {
      await liveInSmall(db);
      // a request, while the migration runs, for a day past the stored ones (34), which takes the schedule's lock
      let drawing: Promise<unknown> | undefined;
      await applyAt(db, MORNING, async () => {
        drawing = ensureDaySchedule("modern", 34, { db, catalogue: NEW, rng: seeded(61), from: FROM }).then(
          () => "drawn",
          (e: unknown) => e,
        );
        const early = await Promise.race([drawing, new Promise((resolve) => setTimeout(() => resolve("waiting"), 500))]);
        expect(early).toBe("waiting");
      });
      expect(await drawing).toBe("drawn");
      // drawn after the deletion was committed: from day 8, with no hole
      await expectRedrawn(db, 7);
    });
  });

  test("a guess being stored on day 8 at that moment is waited for, then deleted with its day", async () => {
    await withDb(async (db) => {
      const { partway } = await liveInSmall(db);
      // round 3 of day 8, opened by Peter, not yet guessed by the player part-way through the day
      const [{ id: round3 }] = await db
        .select({ id: puzzle.id })
        .from(puzzle)
        .where(and(eq(puzzle.kind, "day_round"), eq(puzzle.era, "modern"), eq(puzzle.roundDay, 8), eq(puzzle.roundNo, 3)));

      // the guess's transaction is still open when the migration starts
      let stored!: () => void;
      let release!: () => void;
      const isStored = new Promise<void>((resolve) => (stored = resolve));
      const released = new Promise<void>((resolve) => (release = resolve));
      const guessing = db.transaction(async (tx) => {
        await tx.insert(result).values({ playerId: partway, puzzleId: round3, guessYear: 1950, distance: 1, score: 99, localDate: dateOf(8), tookMs: 1_000 });
        stored();
        await released;
      });
      await isStored;
      const migrating = applyAt(db, MORNING).then(
        () => "done",
        (e: unknown) => e,
      );
      try {
        expect(await Promise.race([migrating, new Promise((resolve) => setTimeout(() => resolve("waiting"), 500))])).toBe("waiting");
      } finally {
        // commits the guess even when the check above fails, so the database can be dropped
        release();
        await guessing;
      }
      expect(await migrating).toBe("done");
      expect(await db.select().from(result).where(eq(result.puzzleId, round3))).toEqual([]);
      expect(await db.select().from(puzzle).where(eq(puzzle.id, round3))).toEqual([]);
    });
  });

  test("a guess or a round asked for while it runs waits, and then finds the day gone: nothing is written on it", async () => {
    await withDb(async (db) => {
      await liveInSmall(db);
      const newcomer = await newPlayer(db);
      const [round3] = await db
        .select({ id: puzzle.id })
        .from(puzzle)
        .where(and(eq(puzzle.kind, "day_round"), eq(puzzle.era, "modern"), eq(puzzle.roundDay, 8), eq(puzzle.roundNo, 3)));
      let guessing: Promise<unknown> | undefined;
      let opening: Promise<unknown> | undefined;
      await applyAt(db, MORNING, async () => {
        // a newcomer's guess on round 3 of day 8, and round 3 of day 8 opened (as if it had no puzzle yet)
        guessing = guess(db, newcomer, round3.id, dateOf(8)).then(
          () => "stored",
          (e: unknown) => e,
        );
        opening = db
          .insert(puzzle)
          .values({ kind: "day_round", era: "modern", mapId: OLD.maps[0].id, year: 1945, viewLon: 0, viewLat: 0, roundDay: 8, roundNo: 3 })
          .then(
            () => "opened",
            (e: unknown) => e,
          );
        const early = await Promise.race([Promise.all([guessing, opening]), new Promise((resolve) => setTimeout(() => resolve("waiting"), 500))]);
        expect(early).toBe("waiting");
      });
      // both refused by their foreign keys once the migration commits: the round's puzzle, the day's round
      for (const outcome of [await guessing, await opening]) expect(String((outcome as { cause?: unknown })?.cause ?? outcome)).toMatch(/foreign key/);
      expect(await db.select().from(result).where(eq(result.playerId, newcomer))).toEqual([]);
      expect(await db.select().from(puzzle).where(and(eq(puzzle.kind, "day_round"), eq(puzzle.era, "modern"), eq(puzzle.roundDay, 8)))).toEqual([]);
    });
  });
});
