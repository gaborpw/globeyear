// The five-map daily's schedule generator (src/server/day-schedule.ts; docs/five-map-daily.md, section 2). It is pure,
// so these tests run it over thousands of days with seeded generators (test/seeded.ts) and check the plan's rules on
// what comes out: every map once a cycle, no map twice in a day (across the joins of cycles too), no map again within R
// days, the gap inside a day and against the day before (5 places by default, the older eras' gap; 8 for the modern era
// since 10 December 2026, checked on data release v0.4.0's 105 modern maps), and that it never stops, whatever the
// catalogue. Storing the days is ensureDaySchedule's (test/db/five-map-schedule.db.test.ts).
// The heavier tests get 30 seconds, for slower machines: here they take one or two (the modern era's at 8 places, about
// five: a cycle of 105 maps takes about a tenth of a second there, stepping the gap against the day before down).
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { OLDER_ERAS } from "../src/game/eras";
import { cutIntoDays, DAY_GAP, DAY_MAPS, dayCycle, dayGapOf, MODERN_DAY_GAP, repeatWindow } from "../src/server/day-schedule";
import type { DayCycleOptions } from "../src/server/day-schedule";
import { ERA_DAY_GAP, pickYear } from "../src/server/schedule";
import { seeded } from "./seeded";

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

type Run = {
  /** Every day made, complete ones only, in order; the history passed in is not among them. */
  days: number[][];
  /** Every place in the order shown, so that each run of n from the start is one cycle. */
  stream: number[];
};

/**
 * Builds whole cycles, one call each as the stored schedule will, until at least `count` days are complete. Each call
 * gets the days before it and the open day, as the next pull request will read them from the database.
 */
function run(n: number, count: number, rng: () => number, options: Omit<DayCycleOptions, "open"> & { open?: number[] } = {}): Run {
  const days: number[][] = [];
  const stream: number[] = [];
  const history = [...(options.previous ?? [])];
  let open = [...(options.open ?? [])];
  while (days.length < count) {
    const cycle = dayCycle(n, rng, { ...options, previous: [...history, ...days].slice(-20), open });
    expect([...cycle].sort((a, b) => a - b), `cycle ${stream.length / n + 1}`).toEqual(range(n));
    stream.push(...cycle);
    const cut = cutIntoDays(open, cycle);
    open = cut.at(-1)!.length < DAY_MAPS ? cut.pop()! : [];
    days.push(...cut);
  }
  return { days, stream };
}

/** The map id of each place: the place itself, unless `ids` names them. */
const keyOf = (ids?: readonly string[]) => (p: number) => (ids ? ids[p] : String(p));

/** Rule 1: no map twice in a day. */
function expectNoMapTwice(days: number[][], ids?: readonly string[]): void {
  const key = keyOf(ids);
  days.forEach((day, d) => expect(new Set(day.map(key)).size, `day ${d + 1}: ${day}`).toBe(day.length));
}

/** Rule 2: a map shown on a day is not shown again on the next `r` days (`r` may be each map's own). */
function expectNoRepeatWithin(days: number[][], r: number | ((map: string) => number), ids?: readonly string[], from = 0): void {
  const key = keyOf(ids);
  const window = typeof r === "number" ? () => r : r;
  const last = new Map<string, number>();
  days.forEach((day, d) => {
    for (const p of day) {
      const seen = last.get(key(p));
      if (d >= from && seen !== undefined && seen !== d) {
        expect(d - seen, `${key(p)} on days ${seen + 1} and ${d + 1}`).toBeGreaterThan(window(key(p)));
      }
    }
    for (const p of day) last.set(key(p), d);
  });
}

/** Rules 3 and 4: the five places of a day at least `gap` apart, and when `across`, from those of the day before. */
function expectGaps(days: number[][], gap: number, across: boolean): void {
  days.forEach((day, d) => {
    for (let i = 0; i < day.length; i++) {
      for (let j = i + 1; j < day.length; j++) expect(Math.abs(day[i] - day[j]), `day ${d + 1}: ${day}`).toBeGreaterThanOrEqual(gap);
      if (across && d > 0) {
        for (const q of days[d - 1]) expect(Math.abs(day[i] - q), `days ${d} and ${d + 1}: ${days[d - 1]} then ${day}`).toBeGreaterThanOrEqual(gap);
      }
    }
  });
}

