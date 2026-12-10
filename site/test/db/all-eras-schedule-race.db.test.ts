// The All eras daily's rule 4 under requests at once (ensureAllErasDay in src/server/all-eras-schedule.ts): an era's own
// day that another request stores after this one failed to make sure of it still counts, because the eras' own days
// are read under the lock, just before the draw (docs/all-eras-daily.md, section 2, "Stored, under a lock", step 3).
// The era's own schedule is mocked to fail every time here, as if this request lost its race for it; the era's day is
// stored by the test, as the other request would. Its own file, as the mock holds for the whole file.
// Needs Postgres: `docker compose up -d --wait` in site/.
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, test, vi } from "vitest";
import type { OlderEra } from "../../src/game/eras";
import { ensureAllErasDay } from "../../src/server/all-eras-schedule";
import type { Catalogue } from "../../src/server/catalogue";
import { allErasRound, dayRound } from "../../src/server/db/schema";
import { DAY_MAPS, dayGapOf } from "../../src/server/day-schedule";
import { ensureDaySchedule, placesOf } from "../../src/server/five-map-schedule";
import { seeded } from "../seeded";
import { requireDatabase, withDb } from "./helpers";

vi.mock("../../src/server/five-map-schedule", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/server/five-map-schedule")>();
  // as if another request held the era's lock and this one gave up: a failure, the era's day not written by it
  return { ...actual, ensureDaySchedule: vi.fn(async () => Promise.reject(Object.assign(new Error("lost the race"), { code: "test_race" }))) };
});

beforeAll(requireDatabase);

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const idOf = (prefix: string, i: number) => `m${prefix}${(i + 1).toString(16).padStart(11, "0")}`;
const MODERN: Catalogue = {
  era: "modern",
  firstYear: 1880,
  lastYear: 1984,
  maps: range(104).map((i) => ({ id: idOf("0", i), startYear: 1880 + i, endYear: 1880 + i, clues: [] })),
};
const olderOf = (era: OlderEra, n: number, first: number, prefix: string): Catalogue => ({
  era,
  firstYear: first,
  lastYear: first + 3 * n - 1,
  maps: range(n).map((i) => ({ id: idOf(prefix, i), startYear: first + 3 * i, endYear: first + 3 * i + 2, clues: [] })),
});
const MEDIEVAL = olderOf("medieval", 151, 500, "b");

describe("ensureAllErasDay, its era's own day stored by another request", () => {
  test("is read under the lock and kept away from, though this request's own try at it failed", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await withDb(async (db) => {
      const own = [0, 20, 40, 60, 80];
      const place = placesOf(MODERN).placeOf;
      let modernRounds = 0;
      for (const n of range(20).map((i) => 10 + 100 * i)) {
        // the other request's modern day n, stored after this request's own try (ensureDaySchedule) failed
        await db.insert(dayRound).values(own.map((p, k) => ({ era: "modern" as const, number: n, roundNo: k + 1, mapId: idOf("0", p), year: 1880 + p, viewLon: 0, viewLat: 0 })));
        await ensureAllErasDay(n, { db, catalogues: [MEDIEVAL, MODERN], rng: seeded(n), from: 1 });
        const rows = await db.select().from(allErasRound).where(eq(allErasRound.number, n));
        expect(rows).toHaveLength(DAY_MAPS);
        for (const r of rows.filter((x) => x.era === "modern")) {
          modernRounds += 1;
          for (const q of own) expect(Math.abs(place(r.mapId, r.year) - q), `day ${n}: modern ${place(r.mapId, r.year)} by ${q}`).toBeGreaterThanOrEqual(dayGapOf("modern"));
        }
      }
      // the mocked era schedule was asked, and failed, for both eras on every day
      expect(vi.mocked(ensureDaySchedule)).toHaveBeenCalledTimes(40);
      expect(modernRounds).toBeGreaterThan(0);
    });
  });
});
