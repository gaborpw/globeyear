// The All eras daily's stored schedule (ensureAllErasDay in src/server/all-eras-schedule.ts; docs/all-eras-daily.md,
// sections 2 and 3), each test in a database of its own. The draw's own rules are tested at length, without a database,
// in test/all-eras-day.test.ts; these check what storing adds: the day written once and whole, requests at once, each
// era's own day stored first and kept away from (rule 4), the days around read back as far as the largest R reaches
// (historyDays), map ids read through the catalogue's aliases, and that nothing stored can stop it.
// Needs Postgres: `docker compose up -d --wait` in site/.
import { and, asc, eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { Era, OlderEra } from "../../src/game/eras";
import { MAX_DAY, ensureAllErasDay } from "../../src/server/all-eras-schedule";
import { MAX_PER_ERA } from "../../src/server/all-eras-day";
import { spanFor } from "../../src/server/catalogue";
import type { Catalogue } from "../../src/server/catalogue";
import type { Db } from "../../src/server/db/client";
import { allErasRound, dayRound } from "../../src/server/db/schema";
import { DAY_MAPS, dayGapOf } from "../../src/server/day-schedule";
import { placesOf } from "../../src/server/five-map-schedule";
import { seeded } from "../seeded";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);
afterEach(() => {
  vi.restoreAllMocks();
});

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const clues: string[] = [];
const idOf = (prefix: string, i: number) => `m${prefix}${(i + 1).toString(16).padStart(11, "0")}`;

/** A modern catalogue of `n` one-year maps from 1880, each its own id. */
function modernOf(n: number, prefix = "0"): Catalogue {
  const maps = range(n).map((i) => ({ id: idOf(prefix, i), startYear: 1880 + i, endYear: 1880 + i, clues }));
  return { era: "modern", firstYear: 1880, lastYear: 1880 + n, maps };
}

/** An older era of `n` three-year spans from `first`, each its own map. */
function olderOf(era: OlderEra, n: number, first: number, prefix: string): Catalogue {
  const maps = range(n).map((i) => ({ id: idOf(prefix, i), startYear: first + 3 * i, endYear: first + 3 * i + 2, clues }));
  return { era, firstYear: first, lastYear: first + 3 * n - 1, maps };
}

/** The eras of data release v0.5.0, as counts of places: ancient and medieval 151, early modern 116, modern 104. */
const ANCIENT = olderOf("classical-ancient", 151, -1000, "a");
const MEDIEVAL = olderOf("medieval", 151, 500, "b");
const EARLY = olderOf("early-modern", 116, 1492, "c");
const MODERN = modernOf(104);
const ALL = [ANCIENT, MEDIEVAL, EARLY, MODERN];

type Row = typeof allErasRound.$inferSelect;

async function dayOf(db: Db, n: number): Promise<Row[]> {
  return db.select().from(allErasRound).where(eq(allErasRound.number, n)).orderBy(asc(allErasRound.roundNo));
}

/** A stored round's place in its era's list (placesOf), through the catalogue's aliases; -1 when it has none. */
function placeIn(catalogues: Catalogue[]): (r: { era: Era; mapId: string; year: number }) => number {
  const placers = new Map(catalogues.map((c) => [c.era, placesOf(c).placeOf]));
  return (r) => placers.get(r.era)?.(r.mapId, r.year) ?? -1;
}

/** A row of all_eras_round for place `place` of `c`, on day `number`, round `roundNo`, at its span's first year. */
function rowAt(c: Catalogue, number: number, roundNo: number, place: number, mapId?: string): typeof allErasRound.$inferInsert {
  const { id, entries } = placesOf(c).places[place];
  return { number, roundNo, era: c.era, mapId: mapId ?? id, year: entries[0].startYear, viewLon: 0, viewLat: 0 };
}

/** What every stored day holds: five rounds 1 to 5, at most two of one era, each year in its map's span and never 0, every view in range. */
function expectWholeDay(rows: Row[], catalogues: Catalogue[], cap = MAX_PER_ERA): void {
  expect(rows.map((r) => r.roundNo)).toEqual([1, 2, 3, 4, 5]);
  for (const era of new Set(rows.map((r) => r.era))) expect(rows.filter((r) => r.era === era).length, era).toBeLessThanOrEqual(cap);
  for (const r of rows) {
    const c = catalogues.find((x) => x.era === r.era)!;
    expect(spanFor(c, r.mapId, r.year), `${r.era} ${r.mapId} ${r.year}`).toBeDefined();
    expect(r.year).not.toBe(0);
    expect(r.viewLon >= -180 && r.viewLon < 180 && r.viewLat >= -60 && r.viewLat <= 60, `${r.viewLon} ${r.viewLat}`).toBe(true);
  }
  expect(new Set(rows.map((r) => `${r.era}:${r.mapId}`)).size).toBe(DAY_MAPS);
}

