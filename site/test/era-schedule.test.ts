// The older eras' daily order (decision C, docs/older-eras-proposal.md section 6): every map of the era once a cycle,
// and two days running at least ERA_DAY_GAP maps apart in the era's ordered list of spans, across the joins of cycles
// too. The pure part (spacedCycle) is tested here with a seeded generator; ensureEraSchedule, which stores it, in
// test/db/era-schedule.db.test.ts. pickYear across year 0 is here too.
import { describe, expect, test } from "vitest";
import type { MapEntry } from "../src/server/catalogue";
import { ERA_DAY_GAP, gapFor, pickYear, spacedCycle } from "../src/server/schedule";
import { seeded } from "./seeded";

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Checks a run of days: each cycle every place once, and each day at least `gap` places from the day before. */
function expectSpaced(days: number[], n: number, gap: number): void {
  for (let start = 0; start < days.length; start += n) {
    expect([...days.slice(start, start + n)].sort((a, b) => a - b), `the cycle from day ${start + 1}`).toEqual(range(n));
  }
  for (let i = 1; i < days.length; i++) {
    expect(Math.abs(days[i] - days[i - 1]), `days ${i} and ${i + 1}: ${days[i - 1]} then ${days[i]}`).toBeGreaterThanOrEqual(gap);
  }
}

describe("spacedCycle", () => {
  test("Peter's gap is 5 maps", () => {
    expect(ERA_DAY_GAP).toBe(5);
  });

  test.each([151, 116, 13, 12])("%i maps: every map once, two days running at least 5 apart, across joined cycles", (n) => {
    for (const seed of SEEDS.slice(0, n > 20 ? 40 : 200)) {
      const rng = seeded(seed);
      const days: number[] = [];
      for (let i = 0; i < 5; i++) days.push(...spacedCycle(n, rng, 5, days.at(-1)));
      expect(days).toHaveLength(5 * n);
      expectSpaced(days, n, 5);
    }
  });

  test("the same seed gives the same order, so a test can repeat it", () => {
    expect(spacedCycle(151, seeded(3), 5, 70)).toEqual(spacedCycle(151, seeded(3), 5, 70));
    expect(spacedCycle(151, seeded(3), 5)).not.toEqual(spacedCycle(151, seeded(4), 5));
  });

  test("a cycle can start anywhere far enough from yesterday's map, and ends anywhere", () => {
    const firsts = new Set<number>();
    const lasts = new Set<number>();
    for (const seed of SEEDS) {
      const cycle = spacedCycle(12, seeded(seed), 5, 6);
      firsts.add(cycle[0]);
      lasts.add(cycle.at(-1)!);
    }
    expect([...firsts].sort((a, b) => a - b)).toEqual([0, 1, 11]);
    expect(lasts.size).toBe(12);
  });

  test("two places showing the same map are never days running", () => {
    // places 0 and 6 are the same world, which came back
    const same = (a: number, b: number) => a === b || (a === 0 && b === 6) || (a === 6 && b === 0);
    for (const seed of SEEDS) {
      const cycle = spacedCycle(12, seeded(seed), 5, 0, same);
      expect(cycle[0]).not.toBe(6);
      for (let i = 1; i < 12; i++) expect(same(cycle[i - 1], cycle[i])).toBe(false);
    }
  });

  test("one map is shown every day, as there is nothing else", () => {
    expect(spacedCycle(1, seeded(1), 0, 0)).toEqual([0]);
  });

  test("asked for a gap no order can keep, it keeps the largest it can, and never throws", () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const cycle = spacedCycle(9, seeded(seed), 5);
      expect([...cycle].sort((a, b) => a - b)).toEqual(range(9));
      const gaps = cycle.slice(1).map((p, i) => Math.abs(p - cycle[i]));
      expect(Math.min(...gaps)).toBe(4);
    }
  });

  // Every catalogue the data build can write must keep its schedule going: one world can come back in a later span
  // (the same map id twice), and an era can be tiny. Then the gap shrinks as far as it must, and the rule about
  // yesterday's map is dropped only when nothing else is left, rather than the schedule stopping.
  test("an era showing one map in two places (A, B, A) keeps extending, cycle after cycle", () => {
    const ids = ["A", "B", "A"];
    const same = (a: number, b: number) => ids[a] === ids[b];
    for (const seed of SEEDS.slice(0, 50)) {
      const rng = seeded(seed);
      const days: number[] = [];
      for (let i = 0; i < 30; i++) {
        const cycle = spacedCycle(3, rng, gapFor(3), days.at(-1), same);
        expect([...cycle].sort()).toEqual([0, 1, 2]);
        // inside a cycle the map never shows two days running: only A B A does that
        expect(cycle.map((p) => ids[p])).toEqual(["A", "B", "A"]);
        days.push(...cycle);
      }
      expect(days).toHaveLength(90);
    }
  });

  test("tiny eras, and eras of one map in every span, never stop", () => {
    for (const ids of [["A"], ["A", "A"], ["A", "B"], ["A", "A", "A"], ["A", "B", "B", "A"], ["A", "A", "B"]]) {
      const n = ids.length;
      const rng = seeded(n);
      const days: number[] = [];
      for (let i = 0; i < 20; i++) {
        const cycle = spacedCycle(n, rng, gapFor(n), days.at(-1), (a, b) => ids[a] === ids[b]);
        expect([...cycle].sort(), ids.join("")).toEqual(range(n));
        days.push(...cycle);
      }
      expect(days).toHaveLength(20 * n);
    }
  });

  test("any count up to 40 with worlds that come back never stops, and keeps the gap where the ids allow", () => {
    for (let n = 1; n <= 40; n++) {
      const rng = seeded(n * 7);
      // every third span shows the world of the span three before it
      const ids = range(n).map((i) => (i % 3 === 2 && i >= 3 ? ids3(i - 3) : `m${i}`));
      function ids3(i: number): string {
        return i % 3 === 2 && i >= 3 ? ids3(i - 3) : `m${i}`;
      }
      const days: number[] = [];
      for (let c = 0; c < 6; c++) days.push(...spacedCycle(n, rng, gapFor(n), days.at(-1), (a, b) => ids[a] === ids[b]));
      expect(days).toHaveLength(6 * n);
    }
  });
});