/** Days between two showings of the same map: average, shortest and longest. */
function returns(days: number[][]): { average: number; shortest: number; longest: number } {
  const last = new Map<number, number>();
  const gaps: number[] = [];
  days.forEach((day, d) => {
    for (const p of day) {
      const seen = last.get(p);
      if (seen !== undefined) gaps.push(d - seen);
      last.set(p, d);
    }
  });
  return { average: gaps.reduce((a, b) => a + b, 0) / gaps.length, shortest: Math.min(...gaps), longest: Math.max(...gaps) };
}

describe("the constants", () => {
  test("five maps a day, and the gap is decision C's 5 places", () => {
    expect(DAY_MAPS).toBe(5);
    expect(DAY_GAP).toBe(ERA_DAY_GAP);
    expect(DAY_GAP).toBe(5);
  });

  test("the modern era's gap is 8 places since 10 December 2026; the older eras keep 5", () => {
    expect(MODERN_DAY_GAP).toBe(8);
    expect(dayGapOf("modern")).toBe(MODERN_DAY_GAP);
    for (const era of OLDER_ERAS) expect(dayGapOf(era), era).toBe(DAY_GAP);
  });

  test("R is half the average return, floor(maps / 10), at least 1", () => {
    expect([46, 80, 116, 151].map(repeatWindow)).toEqual([4, 8, 11, 15]);
    expect([0, 1, 5, 9, 10, 19, 20].map(repeatWindow)).toEqual([1, 1, 1, 1, 1, 1, 2]);
  });
});

// The v0.2.0 catalogue: modern 46 maps, early modern 116, medieval and ancient 151; and the plan's estimate for modern
// once the 1880 to 1944 maps land, 80, when the gap across days returns for it (section 2, rule 4; section 8, D). All at
// the default gap, 5 places, the older eras' (the modern era's own, 8, is tested on its real 105 maps further down).
const ERAS = [
  { name: "modern", n: 46, across: false },
  { name: "the plan's modern with 1880 to 1944", n: 80, across: true },
  { name: "early modern", n: 116, across: true },
  { name: "medieval or ancient", n: 151, across: true },
];

describe.each(ERAS)("$name, $n maps", ({ n, across }) => {
  const SEEDS = range(12).map((i) => i + 1);

  test("every rule holds over 400 days, for each seed", () => {
    for (const seed of SEEDS) {
      const { days, stream } = run(n, 400, seeded(seed), { acrossDays: across });
      expect(stream.length % n).toBe(0);
      expect(days.every((day) => day.length === DAY_MAPS)).toBe(true);
      expectNoMapTwice(days);
      expectNoRepeatWithin(days, repeatWindow(n));
      expectGaps(days, DAY_GAP, across);
    }
  }, 30_000);

  test("maps come back every n / 5 days on average, never within R days, and within two cycles", () => {
    const { days } = run(n, 5000, seeded(n), { acrossDays: across });
    const r = returns(days);
    expect(r.average).toBeCloseTo(n / DAY_MAPS, 0);
    expect(r.shortest).toBeGreaterThan(repeatWindow(n));
    // a map first in one cycle and last in the next is two cycles, less a day, apart
    expect(r.longest).toBeLessThanOrEqual(Math.ceil((2 * n) / DAY_MAPS));
  });

  test("the same seed gives the same days; another seed others", () => {
    const one = run(n, 60, seeded(7), { acrossDays: across }).days;
    expect(run(n, 60, seeded(7), { acrossDays: across }).days).toEqual(one);
    expect(run(n, 60, seeded(8), { acrossDays: across }).days).not.toEqual(one);
  });
});

