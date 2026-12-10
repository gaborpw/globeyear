// Random set picking (src/server/set-pick.ts; docs/five-map-daily.md, section 5, "Random sets"): five different maps,
// at least the era's gap apart in its list (DAY_GAP, 5 places, by default and in an older era; MODERN_DAY_GAP, 8, in
// the modern era since 10 December 2026), stepping down as the catalogue needs, and never stopping for one.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { OLDER_ERAS } from "../src/game/eras";
import { DAY_GAP, dayGapOf, MODERN_DAY_GAP } from "../src/server/day-schedule";
import { SET_MAPS, pickSet } from "../src/server/set-pick";
import { seeded } from "./seeded";

/** Data release v0.4.0's modern era: 105 maps, each its own id (test/fixtures). */
const V040_MAPS = new Set(
  (JSON.parse(readFileSync(new URL("./fixtures/v0.4.0-modern-spans.json", import.meta.url), "utf8")) as { modern: Array<{ id: string }> }).modern.map((s) => s.id),
).size;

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
      const set = pickSet(30, rng, { ids });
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
    const set = pickSet(ids.length, seeded(1), { ids });
    expect(set).toHaveLength(SET_MAPS);
  });

  test("seeded runs repeat; a bad generator or bad arguments throw", () => {
    expect(pickSet(151, seeded(42))).toEqual(pickSet(151, seeded(42)));
    expect(() => pickSet(10, () => 1)).toThrow(/random number generator/);
    expect(() => pickSet(-1, seeded(1))).toThrow();
    expect(() => pickSet(3, seeded(1), { ids: ["a"] })).toThrow(/ids/);
    for (const gap of [-1, 2.5, Number.NaN]) expect(() => pickSet(10, seeded(1), { gap }), String(gap)).toThrow(/gap/);
  });
});

describe("pickSet at the modern era's gap (Peter, 10 December 2026: \"Do 8 apart\")", () => {
  test("a modern set's five maps are at least 8 places apart on data release v0.4.0's 105 maps", () => {
    expect(V040_MAPS).toBe(105);
    expect(dayGapOf("modern")).toBe(MODERN_DAY_GAP);
    const rng = seeded(105);
    let closestSeen = Infinity;
    for (let i = 0; i < 2_000; i++) {
      const set = pickSet(V040_MAPS, rng, { gap: dayGapOf("modern") });
      expect(set).toHaveLength(SET_MAPS);
      expect(new Set(set).size).toBe(SET_MAPS);
      closestSeen = Math.min(closestSeen, closest(set));
    }
    // 8 always, and 8 itself drawn: the gap is a floor, not a fixed stride
    expect(closestSeen).toBe(MODERN_DAY_GAP);
  });

  test("an older era's sets keep 5, as before: its gap draws the very sets the default does", () => {
    for (const era of OLDER_ERAS) {
      expect(dayGapOf(era)).toBe(DAY_GAP);
      for (const n of [116, 151]) expect(pickSet(n, seeded(n), { gap: dayGapOf(era) }), era).toEqual(pickSet(n, seeded(n)));
    }
  });

  test("keeps the widest gap a small modern era allows: 33 places can still be 8 apart, 29 only 7", () => {
    for (let i = 0; i < 20; i++) expect(closest(pickSet(33, seeded(i), { gap: MODERN_DAY_GAP }))).toBe(8);
    for (let i = 0; i < 20; i++) expect(closest(pickSet(29, seeded(i), { gap: MODERN_DAY_GAP }))).toBe(7);
  });

  test("never throws for 0 to 40 maps at 8 places: none for 0, five different from five maps on", () => {
    for (let n = 0; n <= 40; n++) {
      for (let seed = 0; seed < 20; seed++) {
        const set = pickSet(n, seeded(seed), { gap: MODERN_DAY_GAP });
        expect(set).toHaveLength(n === 0 ? 0 : SET_MAPS);
        for (const p of set) expect(p >= 0 && p < n).toBe(true);
        expect(new Set(set).size).toBe(Math.min(n, SET_MAPS));
      }
    }
  });
});
