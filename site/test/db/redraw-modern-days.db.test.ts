// The one-off redraw of the modern era's days stored ahead (migration 0008_redraw-modern-days). Peter, 10 December
// 2026: "get rid of the future set dates, tomorrow should have the new years added to the modern potential years
// played". The days ahead were drawn while the catalogue held 1945 to 2025; release v0.4.0 added 1880 to 1944. The
// migration keeps every modern day up to and including the last one anyone opened (a puzzle row, one map or five, or
// a result, which always has its puzzle) and deletes the modern days after it, in day_round and in the one-map daily
// table, so the scheduler draws them again from the catalogue it reads. The older eras' days are not touched.
//
// Each test in a database of its own. Needs Postgres: `docker compose up -d --wait` in site/.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { and, asc, eq, gte, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { beforeAll, describe, expect, test } from "vitest";
import type { Era, OlderEra } from "../../src/game/eras";
import { spanFor } from "../../src/server/catalogue";
import type { Catalogue } from "../../src/server/catalogue";
import type { Db } from "../../src/server/db/client";
import { daily, dayRound, eraDaily, player, result } from "../../src/server/db/schema";
// the puzzle table as these migrations know it: the database here stops before 0010, which added a column
import { puzzleBefore0010 as puzzle } from "./puzzle-before-0010";
import { DAY_GAP, DAY_MAPS, repeatWindow } from "../../src/server/day-schedule";
import { ensureDaySchedule } from "../../src/server/five-map-schedule";
import { ensureEraSchedule, ensureSchedule } from "../../src/server/schedule";
import { seeded } from "../seeded";
import { MIGRATIONS, olderMigrations, requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);

const TAG = "0008_redraw-modern-days";
const FIXTURE = fileURLToPath(new URL("../fixtures/data", import.meta.url));
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const clues: string[] = [];
const idOf = (prefix: string, i: number) => `m${prefix}${(i + 1).toString(16).padStart(11, "0")}`;

/** The modern catalogue before v0.4.0, in small: 46 one-year maps from 1945, as the real one had 46 maps. */
const OLD: Catalogue = { era: "modern", firstYear: 1945, lastYear: 1990, maps: range(46).map((i) => ({ id: idOf("0", i), startYear: 1945 + i, endYear: 1945 + i, clues })) };
/** The 59 maps v0.4.0 added, in small: one-year maps from 1880, ids of their own. */
const ADDED = range(59).map((i) => ({ id: idOf("b", i), startYear: 1880 + i, endYear: 1880 + i, clues }));
/** The modern catalogue of v0.4.0, in small: the 59 added maps and the 46 before, 105 places. */
const NEW: Catalogue = { era: "modern", firstYear: 1880, lastYear: 1990, maps: [...ADDED, ...OLD.maps] };
const ADDED_IDS = new Set(ADDED.map((m) => m.id));
/** An older era of 116 three-year spans, each its own map. */
const EARLY: Catalogue = {
  era: "early-modern",
  firstYear: 1492,
  lastYear: 1492 + 3 * 116 - 1,
  maps: range(116).map((i) => ({ id: idOf("a", i), startYear: 1492 + 3 * i, endYear: 1492 + 3 * i + 2, clues })),
};

/** The first five-map day: days 1 to 9 are one-map days of the `daily` table, as before the switch on the live site. */
const FROM = 10;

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

/** A stored map's place in `c`: its id's, in time order (a modern place is a map id). */
function placer(c: Catalogue): (r: { mapId: string; year: number }) => number {
  const ids = [...new Set([...c.maps].sort((a, b) => a.startYear - b.startYear).map((m) => m.id))];
  return (r) => ids.indexOf(spanFor(c, r.mapId, r.year)?.id ?? "");
}