describe("modern's gap across days", () => {
  test("is not kept for 46 maps: inside the day only, as rule 4 says", () => {
    const { days } = run(46, 400, seeded(1), { acrossDays: false });
    let close = 0;
    for (let d = 1; d < days.length; d++) {
      for (const p of days[d]) if (days[d - 1].some((q) => Math.abs(p - q) < DAY_GAP)) close++;
    }
    expect(close).toBeGreaterThan(0);
  });
});

describe("the repeat figures of the plan's table", () => {
  // Section 2, "How often a map comes back", counted as the difference of the two day numbers. The average and "never
  // under" hold: the shortest is R + 1 days apart (R days between). The longest can be a day over the table's (61 for
  // 151 maps, 47 for 116, 32 for 80): a map first in one cycle and last in the next is floor((2n + 3) / 5) days apart at
  // most, and 5,000 days of one seed need not meet it.
  test.each([
    [46, false, 9.2, 4, 19],
    [80, true, 16, 8, 32],
    [116, true, 23.2, 11, 47],
    [151, true, 30.2, 15, 61],
  ])("%i maps (gap across days: %s): average %f, never under %i, longest %i", (n, across, average, under, longest) => {
    for (const seed of [1, 2]) {
      const { days } = run(n, 5000, seeded(seed * 1000 + n), { acrossDays: across });
      const r = returns(days);
      expect(r.average).toBeCloseTo(average, 1);
      expect(r.shortest).toBe(under + 1);
      expect(r.longest).toBeLessThanOrEqual(longest);
      expect(r.longest).toBeGreaterThanOrEqual(longest - 2);
    }
  }, 30_000);
});

/** The modern spans of data release v0.4.0: 105 maps from 1880 to 2025, each its own id (test/fixtures). */
type Span = { id: string; startYear: number; endYear: number };
const V040 = (JSON.parse(readFileSync(new URL("./fixtures/v0.4.0-modern-spans.json", import.meta.url), "utf8")) as { modern: Span[] }).modern;
/** Its places as the stored schedule has them (placesOf in src/server/five-map-schedule.ts): ids in time order. */
const V040_PLACES = [...new Set([...V040].sort((a, b) => a.startYear - b.startYear).map((s) => s.id))].map((id) =>
  V040.filter((s) => s.id === id).map((s) => ({ ...s, clues: [] })),
);

/** The smallest distance between a day's places and those of the day before, over every pair of days running. */
function closestAcross(days: number[][]): number {
  let closest = Infinity;
  for (let d = 1; d < days.length; d++) for (const p of days[d]) for (const q of days[d - 1]) closest = Math.min(closest, Math.abs(p - q));
  return closest;
}

/** From each day's first year to its last, a year drawn for each map as the schedule draws it (pickYear). */
function spreads(days: number[][], rng: () => number): number[] {
  return days.map((day) => {
    const years = day.map((p) => pickYear(V040_PLACES[p], rng));
    return Math.max(...years) - Math.min(...years);
  });
}