describe("ensureAllErasDay", () => {
  test("draws the day once, whole: five rounds, at most two of an era, each era's own day stored first and kept away from", async () => {
    await withDb(async (db) => {
      await ensureAllErasDay(10, { db, catalogues: ALL, rng: seeded(1), from: 1 });
      const rows = await dayOf(db, 10);
      expectWholeDay(rows, ALL);
      // every era's own five-map day 10 is stored, and each round keeps its era's gap from its era's five maps
      const place = placeIn(ALL);
      for (const c of ALL) {
        const own = await db.select().from(dayRound).where(and(eq(dayRound.era, c.era), eq(dayRound.number, 10)));
        expect(own, c.era).toHaveLength(DAY_MAPS);
        for (const r of rows.filter((x) => x.era === c.era)) {
          for (const q of own) expect(Math.abs(place(r) - place(q)), `${c.era}: ${place(r)} by ${place(q)}`).toBeGreaterThanOrEqual(dayGapOf(c.era));
        }
      }
      // only the day asked for: no day around it is drawn ahead
      expect(await db.select().from(allErasRound)).toHaveLength(DAY_MAPS);
    });
  });

  test("a day already stored is left as it is, whatever the random numbers", async () => {
    await withDb(async (db) => {
      await ensureAllErasDay(10, { db, catalogues: ALL, rng: seeded(1), from: 1 });
      const first = await dayOf(db, 10);
      await ensureAllErasDay(10, { db, catalogues: ALL, rng: seeded(2), from: 1 });
      expect(await dayOf(db, 10)).toEqual(first);
    });
  });

  test("many requests at once, for one day and the days next to it, write each day once and keep the rules between them", async () => {
    await withDb(async (db) => {
      const asked = [10, 10, 11, 9, 11, 10, 9, 12];
      await Promise.all(asked.map((n, i) => ensureAllErasDay(n, { db, catalogues: ALL, rng: seeded(i + 1), from: 1 })));
      const place = placeIn(ALL);
      const days = await Promise.all([9, 10, 11, 12].map((n) => dayOf(db, n)));
      for (const rows of days) expectWholeDay(rows, ALL);
      expect(await db.select().from(allErasRound)).toHaveLength(4 * DAY_MAPS);
      // no map twice over the four days (R is 40 or more), and the gap against the day before, within an era
      const shown = days.flat().map((r) => `${r.era}:${r.mapId}`);
      expect(new Set(shown).size).toBe(shown.length);
      for (let d = 1; d < days.length; d++) {
        for (const r of days[d]) {
          for (const q of days[d - 1].filter((x) => x.era === r.era)) {
            expect(Math.abs(place(r) - place(q)), `days ${9 + d - 1} and ${9 + d}, ${r.era}`).toBeGreaterThanOrEqual(dayGapOf(r.era));
          }
        }
      }
    });
  });

  test("the history read reaches the largest R of the eras held now: 64 days for an era grown to 160 places", async () => {
    await withDb(async (db) => {
      // medieval alone, 160 places, R 64: maps shown 64 days before are kept back, those 65 days before are not
      const grown = olderOf("medieval", 160, 500, "b");
      const kept = [10, 40, 70, 100, 130];
      const open = [20, 50, 80, 110, 140];
      const place = placeIn([grown]);
      let openShown = 0;
      for (const n of range(30).map((i) => 1_000 + 200 * i)) {
        await db.insert(allErasRound).values(kept.map((p, k) => rowAt(grown, n - 64, k + 1, p)));
        await db.insert(allErasRound).values(open.map((p, k) => rowAt(grown, n - 65, k + 1, p)));
        await ensureAllErasDay(n, { db, catalogues: [grown], rng: seeded(n), from: null });
        // the whole day, five rounds of the one era (its cap rises to five), before its places are looked at
        const rows = await dayOf(db, n);
        expectWholeDay(rows, [grown], DAY_MAPS);
        const drawn = rows.map(place);
        expect(drawn.filter((p) => kept.includes(p)), `day ${n}: ${drawn}`).toEqual([]);
        openShown += drawn.filter((p) => open.includes(p)).length;
      }
      expect(openShown).toBeGreaterThan(0);
    });
  });

  test("a map a release renamed still counts as shown: the day after it keeps away from it", async () => {
    await withDb(async (db) => {
      // every modern map's old id aliased to its new one, as a release that renamed them all would
      const renamed: Catalogue = {
        ...MODERN,
        aliases: MODERN.maps.map((m, i) => ({ id: idOf("e", i), startYear: m.startYear, endYear: m.endYear, to: m.id })),
      };
      // three maps the day before, and the days drawn 100 apart, past each other's R of 40, so the rules always fit
      const before = [5, 55, 100];
      const place = placeIn([renamed]);
      for (const n of range(20).map((i) => 100 + 100 * i)) {
        // the day before, stored under the old ids
        await db.insert(allErasRound).values(before.map((p, k) => rowAt(renamed, n - 1, k + 1, p, idOf("e", p))));
        await ensureAllErasDay(n, { db, catalogues: [renamed], rng: seeded(n), from: null });
        const rows = await dayOf(db, n);
        expectWholeDay(rows, [renamed], DAY_MAPS);
        for (const p of rows.map(place)) {
          for (const q of before) expect(Math.abs(p - q), `day ${n}: ${p} after ${q}`).toBeGreaterThanOrEqual(dayGapOf("modern"));
        }
      }
    });
  });

  test("stored rounds of an era the data no longer holds, or of a map it no longer has, are passed over", async () => {
    await withDb(async (db) => {
      await db.insert(allErasRound).values([
        rowAt(ANCIENT, 9, 1, 3),
        rowAt(ANCIENT, 9, 2, 60),
        { ...rowAt(MODERN, 9, 3, 0), mapId: "mfffffffffff0" },
        rowAt(MODERN, 9, 4, 50),
        rowAt(MEDIEVAL, 9, 5, 7),
      ]);
      const held = [MEDIEVAL, EARLY, MODERN];
      await ensureAllErasDay(10, { db, catalogues: held, rng: seeded(3), from: 1 });
      const rows = await dayOf(db, 10);
      expectWholeDay(rows, held);
      expect(rows.some((r) => r.era === "classical-ancient")).toBe(false);
    });
  });

  test("an era whose own day cannot be read is passed over for rule 4, with one log line, and the day is still drawn", async () => {
    await withDb(async (db) => {
      // modern's five-map schedule stored at day 1: day 1,000 is more than 366 days from it, schedule_too_far
      await db.insert(dayRound).values(range(5).map((k) => ({ era: "modern" as const, number: 1, roundNo: k + 1, mapId: idOf("0", 10 * k), year: 1880 + 10 * k, viewLon: 0, viewLat: 0 })));
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      await ensureAllErasDay(1_000, { db, catalogues: ALL, rng: seeded(4), from: 1 });
      expectWholeDay(await dayOf(db, 1_000), ALL);
      const lines = warn.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
      expect(lines).toEqual([{ level: "warn", event: "all_eras_without_era_daily", era: "modern", day: 1_000, code: "schedule_too_far" }]);
    });
  });

  test("FIVE_MAP_FROM off: no era's own day is written, and rule 4 has nothing to keep away from", async () => {
    await withDb(async (db) => {
      await ensureAllErasDay(10, { db, catalogues: ALL, rng: seeded(5), from: null });
      expectWholeDay(await dayOf(db, 10), ALL);
      expect(await db.select().from(dayRound)).toEqual([]);
    });
  });

  test("the last day the column holds is drawn, its history read up to it; a day past it is refused before any query", async () => {
    await withDb(async (db) => {
      // a day stored the day before: its maps are kept back, as any day before is
      const before = [5, 30, 55, 80, 100];
      await db.insert(allErasRound).values(before.map((p, k) => rowAt(MODERN, MAX_DAY - 1, k + 1, p)));
      await ensureAllErasDay(MAX_DAY, { db, catalogues: [MODERN], rng: seeded(7), from: null });
      const rows = await dayOf(db, MAX_DAY);
      expectWholeDay(rows, [MODERN], DAY_MAPS);
      const place = placeIn([MODERN]);
      for (const p of rows.map(place)) for (const q of before) expect(p, `${p} after ${q}`).not.toBe(q);
      // a database that throws on any use: the refusal comes first
      const untouchable = new Proxy({}, { get: () => { throw new Error("the database was asked"); } }) as Db;
      await expect(ensureAllErasDay(MAX_DAY + 1, { db: untouchable, catalogues: ALL, from: null })).rejects.toThrow(`from 1 to ${MAX_DAY}`);
    });
  });

  test("refuses a day that is not a whole number from 1, an era's catalogue given twice, and catalogues with no maps", async () => {
    await withDb(async (db) => {
      const deps = { db, catalogues: ALL, rng: seeded(6), from: null };
      await expect(ensureAllErasDay(0, deps)).rejects.toThrow("whole number from 1");
      await expect(ensureAllErasDay(1.5, deps)).rejects.toThrow("whole number from 1");
      await expect(ensureAllErasDay(MAX_DAY + 1, deps)).rejects.toThrow("whole number from 1");
      await expect(ensureAllErasDay(5, { ...deps, catalogues: [MODERN, MODERN] })).rejects.toThrow("once");
      await expect(ensureAllErasDay(5, { ...deps, catalogues: [{ ...MODERN, maps: [] }] })).rejects.toThrow("no maps");
      expect(await db.select().from(allErasRound)).toEqual([]);
    });
  });
});
