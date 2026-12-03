// An older era's daily schedule in the database (ensureEraSchedule in src/server/schedule.ts), on the fixture's ancient
// era (12 maps, 60 BC to AD 59, one span across year 0) and medieval one (3 maps). Each test has a database of its own.
// Needs Postgres: `docker compose up -d --wait` in site/.
import { fileURLToPath } from "node:url";
import { asc, eq } from "drizzle-orm";
import { beforeAll, describe, expect, test } from "vitest";
import type { OlderEra } from "../../src/game/eras";
import { loadEra, spanFor } from "../../src/server/catalogue";
import type { Catalogue } from "../../src/server/catalogue";
import type { Db } from "../../src/server/db/client";
import { daily, eraDaily } from "../../src/server/db/schema";
import { MAX_SCHEDULE_GAP, ensureEraSchedule } from "../../src/server/schedule";
import { seeded } from "../seeded";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);

const FIXTURE = fileURLToPath(new URL("../fixtures/data", import.meta.url));
const ancient = loadEra("classical-ancient", FIXTURE)!;
const medieval = loadEra("medieval", FIXTURE)!;

async function rows(db: Db, era: OlderEra) {
  return db.select().from(eraDaily).where(eq(eraDaily.era, era)).orderBy(asc(eraDaily.number));
}

/** The place of a stored day's span in the era's list of spans in time order. */
const placeOf = (c: Catalogue, r: { mapId: string; year: number }) => {
  const spans = [...c.maps].sort((a, b) => a.startYear - b.startYear);
  return spans.indexOf(spanFor(c, r.mapId, r.year)!);
};

/**
 * Days numbered from `first` with no gap, whole cycles of every span, two days running `gap` places apart (5 for the
 * ancient fixture's 12 maps, Peter's gap; the medieval one's 3 maps keep 1), years in their spans.
 */
function expectEraSchedule(stored: Awaited<ReturnType<typeof rows>>, c: Catalogue, first: number, days: number, gap: number): void {
  const n = c.maps.length;
  expect(stored.map((r) => r.number)).toEqual(Array.from({ length: days }, (_, i) => first + i));
  for (const r of stored) {
    expect(spanFor(c, r.mapId, r.year), `day ${r.number}: ${r.year} on ${r.mapId}`).toBeDefined();
    expect(r.year).not.toBe(0);
  }
  const places = stored.map((r) => placeOf(c, r));
  for (let start = 0; start < places.length; start += n) {
    expect([...places.slice(start, start + n)].sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i));
  }
  for (let i = 1; i < places.length; i++) {
    expect(Math.abs(places[i] - places[i - 1]), `days ${stored[i - 1].number} and ${stored[i].number}`).toBeGreaterThanOrEqual(gap);
  }
}

