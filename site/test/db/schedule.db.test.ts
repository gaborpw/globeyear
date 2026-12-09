// The daily schedule in the database (ensureSchedule in src/server/schedule.ts), each test in a database of its own
// (test/db/helpers.ts) and with a small catalogue built here: four maps, one of which comes back for a second span.
// Needs Postgres: `docker compose up -d --wait` in site/.
//
// ensureSchedule appends whole cycles (every map once, shuffled) until the schedule reaches the day asked for, so with
// four maps a call for day 10 writes three cycles, days 1 to 12. The days past 10 are simply scheduled early.
import { asc } from "drizzle-orm";
import { beforeAll, describe, expect, test } from "vitest";
import { distinctIds, spanFor } from "../../src/server/catalogue";
import type { Catalogue } from "../../src/server/catalogue";
import type { Db } from "../../src/server/db/client";
import { daily } from "../../src/server/db/schema";
import { MAX_SCHEDULE_GAP, ensureSchedule, pickView } from "../../src/server/schedule";
import { seeded } from "../seeded";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);

const [A, B, C, D, E] = ["m0000000000a1", "m0000000000b2", "m0000000000c3", "m0000000000d4", "m0000000000e5"];
const clues: string[] = [];

/** Four distinct maps; A is the world of 1945 to 1949 and again of 1961 to 1962. */
const FOUR: Catalogue = {
  era: "modern",
  firstYear: 1945,
  lastYear: 1990,
  maps: [
    { id: A, startYear: 1945, endYear: 1949, clues },
    { id: B, startYear: 1950, endYear: 1950, clues },
    { id: C, startYear: 1951, endYear: 1960, clues },
    { id: A, startYear: 1961, endYear: 1962, clues },
    { id: D, startYear: 1963, endYear: 1989, clues },
  ],
};

type Row = typeof daily.$inferSelect;

async function rows(db: Db): Promise<Row[]> {
  return db.select().from(daily).orderBy(asc(daily.number));
}

const onGrid = (v: number) => v === Math.round(v * 100) / 100;

/**
 * Checks what every schedule must hold: days numbered 1 to n with no gap, made of whole cycles that each show every map
 * of `catalogue` once, never the same map two days running, each day's year inside a span of its map, and each view in
 * range and in hundredths of a degree.
 */
function expectSchedule(stored: Row[], catalogue: Catalogue, days: number): void {
  const ids = distinctIds(catalogue);
  expect(stored.map((r) => r.number)).toEqual(Array.from({ length: days }, (_, i) => i + 1));
  for (let start = 0; start < stored.length; start += ids.length) {
    const cycle = stored.slice(start, start + ids.length).map((r) => r.mapId);
    expect([...cycle].sort(), `the cycle from day ${start + 1}`).toEqual([...ids].sort());
  }
  for (let i = 1; i < stored.length; i++) {
    expect(stored[i].mapId, `days ${i} and ${i + 1}`).not.toBe(stored[i - 1].mapId);
  }
  for (const r of stored) {
    expect(spanFor(catalogue, r.mapId, r.year), `day ${r.number}: ${r.year} on ${r.mapId}`).toBeDefined();
    expect(r.viewLon).toBeGreaterThanOrEqual(-180);
    expect(r.viewLon).toBeLessThan(180);
    expect(r.viewLat).toBeGreaterThanOrEqual(-50);
    expect(r.viewLat).toBeLessThanOrEqual(60);
    expect(onGrid(r.viewLon) && onGrid(r.viewLat), `day ${r.number}: ${r.viewLon} ${r.viewLat}`).toBe(true);
  }
}