/** The migration's statements, as Drizzle's migrator cuts them (readMigrationFiles: at each statement breakpoint). */
async function statements(): Promise<string[]> {
  const text = await readFile(join(MIGRATIONS, `${TAG}.sql`), "utf8");
  return text
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** Runs the migration's statements in one transaction, as the migrator does; `whileOpen` runs before the commit. */
async function applyByHand(db: Db, whileOpen: () => Promise<void> = async () => {}): Promise<void> {
  const sqls = await statements();
  await db.transaction(async (tx) => {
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

/** Opens round `k` of modern day `n` as the server does (its puzzle, made from its day_round row); returns its id. */
async function openRound(db: Db, n: number, k: number): Promise<string> {
  const [planned] = await db
    .select()
    .from(dayRound)
    .where(and(eq(dayRound.era, "modern"), eq(dayRound.number, n), eq(dayRound.roundNo, k)));
  const [row] = await db
    .insert(puzzle)
    .values({ kind: "day_round", era: "modern", mapId: planned.mapId, year: planned.year, viewLon: planned.viewLon, viewLat: planned.viewLat, roundDay: n, roundNo: k })
    .returning({ id: puzzle.id });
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

const guess = (db: Db, playerId: string, puzzleId: string) =>
  db.insert(result).values({ playerId, puzzleId, guessYear: 1960, distance: 2, score: 95, localDate: "2026-12-10", tookMs: 5_000 });

/**
 * The live site in small, on the morning of the deploy: one-map days 1 to 9 played; five-map days from day 10 drawn
 * from the old catalogue, one whole cycle of 46 maps, so days 10 to 18 and the open day 19 (one round); the one-map
 * schedule's cycle stored through day 46; an older era's days stored too. Day 10 is played through, day 11 part-played,
 * and day 12 opened by one player a day ahead of UTC (a puzzle row, no result yet). Days 13 to 19 nobody has opened.
 */
async function liveInSmall(db: Db): Promise<void> {
  await ensureSchedule(9, { db, catalogue: OLD, rng: seeded(11) });
  const one = await newPlayer(db);
  for (let n = 1; n <= 9; n++) await guess(db, one, await openOneMapDay(db, n));

  expect(await ensureDaySchedule("modern", 12, { db, catalogue: OLD, rng: seeded(12), from: FROM })).toBe(true);
  expect(await ensureDaySchedule("early-modern", 12, { db, catalogue: EARLY, rng: seeded(13), from: FROM, dataDir: FIXTURE })).toBe(true);
  await ensureEraSchedule("early-modern", 9, { db, catalogue: EARLY, rng: seeded(14), dataDir: FIXTURE });

  const [a, b] = [await newPlayer(db), await newPlayer(db)];
  for (let k = 1; k <= DAY_MAPS; k++) await guess(db, a, await openRound(db, 10, k));
  await guess(db, b, await openRound(db, 11, 2));
  await openRound(db, 11, 4);
  await openRound(db, 12, 3);

  // the schedule as it stands: modern days 10 to 19, the last short; the one-map cycle through day 46
  const days = byDay(await roundsOf(db, "modern"));
  expect(days.map((d) => d[0].number)).toEqual(range(10).map((i) => FROM + i));
  expect(days.at(-1)!.length).toBe(46 - 9 * DAY_MAPS);
  expect((await dailies(db)).map((d) => d.number)).toEqual(range(46).map((i) => i + 1));
}

/** Everything the migration must leave alone, read before it runs. */
async function untouched(db: Db) {
  return {
    modern: (await roundsOf(db, "modern")).filter((r) => r.number <= 12),
    early: await roundsOf(db, "early-modern"),
    eraDaily: await eraDailies(db, "early-modern"),
    daily: (await dailies(db)).filter((d) => d.number <= 12),
    puzzles: await puzzles(db),
    results: await results(db),
  };
}

/**
 * What the days drawn after the cut must keep, read back from the database: they follow day `last` with no hole, five
 * rounds each; the first 105 rounds are one whole cycle of the new catalogue (every map once, the 59 added among them);
 * no map twice in a day, 5 places apart inside a day and at least `across` from the day before (the last kept day
 * too); and no map again within R days of the new catalogue, counted over the kept five-map days and the one-map days
 * before them.
 */
async function expectRedrawn(db: Db, last: number, across: number): Promise<void> {
  const place = placer(NEW);
  const key = (r: { mapId: string; year: number }) => spanFor(NEW, r.mapId, r.year)?.id;
  const all = byDay(await roundsOf(db, "modern"));
  expect(all.map((d) => d[0].number)).toEqual(range(all.length).map((i) => FROM + i));
  const drawn = all.filter((d) => d[0].number > last);
  expect(drawn.length).toBeGreaterThanOrEqual(21);
  for (const d of drawn.slice(0, -1)) expect(d.map((r) => r.roundNo), `day ${d[0].number}`).toEqual([1, 2, 3, 4, 5]);

  const cycle = drawn.flat().slice(0, 105);
  expect(cycle.map(place).sort((x, y) => x - y)).toEqual(range(105));
  expect(cycle.filter((r) => ADDED_IDS.has(r.mapId)).length).toBe(59);

  const kept = all.filter((d) => d[0].number <= last);
  const complete = [...kept, ...drawn].filter((d) => d.length === DAY_MAPS);
  for (let i = kept.length; i < complete.length; i++) {
    const day = complete[i];
    expect(new Set(day.map(key)).size, `day ${day[0].number}`).toBe(DAY_MAPS);
    for (const x of day) for (const y of day) if (x !== y) expect(Math.abs(place(x) - place(y)), `day ${x.number}`).toBeGreaterThanOrEqual(DAY_GAP);
    for (const x of day) for (const y of complete[i - 1]) expect(Math.abs(place(x) - place(y)), `day ${x.number} after ${y.number}`).toBeGreaterThanOrEqual(across);
  }

  // R over every day shown: the one-map days before the switch, the kept five-map days, the new ones
  const r = repeatWindow(105);
  const oneMap = (await dailies(db)).filter((d) => d.number < FROM).map((d) => ({ number: d.number, ids: [key(d)] }));
  const shown = [...oneMap, ...complete.map((d) => ({ number: d[0].number, ids: d.map(key) }))];
  const seen = new Map<string | undefined, number>();
  for (const { number, ids } of shown) {
    if (number > last) for (const id of ids) if (seen.has(id)) expect(number - seen.get(id)!, `${id} on days ${seen.get(id)} and ${number}`).toBeGreaterThan(r);
    for (const id of ids) seen.set(id, number);
  }
}

describe("migration 0008_redraw-modern-days", () => {
  test("deletes the modern days after the last one opened, keeps the rest as they were, and runs once", async () => {
    const parent = await mkdtemp(join(tmpdir(), "globeyear-migrations-"));
    try {
      await withDb(async (db) => {
        await liveInSmall(db);
        const before = await untouched(db);

        // the deploy's pre-deploy command: Drizzle's migrator applies what this database does not have yet, here up to
        // this migration (0009, which redrew the modern days again from day 8, has its own test:
        // redraw-modern-days-8-apart.db.test.ts)
        const throughThis = await olderMigrations(parent, (await migrationsBefore()) + 1);
        await migrate(db, { migrationsFolder: throughThis });

        // the days anyone opened, and every day before them, are as they were; the older era is as it was
        expect(await roundsOf(db, "modern")).toEqual(before.modern);
        expect(await roundsOf(db, "early-modern")).toEqual(before.early);
        expect(before.early.at(-1)!.number).toBeGreaterThan(12);
        expect(await eraDailies(db, "early-modern")).toEqual(before.eraDaily);
        expect(await puzzles(db)).toEqual(before.puzzles);
        expect(await results(db)).toEqual(before.results);
        // the one-map schedule is cut at the same day: days 1 to 12 stay, 13 to 46 are gone
        expect(await dailies(db)).toEqual(before.daily);
        expect(before.daily.map((d) => d.number)).toEqual(range(12).map((i) => i + 1));

        // the next request draws the days again from the catalogue the server reads now, from day 13 on
        expect(await ensureDaySchedule("modern", 13, { db, catalogue: NEW, rng: seeded(15), from: FROM })).toBe(true);
        await expectRedrawn(db, 12, 2);
        // the one-map schedule (read again only with FIVE_MAP_FROM off) also goes on from day 13 with the new maps
        await ensureSchedule(13, { db, catalogue: NEW, rng: seeded(16) });
        const oneMap = await db.select().from(daily).where(gte(daily.number, 13)).orderBy(asc(daily.number));
        expect(oneMap.map((d) => d.number)).toEqual(range(105).map((i) => 13 + i));
        expect(new Set(oneMap.map((d) => d.mapId))).toEqual(new Set(NEW.maps.map((m) => m.id)));
        expect(oneMap[0].mapId).not.toBe(before.daily.at(-1)!.mapId);

        // a later deploy does not run it again: the days just drawn, which nobody has opened, stay
        const drawn = await roundsOf(db, "modern");
        const oneMapAll = await dailies(db);
        await migrate(db, { migrationsFolder: throughThis });
        expect(await roundsOf(db, "modern")).toEqual(drawn);
        expect(await dailies(db)).toEqual(oneMapAll);
      }, await olderMigrations(parent, await migrationsBefore()));
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  });

  test("a fresh database is left empty, and one where nobody opened a modern day loses every modern day stored", async () => {
    await withDb(async (db) => {
      // withDb has applied every migration, this one included, to an empty database
      expect(await dailies(db)).toEqual([]);
      expect(await db.select().from(dayRound)).toEqual([]);
      expect(await db.select().from(eraDaily)).toEqual([]);
      expect(await puzzles(db)).toEqual([]);

      await ensureSchedule(9, { db, catalogue: OLD, rng: seeded(21) });
      await ensureDaySchedule("modern", 12, { db, catalogue: OLD, rng: seeded(22), from: FROM });
      await ensureDaySchedule("early-modern", 12, { db, catalogue: EARLY, rng: seeded(23), from: FROM, dataDir: FIXTURE });
      const early = await roundsOf(db, "early-modern");
      await applyByHand(db);

      expect(await roundsOf(db, "modern")).toEqual([]);
      expect(await dailies(db)).toEqual([]);
      expect(await roundsOf(db, "early-modern")).toEqual(early);
      // and the schedule starts again where a new one starts: two days before the day asked for
      await ensureDaySchedule("modern", 14, { db, catalogue: NEW, rng: seeded(24), from: FROM });
      expect((await roundsOf(db, "modern"))[0].number).toBe(12);
    });
  });

  test("waits for the five-map schedule's lock, so a day drawn at the same time follows the kept days with no hole", async () => {
    await withDb(async (db) => {
      await ensureDaySchedule("modern", 12, { db, catalogue: OLD, rng: seeded(31), from: FROM });
      const a = await newPlayer(db);
      await guess(db, a, await openRound(db, 10, 1));

      // the previous version, still serving while the migration runs, is asked for a day past the stored ones
      let drawing: Promise<unknown> | undefined;
      await applyByHand(db, async () => {
        drawing = ensureDaySchedule("modern", 21, { db, catalogue: NEW, rng: seeded(32), from: FROM }).then(
          () => "drawn",
          (e: unknown) => e,
        );
        const early = await Promise.race([drawing, new Promise((resolve) => setTimeout(() => resolve("waiting"), 500))]);
        expect(early).toBe("waiting");
      });
      expect(await drawing).toBe("drawn");

      // day 10 kept, and the new cycle from day 11, written after the deletion was committed
      await expectRedrawn(db, 10, 2);
    });
  });

  test("waits for a round being opened at that moment, and keeps its day", async () => {
    await withDb(async (db) => {
      await ensureDaySchedule("modern", 12, { db, catalogue: OLD, rng: seeded(41), from: FROM });
      await openRound(db, 10, 1);
      const day11 = (await roundsOf(db, "modern")).filter((r) => r.number === 11);

      // a player opens day 11 (its first puzzle) in a transaction still open when the migration starts
      let opened!: () => void;
      let release!: () => void;
      const isOpen = new Promise<void>((resolve) => (opened = resolve));
      const released = new Promise<void>((resolve) => (release = resolve));
      const opening = db.transaction(async (tx) => {
        const [planned] = day11;
        await tx.insert(puzzle).values({ kind: "day_round", era: "modern", mapId: planned.mapId, year: planned.year, viewLon: 0, viewLat: 0, roundDay: 11, roundNo: 1 });
        opened();
        await released;
      });
      await isOpen;
      const migrating = applyByHand(db).then(
        () => "done",
        (e: unknown) => e,
      );
      try {
        expect(await Promise.race([migrating, new Promise((resolve) => setTimeout(() => resolve("waiting"), 500))])).toBe("waiting");
      } finally {
        // commits the opening transaction even when the check above fails, so the database can be dropped
        release();
        await opening;
      }
      expect(await migrating).toBe("done");

      // day 11 counts as opened: it stays whole, and only the days after it go
      const stored = await roundsOf(db, "modern");
      expect(stored.filter((r) => r.number === 11)).toEqual(day11);
      expect(Math.max(...stored.map((r) => r.number))).toBe(11);
    });
  });
});