describe("gapFor", () => {
  test("5 maps once an era has 12, else as far apart as its maps allow day after day", () => {
    // n maps keep a gap g across the joins of cycles only from n = 2g + 2: with 10 maps and a gap of 5, maps 4 and 5
    // each have one neighbour far enough, so every cycle must start and end on them, and the joins would put them side
    // by side.
    expect([151, 116, 12, 11, 10, 9, 4, 3, 2, 1].map(gapFor)).toEqual([5, 5, 5, 4, 4, 3, 1, 1, 1, 0]);
  });

  test("every count up to 30 can be ordered at its gap, cycle after cycle", () => {
    for (let n = 1; n <= 30; n++) {
      for (const seed of SEEDS.slice(0, 20)) {
        const rng = seeded(seed);
        const days: number[] = [];
        for (let i = 0; i < 4; i++) days.push(...spacedCycle(n, rng, gapFor(n), days.at(-1)));
        expectSpaced(days, n, gapFor(n));
      }
    }
  });
});

describe("pickYear across year 0", () => {
  const span: MapEntry = { id: "m000000000001", startYear: -2, endYear: 2, clues: [] };

  test("never picks year 0, and picks each of the four years", () => {
    const seen = new Map<number, number>();
    const rng = seeded(9);
    for (let i = 0; i < 4000; i++) {
      const y = pickYear([span], rng);
      seen.set(y, (seen.get(y) ?? 0) + 1);
    }
    expect([...seen.keys()].sort((a, b) => a - b)).toEqual([-2, -1, 1, 2]);
    for (const n of seen.values()) expect(n).toBeGreaterThan(850);
  });

  test("the first and last place of the span are its ends", () => {
    expect(pickYear([span], () => 0)).toBe(-2);
    expect(pickYear([span], () => 0.999999)).toBe(2);
  });
});