describe("ensureSchedule", () => {
  test("for day 10 on four maps, writes whole cycles: days 1 to 12, no map twice in a row, each year in its map's span", async () => {
    await withDb(async (db) => {
      await ensureSchedule(10, { db, catalogue: FOUR, rng: seeded(1) });
      expectSchedule(await rows(db), FOUR, 12);
    });
  });

  test("a day already scheduled changes nothing", async () => {
    await withDb(async (db) => {
      await ensureSchedule(10, { db, catalogue: FOUR, rng: seeded(2) });
      const before = await rows(db);
      for (const upTo of [10, 12, 1]) await ensureSchedule(upTo, { db, catalogue: FOUR, rng: seeded(99) });
      expect(await rows(db)).toEqual(before);
    });
  });

  test("a later day keeps every stored day and appends a cycle with no repeat across the join", async () => {
    await withDb(async (db) => {
      await ensureSchedule(10, { db, catalogue: FOUR, rng: seeded(3) });
      const before = await rows(db);
      await ensureSchedule(15, { db, catalogue: FOUR, rng: seeded(4) });
      const after = await rows(db);
      expect(after.slice(0, 12)).toEqual(before);
      expectSchedule(after, FOUR, 16);
      expect(after[12].mapId).not.toBe(after[11].mapId);
    });
  });

  test("never repeats a map across the join of separate calls, over many calls", async () => {
    await withDb(async (db) => {
      // Each call asks for one day more than is stored, so it appends one cycle, which starts after the stored last.
      // With four maps a schedule blind to the last stored map would repeat at about one join in four.
      const rng = seeded(5);
      for (let stored = 0; stored < 240; stored += 4) await ensureSchedule(stored + 1, { db, catalogue: FOUR, rng });
      expectSchedule(await rows(db), FOUR, 240);
    });
  });

  test("after a data update, the next cycle uses the new catalogue and still does not repeat the last stored map", async () => {
    await withDb(async (db) => {
      await ensureSchedule(4, { db, catalogue: FOUR, rng: seeded(6) });
      const last = (await rows(db))[3].mapId;
      // The update adds E (the world of 1990) and keeps the others, the last stored map among them.
      const five: Catalogue = { ...FOUR, maps: [...FOUR.maps, { id: E, startYear: 1990, endYear: 1990, clues }] };
      for (let i = 0; i < 20; i++) {
        await ensureSchedule(4 + 5 * (i + 1), { db, catalogue: five, rng: seeded(100 + i) });
      }
      const stored = await rows(db);
      expect(stored).toHaveLength(104);
      expect(stored[4].mapId).not.toBe(last);
      expectSchedule(stored.slice(0, 4), FOUR, 4);
      for (let start = 4; start < 104; start += 5) {
        expect(stored.slice(start, start + 5).map((r) => r.mapId).sort()).toEqual([A, B, C, D, E]);
      }
      for (let i = 1; i < stored.length; i++) expect(stored[i].mapId).not.toBe(stored[i - 1].mapId);
    });
  });

  // The release that moves the modern era back to 1880 (docs/1880-1944-plan.md, section 7, decision C1): one daily goes
  // on, the stored days never change, and the maps of 1880 to 1944 join from the next cycle, not inside a stored one.
  test("a release from 1880 keeps every stored day; its earlier maps join from the next cycle", async () => {
    await withDb(async (db) => {
      await ensureSchedule(10, { db, catalogue: FOUR, rng: seeded(7) });
      const before = await rows(db);
      expect(before).toHaveLength(12);
      const [P, Q] = ["m1880000000f6", "m1914000000f7"];
      const from1880: Catalogue = {
        ...FOUR,
        firstYear: 1880,
        maps: [{ id: P, startYear: 1880, endYear: 1913, clues }, { id: Q, startYear: 1914, endYear: 1944, clues }, ...FOUR.maps],
      };
      // asking for a stored day again changes nothing, under the new catalogue too
      await ensureSchedule(12, { db, catalogue: from1880, rng: seeded(8) });
      expect(await rows(db)).toEqual(before);
      await ensureSchedule(36, { db, catalogue: from1880, rng: seeded(9) });
      const after = await rows(db);
      expect(after.slice(0, 12)).toEqual(before);
      expect(before.some((r) => r.mapId === P || r.mapId === Q || r.year < 1945)).toBe(false);
      // whole cycles of the six maps from day 13, the first not repeating day 12
      expect(after.map((r) => r.number)).toEqual(Array.from({ length: 36 }, (_, i) => i + 1));
      for (let start = 12; start < 36; start += 6) {
        expect(after.slice(start, start + 6).map((r) => r.mapId).sort(), `the cycle from day ${start + 1}`).toEqual([A, B, C, D, P, Q].sort());
      }
      expect(after[12].mapId).not.toBe(after[11].mapId);
      for (const r of after.slice(12)) expect(spanFor(from1880, r.mapId, r.year), `day ${r.number}`).toBeDefined();
      expect(after.slice(12).some((r) => r.year < 1945)).toBe(true);
    });
  });

  test("after a release renamed the last stored day's map, the next cycle does not start with its new id", async () => {
    await withDb(async (db) => {
      // Day 1 showed B, which the release renamed E (its holders changed) and aliased.
      await db.insert(daily).values({ number: 1, mapId: B, year: 1950, viewLon: 0, viewLat: 0 });
      const renamed: Catalogue = {
        ...FOUR,
        maps: [{ id: A, startYear: 1945, endYear: 1949, clues }, { id: E, startYear: 1950, endYear: 1950, clues }, { id: C, startYear: 1951, endYear: 1990, clues }],
        aliases: [{ id: B, startYear: 1950, endYear: 1950, to: E }],
      };
      // With every random number 0 the shuffle of [A, E, C] puts E first, so only knowing that B is E now moves it.
      await ensureSchedule(2, { db, catalogue: renamed, rng: () => 0 });
      const stored = await rows(db);
      expect(stored.map((r) => r.mapId).slice(0, 2)).toEqual([B, C]);
    });
  });

  test("two calls at once leave exactly one schedule", async () => {
    await withDb(async (db) => {
      await Promise.all([
        ensureSchedule(10, { db, catalogue: FOUR, rng: seeded(7) }),
        ensureSchedule(10, { db, catalogue: FOUR, rng: seeded(8) }),
      ]);
      expectSchedule(await rows(db), FOUR, 12);

      // Two more at once, for different days: the schedule reaches the later one, in whole cycles, with no gap.
      const before = await rows(db);
      await Promise.all([
        ensureSchedule(18, { db, catalogue: FOUR, rng: seeded(9) }),
        ensureSchedule(30, { db, catalogue: FOUR, rng: seeded(10) }),
      ]);
      const after = await rows(db);
      expect(after.slice(0, 12)).toEqual(before);
      expectSchedule(after, FOUR, 32);
    });
  });

  test("many calls at once for different days leave one schedule up to the latest", async () => {
    await withDb(async (db) => {
      for (let round = 0; round < 5; round++) {
        const stored = (await rows(db)).length;
        const days = [1, 3, 5, 9, 2, 7, 4, 8].map((d) => stored + d);
        await Promise.all(days.map((upTo, i) => ensureSchedule(upTo, { db, catalogue: FOUR, rng: seeded(round * 10 + i) })));
        // From a whole-cycle boundary, the latest day (stored + 9) needs three more cycles of four.
        expectSchedule(await rows(db), FOUR, stored + 12);
      }
    });
  });

  test(`refuses to add more than ${MAX_SCHEDULE_GAP} days past the last stored day in one call, writing nothing`, async () => {
    await withDb(async (db) => {
      const tooFar = ensureSchedule(MAX_SCHEDULE_GAP + 1, { db, catalogue: FOUR, rng: seeded(11) });
      await expect(tooFar).rejects.toMatchObject({ code: "schedule_too_far" });
      expect(await rows(db)).toHaveLength(0);
      // Exactly the gap is allowed, in whole cycles, and the gap counts from the last stored day.
      await ensureSchedule(MAX_SCHEDULE_GAP, { db, catalogue: FOUR, rng: seeded(12) });
      expect(await rows(db)).toHaveLength(368);
      await expect(ensureSchedule(368 + MAX_SCHEDULE_GAP + 1, { db, catalogue: FOUR, rng: seeded(13) })).rejects.toMatchObject({
        code: "schedule_too_far",
      });
      await ensureSchedule(368 + MAX_SCHEDULE_GAP, { db, catalogue: FOUR, rng: seeded(14) });
      expectSchedule(await rows(db), FOUR, 736);
    });
  });

  test("a stored view reads back exactly as it was picked", async () => {
    await withDb(async (db) => {
      const views = Array.from({ length: 1000 }, (_, i) => pickView(seeded(i + 1)));
      await db.insert(daily).values(views.map((v, i) => ({ number: i + 1, mapId: A, year: 1945, viewLon: v.lon, viewLat: v.lat })));
      const back = await rows(db);
      expect(back.map((r) => ({ lon: r.viewLon, lat: r.viewLat }))).toEqual(views);
    });
  });
});