const median = (xs: number[]) => {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

describe("the modern era on data release v0.4.0's 105 maps, 8 places apart (Peter, 10 December 2026: \"Do 8 apart\")", () => {
  const n = V040_PLACES.length;
  const modern = { acrossDays: true, gap: dayGapOf("modern") };

  test("has 105 places, about one a year until 1983", () => {
    expect(n).toBe(105);
    // 93 places for the 103 years from 1880 to 1982, then 12 spans of several years from 1983 to 2025
    expect(V040_PLACES.findIndex((entries) => entries[0].startYear >= 1983)).toBe(93);
  });

  test("every day's five maps are at least 8 places apart, and never under 5 from the day before's, over 800 days", () => {
    let across = Infinity;
    let widest = 0;
    for (const seed of [1, 2]) {
      const { days, stream } = run(n, 400, seeded(seed), modern);
      expect(stream.length % n).toBe(0);
      expect(days.every((day) => day.length === DAY_MAPS)).toBe(true);
      expectNoMapTwice(days);
      expectNoRepeatWithin(days, repeatWindow(n));
      expectGaps(days, MODERN_DAY_GAP, false);
      // Against the day before the generator asks for 8 too and steps down, a cycle at a time, to the most a cycle
      // can keep: 6 or 7 on these maps, 5 at worst (in about 1 cycle in 60), so far never less than the 5 kept before
      // (the step-down could go lower, as for any era; no run has).
      expectGaps(days, DAY_GAP, true);
      across = Math.min(across, closestAcross(days));
      for (let start = 0; start + 21 <= days.length; start += 21) widest = Math.max(widest, closestAcross(days.slice(start, start + 21)));
    }
    expect(across).toBeGreaterThanOrEqual(DAY_GAP);
    expect(widest).toBeGreaterThan(DAY_GAP);
  }, 60_000);

  test("its first cycle keeps 8 places inside a day and its rules against the days before, as after the redraw of 10 December", () => {
    // the kept days before it, drawn at 5 places as the stored days up to day 7 were: the new cycle keeps R and the
    // gap against the last of them, as at any join of cycles
    for (const seed of [3, 4, 5]) {
      const before = run(n, 7, seeded(seed), { acrossDays: true }).days.slice(0, 7);
      const after = run(n, 21, seeded(seed + 100), { ...modern, previous: before });
      expectGaps(after.days, MODERN_DAY_GAP, false);
      expectGaps([before.at(-1)!, after.days[0]], DAY_GAP, true);
      expectNoRepeatWithin([...before, ...after.days], repeatWindow(n), undefined, before.length);
    }
  }, 60_000);

  test("spreads a day's five maps over more years than 5 places did: fewer days within 60 years", () => {
    // Peter chose 8 on the simulation of 10 December 2026: from a day's first year to its last, a median of 87 years
    // and 11% of days under 60 at 5 places, 91.5 years and 4% at 8. Two seeds of 400 days give the same picture
    // (here 88 and 91 years, 9.5% and 5.4%; other seeds 87 to 93 years, 3% to 11.5%).
    const five: number[] = [];
    const eight: number[] = [];
    for (const seed of [1, 2]) {
      five.push(...spreads(run(n, 400, seeded(seed), { acrossDays: true, gap: DAY_GAP }).days, seeded(seed + 50)));
      eight.push(...spreads(run(n, 400, seeded(seed), modern).days, seeded(seed + 50)));
    }
    const under60 = (xs: number[]) => xs.filter((x) => x < 60).length / xs.length;
    expect(median(eight)).toBeGreaterThan(median(five));
    expect(under60(eight)).toBeLessThan(under60(five) * 0.7);
    expect(under60(eight)).toBeLessThan(0.06);
  }, 60_000);
});

describe("the older eras keep 5 places", () => {
  test("their gap gives exactly the days the default gap gives, seed for seed", () => {
    for (const era of OLDER_ERAS) {
      for (const [n, seed] of [[116, 1], [151, 2]]) {
        expect(dayCycle(n, seeded(seed), { acrossDays: true, gap: dayGapOf(era) }), era).toEqual(dayCycle(n, seeded(seed), { acrossDays: true }));
      }
    }
  });
});

describe("history", () => {
  test("the first cycle keeps away from the last R one-map days, and the gap from the last one", () => {
    // the one-map dailies before the switch: day after day, a map each
    const previous = [[150], [3], [77], [40], [100], [12], [60], [130], [25], [90], [5], [140], [70], [33], [118]];
    for (const seed of range(30)) {
      const cycle = dayCycle(151, seeded(seed), { acrossDays: true, previous });
      const days = cutIntoDays([], cycle);
      const all = [...previous, ...days];
      expectNoRepeatWithin(all, 15);
      expectGaps(all.slice(previous.length - 1, previous.length + 1), DAY_GAP, true);
    }
  });

  test("a cycle that starts in an open day finishes it without a map twice or too close", () => {
    for (const seed of range(50)) {
      const open = [0, 10, 20, 30];
      const cycle = dayCycle(46, seeded(seed), { open, previous: [[40, 45, 35, 5, 15]] });
      const [first] = cutIntoDays(open, cycle);
      expect(first.slice(0, 4)).toEqual(open);
      expect(first).toHaveLength(5);
      expectNoMapTwice([first]);
      expectGaps([first], DAY_GAP, false);
      expect([40, 45, 35, 5, 15]).not.toContain(first[4]);
    }
  });

  test("a place the catalogue no longer has is passed over", () => {
    expect(() => dayCycle(46, seeded(1), { previous: [[46, 99, -1, 3, 4]], open: [200] })).not.toThrow();
  });

  test("a place gone from the catalogue still fills its slot of the open day, so the days cut as they were made", () => {
    // the open day holds one stored round whose map is gone: the cycle finishes that day with four, then days of five
    for (const seed of range(50)) {
      const open = [200];
      const cycle = dayCycle(46, seeded(seed), { open });
      const days = cutIntoDays(open, cycle);
      expect(days[0]).toHaveLength(DAY_MAPS);
      const kept = days.map((day) => day.filter((p) => p < 46));
      expectNoMapTwice(kept);
      expectGaps(kept, DAY_GAP, false);
    }
  });

  test("a catalogue that grows from 46 to 80 goes on: the new maps join at the next cycle, under R = 8", () => {
    for (const seed of range(10)) {
      const rng = seeded(seed);
      const before = run(46, 50, rng, { acrossDays: false });
      // the 34 maps of 1880 to 1944 come first in time, so every older place moves up by 34
      const moved = before.days.map((day) => day.map((p) => p + 34));
      const after = run(80, 200, rng, { acrossDays: true, previous: moved });
      const all = [...moved, ...after.days];
      expectNoRepeatWithin(all, 8, undefined, moved.length);
      expectNoMapTwice(after.days);
      expectGaps(after.days, DAY_GAP, true);
    }
  }, 30_000);
});

describe("cutIntoDays", () => {
  test("fills the open day first, then days of five; the last may be short", () => {
    expect(cutIntoDays([7, 8], range(9))).toEqual([[7, 8, 0, 1, 2], [3, 4, 5, 6, 7], [8]]);
    expect(cutIntoDays([], range(10))).toEqual([range(5), [5, 6, 7, 8, 9]]);
    expect(cutIntoDays([], [])).toEqual([]);
    expect(cutIntoDays([1], [])).toEqual([[1]]);
  });
});

describe("catalogues the data build can write, never stopping", () => {
  test("0 to 12 maps, modern and older, cycle after cycle", () => {
    expect(dayCycle(0, seeded(1))).toEqual([]);
    for (let n = 1; n <= 12; n++) {
      for (const acrossDays of [false, true]) {
        for (const seed of range(5)) {
          const { days } = run(n, 60, seeded(seed * 13 + n), { acrossDays });
          expect(days.every((day) => day.length === DAY_MAPS)).toBe(true);
          // with five maps or more no day shows one twice, across the joins of cycles too; with fewer it must
          if (n >= DAY_MAPS) expectNoMapTwice(days);
        }
      }
    }
  }, 30_000);

  test("at the modern era's gap of 8, 0 to 46 maps step it down rather than stop, never a map twice from five on", () => {
    expect(dayCycle(0, seeded(1), { gap: MODERN_DAY_GAP })).toEqual([]);
    for (const n of [...range(13).slice(1), 13, 17, 21, 25, 29, 33, 37, 41, 46]) {
      for (const acrossDays of [false, true]) {
        const { days } = run(n, 30, seeded(n * 2 + Number(acrossDays)), { acrossDays, gap: MODERN_DAY_GAP });
        expect(days.every((day) => day.length === DAY_MAPS)).toBe(true);
        if (n >= DAY_MAPS) expectNoMapTwice(days);
        // 46 maps, the modern era before 1880 to 1944 came in, still keep at least the 5 places they kept before
        if (n === 46) expectGaps(days, DAY_GAP, false);
      }
    }
  }, 30_000);

  test("from 30 maps the gap inside a day holds; a smaller era steps it down rather than stop", () => {
    for (const n of [30, 35, 40, 45]) {
      for (const seed of range(3)) {
        const { days } = run(n, 200, seeded(seed * 100 + n), { acrossDays: false });
        expectNoMapTwice(days);
        expectGaps(days, DAY_GAP, false);
        expectNoRepeatWithin(days, repeatWindow(n));
      }
    }
    for (const n of [13, 21, 25]) {
      const { days } = run(n, 200, seeded(n), { acrossDays: true });
      expectNoMapTwice(days);
      expectGaps(days, 1, false);
    }
  }, 30_000);

  test("a world that comes back (one id at two places) is one map: never twice in a day, nor within its R days", () => {
    // 151 places in which five worlds come back 40 places later. Shown twice a cycle, such a world returns every 15
    // days on average, so its R is half that, 7; every other map keeps 15.
    const ids = range(151).map((p) => (p >= 40 && p < 45 ? `m${p - 40}` : `m${p}`));
    const twice = new Set(["m0", "m1", "m2", "m3", "m4"]);
    for (const seed of range(5)) {
      const { days } = run(151, 400, seeded(seed), { acrossDays: true, ids });
      expectNoMapTwice(days, ids);
      expectNoRepeatWithin(days, (map) => (twice.has(map) ? 7 : 15), ids);
      expectGaps(days, DAY_GAP, true);
    }
  });

  test("each map keeps its own R from the first day, though few distinct maps would cap a single R lower", () => {
    // 100 places, 50 maps: one shown once a cycle (R 10), one three times (R 3), 48 twice (R 5). 50 maps alone would
    // allow an R of only 9 for all; the map shown once must still wait its 10 days, here from a one-map day 10 days back.
    const ids = range(100).map((p) => (p === 0 ? "once" : p <= 3 ? "thrice" : `w${(p - 4) >> 1}`));
    const window = (map: string) => (map === "once" ? 10 : map === "thrice" ? 3 : 5);
    const previous = range(10).map((d) => [d * 10]);
    for (const seed of range(100)) {
      const { days } = run(100, 60, seeded(seed), { ids, previous, acrossDays: true });
      expectNoRepeatWithin([...previous, ...days], window, ids);
      expectNoMapTwice(days, ids);
    }
  }, 30_000);

  test("ids repeated in every way up to 40 places never stop it", () => {
    const shapes = [
      ["A", "B", "A"],
      ["A", "A", "A", "A", "A", "A"],
      ["A", "B", "C", "D", "A", "B", "C", "D"],
      ["A", "A", "A", "A", "A", "B", "C", "D", "E"],
      // seven worlds over and over, and every world twice, at sizes up to 40
      ...range(14).map((i) => range(3 * i + 1).map((p) => `m${p % 7}`)),
      ...range(14).map((i) => range(3 * i + 1).map((p) => `m${Math.floor(p / 2)}`)),
    ];
    for (const ids of shapes) {
      for (const acrossDays of [false, true]) {
        const { days } = run(ids.length, 30, seeded(ids.length), { acrossDays, ids });
        expect(days.length).toBeGreaterThanOrEqual(30);
        expect(days.every((day) => day.length === DAY_MAPS)).toBe(true);
      }
    }
  }, 30_000);

  test("refuses what no catalogue gives: ids that do not match the places, an open day already full, a bad gap", () => {
    expect(() => dayCycle(3, seeded(1), { ids: ["a", "b"] })).toThrow();
    expect(() => dayCycle(46, seeded(1), { open: [1, 2, 3, 4, 5] })).toThrow();
    for (const gap of [-1, 1.5, Number.NaN]) expect(() => dayCycle(46, seeded(1), { gap }), String(gap)).toThrow(/gap/);
    expect(() => dayCycle(46, seeded(1), { gap: 0 })).not.toThrow();
  });
});

test("2,000 days of the largest era take under a second", () => {
  const start = performance.now();
  const { days } = run(151, 2000, seeded(42), { acrossDays: true });
  expect(days.length).toBeGreaterThanOrEqual(2000);
  expect(performance.now() - start).toBeLessThan(1000);
});
