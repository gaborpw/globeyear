// Random set picking (src/server/set-pick.ts; docs/five-map-daily.md, section 5, "Random sets"): five different maps,
// at least DAY_GAP places apart in the era's list, stepping down as the catalogue needs, and never stopping for one.
import { describe, expect, test } from "vitest";
import { DAY_GAP } from "../src/server/day-schedule";
import { SET_MAPS, pickSet } from "../src/server/set-pick";
import { seeded } from "./seeded";

/** The smallest distance between two places of a set. */
const closest = (set: number[]) => Math.min(...set.flatMap((p, i) => set.slice(i + 1).map((q) => Math.abs(p - q))));

describe("pickSet", () => {
  test("five different maps, each at least DAY_GAP places from the others, in every real era's size", () => {
    expect(SET_MAPS).toBe(5);
    for (const n of [46, 80, 116, 151]) {
      const rng = seeded(n);
      for (let i = 0; i < 500; i++) {
        const set = pickSet(n, rng);
        expect(set).toHaveLength(SET_MAPS);
        expect(new Set(set).size).toBe(SET_MAPS);
        for (const p of set) expect(Number.isInteger(p) && p >= 0 && p < n).toBe(true);
        expect(closest(set)).toBeGreaterThanOrEqual(DAY_GAP);
      }
    }
  });

  test("every place can be drawn, in any position: the sets are not stuck on a few places", () => {
    const n = 46;
    const rng = seeded(7);
    const seen = new Set<number>();
    const firsts = new Set<number>();
    for (let i = 0; i < 2_000; i++) {
      const set = pickSet(n, rng);
      set.forEach((p) => seen.add(p));
      firsts.add(set[0]);
    }
    expect(seen.size).toBe(n);
    expect(firsts.size).toBe(n);
  });

  test("a world that comes back (two places, one id) is one map: never twice in a set", () => {
    // 30 places, place k + 15 the same world as place k: 15 maps
    const ids = Array.from({ length: 30 }, (_, p) => `m${p % 15}`);
    const rng = seeded(3);
    for (let i = 0; i < 500; i++) {
      const set = pickSet(30, rng, ids);
      expect(new Set(set.map((p) => ids[p])).size).toBe(SET_MAPS);
    }
  });

  test("keeps the widest gap a small era allows: 21 places can still be 5 apart, 17 only 4", () => {
    for (let i = 0; i < 20; i++) expect(closest(pickSet(21, seeded(i)))).toBe(5);
    for (let i = 0; i < 20; i++) expect(closest(pickSet(17, seeded(i)))).toBe(4);
  });

  test("never throws for 0 to 12 maps: none for 0, five different from five maps on, each map once before any twice below", () => {
    for (let n = 0; n <= 12; n++) {
      for (let seed = 0; seed < 50; seed++) {
        const set = pickSet(n, seeded(seed));
        if (n === 0) {
          expect(set).toEqual([]);
          continue;
        }
        expect(set).toHaveLength(SET_MAPS);
        for (const p of set) expect(p >= 0 && p < n).toBe(true);
        const counts = new Map<number, number>();
        for (const p of set) counts.set(p, (counts.get(p) ?? 0) + 1);
        // five different maps when there are five; with fewer, every one shown and none more than once more than another
        expect(counts.size).toBe(Math.min(n, SET_MAPS));
        expect(Math.max(...counts.values()) - Math.min(...counts.values())).toBeLessThanOrEqual(1);
      }
    }
  });

  test("ids that repeat too often for five different maps repeat a map rather than stop", () => {
    const ids = ["a", "b", "a", "b", "a", "b", "a"];
    const set = pickSet(ids.length, seeded(1), ids);
    expect(set).toHaveLength(SET_MAPS);
  });

  test("seeded runs repeat; a bad generator or bad arguments throw", () => {
    expect(pickSet(151, seeded(42))).toEqual(pickSet(151, seeded(42)));
    expect(() => pickSet(10, () => 1)).toThrow(/random number generator/);
    expect(() => pickSet(-1, seeded(1))).toThrow();
    expect(() => pickSet(3, seeded(1), ["a"])).toThrow(/ids/);
  });
});
