// The All eras daily's rule 4 under requests at once (ensureAllErasDay in src/server/all-eras-schedule.ts): an era's own
// day that another request stores after this one failed to make sure of it still counts, because the eras' own days
// are read under the lock, just before the draw (docs/all-eras-daily.md, section 2, "Stored, under a lock", step 3).
// The era's own schedule is mocked: the Modern era's try fails, as if this request lost its race for it, and while the
// next era's try is still running another request (a connection of its own) commits Modern's day. So the day is stored
// only after this request's try at it failed, and before its lock: a request that read the eras' days before trying
// them, rather than under the lock, would miss it. Its own file, as the mock holds for the whole file.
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
import postgres from "postgres";
import { requireDatabase, testTarget, withDb } from "./helpers";

vi.mock("../../src/server/five-map-schedule", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/server/five-map-schedule")>();
  // each test gives its own implementation
  return { ...actual, ensureDaySchedule: vi.fn() };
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
    await withDb(async (db, name) => {
      const own = [0, 20, 40, 60, 80];
      const place = placesOf(MODERN).placeOf;
      // the other request's connection, apart from this request's
      const other = postgres(testTarget().url, { database: name, max: 1, onnotice: () => {} });
      const order: string[] = [];
      // Modern's try fails; the next era's (Medieval's) is where the other request commits Modern's day, before the try
      // returns and this request takes its lock
      vi.mocked(ensureDaySchedule).mockImplementation(async (era, n) => {
        if (era === "modern") {
          order.push(`modern ${n} failed`);
          throw Object.assign(new Error("lost the race"), { code: "test_race" });
        }
        expect(order.at(-1), "Modern's try has failed first").toBe(`modern ${n} failed`);
        for (const [k, p] of own.entries()) {
          await other`insert into day_round (era, number, round_no, map_id, year, view_lon, view_lat)
            values ('modern', ${n}, ${k + 1}, ${idOf("0", p)}, ${1880 + p}, 0, 0)`;
        }
        order.push(`modern ${n} stored`);
        return false;
      });
      let modernRounds = 0;
      try {
        for (const n of range(20).map((i) => 10 + 100 * i)) {
          // no Modern day n stored before this request starts: it comes only during the next era's try
          expect(await db.select().from(dayRound).where(eq(dayRound.number, n))).toEqual([]);
          await ensureAllErasDay(n, { db, catalogues: [MODERN, MEDIEVAL], rng: seeded(n), from: 1 });
          expect(order.slice(-2)).toEqual([`modern ${n} failed`, `modern ${n} stored`]);
          const rows = await db.select().from(allErasRound).where(eq(allErasRound.number, n));
          expect(rows).toHaveLength(DAY_MAPS);
          for (const r of rows.filter((x) => x.era === "modern")) {
            modernRounds += 1;
            for (const q of own) expect(Math.abs(place(r.mapId, r.year) - q), `day ${n}: modern ${place(r.mapId, r.year)} by ${q}`).toBeGreaterThanOrEqual(dayGapOf("modern"));
          }
        }
      } finally {
        await other.end({ timeout: 5 });
      }
      // the mocked era schedule was asked for both eras on every day
      expect(vi.mocked(ensureDaySchedule)).toHaveBeenCalledTimes(40);
      expect(modernRounds).toBeGreaterThan(0);
    });
  });
});