describe("ensureEraSchedule", () => {
  test("the first call starts two days before the day asked for and writes a whole cycle, 5 maps apart day to day", async () => {
    await withDb(async (db) => {
      await ensureEraSchedule("classical-ancient", 10, { db, catalogue: ancient, rng: seeded(1) });
      expectEraSchedule(await rows(db, "classical-ancient"), ancient, 8, 12, 5);
      // nothing in the modern schedule, nor in another era's
      expect(await db.select().from(daily)).toEqual([]);
      expect(await rows(db, "medieval")).toEqual([]);
    });
  });

  test("near the epoch it starts on day 1", async () => {
    await withDb(async (db) => {
      await ensureEraSchedule("medieval", 2, { db, catalogue: medieval, rng: seeded(2) });
      expectEraSchedule(await rows(db, "medieval"), medieval, 1, 3, 1);
    });
  });

  test("later calls append whole cycles, and the gap holds across every join", async () => {
    await withDb(async (db) => {
      for (const [upTo, seed] of [[10, 1], [20, 2], [21, 3], [60, 4]]) {
        await ensureEraSchedule("classical-ancient", upTo, { db, catalogue: ancient, rng: seeded(seed) });
      }
      expectEraSchedule(await rows(db, "classical-ancient"), ancient, 8, 60, 5);
    });
  });

  test("a day already scheduled changes nothing", async () => {
    await withDb(async (db) => {
      await ensureEraSchedule("classical-ancient", 10, { db, catalogue: ancient, rng: seeded(5) });
      const before = await rows(db, "classical-ancient");
      await ensureEraSchedule("classical-ancient", 19, { db, catalogue: ancient, rng: seeded(6) });
      await ensureEraSchedule("classical-ancient", 8, { db, catalogue: ancient, rng: seeded(6) });
      expect(await rows(db, "classical-ancient")).toEqual(before);
    });
  });

  test("many calls at once append one after another", async () => {
    await withDb(async (db) => {
      const asked = [10, 11, 25, 30, 12];
      await Promise.all(asked.map((upTo, i) => ensureEraSchedule("classical-ancient", upTo, { db, catalogue: ancient, rng: seeded(i + 1) })));
      const stored = await rows(db, "classical-ancient");
      // every day asked for has its row, whichever request took the lock first
      for (const day of asked) expect(stored.map((r) => r.number), `day ${day}`).toContain(day);
      // the run of days has no hole and keeps the gap; only the days appended forward are whole cycles
      expect(stored.map((r) => r.number)).toEqual(Array.from({ length: stored.length }, (_, i) => stored[0].number + i));
      const places = stored.map((r) => placeOf(ancient, r));
      for (let i = 1; i < places.length; i++) expect(Math.abs(places[i] - places[i - 1])).toBeGreaterThanOrEqual(5);
    });
  });

  test("a day before the first stored one is filled in backwards, leaving the stored days as they were", async () => {
    await withDb(async (db) => {
      // a request for day 103 started the schedule (at 101) before one for day 100, admitted the day before, got the lock
      await ensureEraSchedule("classical-ancient", 103, { db, catalogue: ancient, rng: seeded(1) });
      const before = await rows(db, "classical-ancient");
      expect(before[0].number).toBe(101);
      await ensureEraSchedule("classical-ancient", 100, { db, catalogue: ancient, rng: seeded(2) });
      const after = await rows(db, "classical-ancient");
      expect(after[0].number).toBe(100);
      expect(after.slice(1)).toEqual(before);
      expect(Math.abs(placeOf(ancient, after[0]) - placeOf(ancient, after[1]))).toBeGreaterThanOrEqual(5);
      // and far back, across more than a cycle
      await ensureEraSchedule("classical-ancient", 70, { db, catalogue: ancient, rng: seeded(3) });
      const far = await rows(db, "classical-ancient");
      expect(far.map((r) => r.number)).toEqual(Array.from({ length: far.length }, (_, i) => 70 + i));
      expect(far.slice(31)).toEqual(before);
      const places = far.map((r) => placeOf(ancient, r));
      for (let i = 1; i < places.length; i++) expect(Math.abs(places[i] - places[i - 1]), `day ${far[i].number}`).toBeGreaterThanOrEqual(5);
    });
  });

  test("an era whose world comes back (A, B, A) keeps extending its schedule", async () => {
    const [A, B] = ["mb00000000001", "mb00000000002"];
    const comesBack: Catalogue = {
      era: "medieval",
      firstYear: 500,
      lastYear: 529,
      maps: [
        { id: A, startYear: 500, endYear: 509, clues: [] },
        { id: B, startYear: 510, endYear: 519, clues: [] },
        { id: A, startYear: 520, endYear: 529, clues: [] },
      ],
    };
    await withDb(async (db) => {
      for (const [upTo, seed] of [[5, 1], [20, 2], [40, 3], [41, 4]]) {
        await ensureEraSchedule("medieval", upTo, { db, catalogue: comesBack, rng: seeded(seed), dataDir: FIXTURE });
      }
      const stored = await rows(db, "medieval");
      expect(stored.map((r) => r.number)).toEqual(Array.from({ length: stored.length }, (_, i) => 3 + i));
      expect(stored.at(-1)!.number).toBeGreaterThanOrEqual(41);
      // each cycle is A, B, A: the map never shows two days running inside a cycle
      for (let i = 0; i + 3 <= stored.length; i += 3) expect(stored.slice(i, i + 3).map((r) => r.mapId)).toEqual([A, B, A]);
    });
  });

  test("refuses a day too far past the last stored one, writing nothing", async () => {
    await withDb(async (db) => {
      await ensureEraSchedule("medieval", 5, { db, catalogue: medieval, rng: seeded(1) });
      const before = await rows(db, "medieval");
      const error = await ensureEraSchedule("medieval", before.at(-1)!.number + MAX_SCHEDULE_GAP + 1, { db, catalogue: medieval }).catch((e: unknown) => e);
      expect(error).toMatchObject({ code: "schedule_too_far" });
      expect(await rows(db, "medieval")).toEqual(before);
    });
  });

  test("refuses another era's catalogue", async () => {
    await withDb(async (db) => {
      await expect(ensureEraSchedule("medieval", 5, { db, catalogue: ancient })).rejects.toThrow("the catalogue is not this era's");
    });
  });
});
