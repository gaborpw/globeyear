// The All eras daily's draw (src/server/all-eras-day.ts; docs/all-eras-daily.md, section 2). It is pure, so these tests
// run it over thousands of days with seeded generators (test/seeded.ts), each day seeing the days before it as the
// stored schedule will, and check the plan's rules on what comes out: at most two maps of one era in a day, every order
// of eras about as likely as another, no map twice in a day, no map again within R days, the gap inside a day, against
// the days around it and across the join of two eras, the gap from the era's own daily of the day, and that it never
// stops, whatever the catalogue. Storing the days is ensureAllErasDay's (the next pull request's).
// The eras are the sizes of data release v0.5.0: modern 104 places, early modern 116, medieval and ancient 151.
// The long run gets 30 seconds, for slower machines: here it takes one or two.
import { describe, expect, test } from "vitest";
import { ERAS } from "../src/game/eras";
import type { Era } from "../src/game/eras";
import { MAX_PER_ERA, TIME_ORDER, allErasDay, allErasWindow, eraOrders } from "../src/server/all-eras-day";
import type { AllErasDayOptions, AllErasRound, AroundDay, EraPlaces } from "../src/server/all-eras-day";
import { DAY_MAPS, dayGapOf } from "../src/server/day-schedule";
import { pickSet } from "../src/server/set-pick";
import { seeded } from "./seeded";

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const idsOf = (prefix: string, n: number) => range(n).map((i) => `${prefix}${i}`);

/** The eras of data release v0.5.0, each with distinct ids, in TIME_ORDER. */
const REAL: EraPlaces[] = [
  { era: "classical-ancient", ids: idsOf("an", 151) },
  { era: "medieval", ids: idsOf("me", 151) },
  { era: "early-modern", ids: idsOf("em", 116) },
  { era: "modern", ids: idsOf("mo", 104) },
];

/** The days of history each day is drawn with: the largest R there is (60, for 151 places). */
const HISTORY = 60;

type Run = { days: AllErasRound[][]; dailies: Partial<Record<Era, number[]>>[] };

/**
 * Draws `count` days in order, each with the HISTORY days before it as its days around, and, when `withDailies`, each
 * era's own daily of the day: five places at least the era's gap apart (pickSet), as a day of the five-map daily is.
 */
function run(eras: EraPlaces[], count: number, rng: () => number, withDailies = true, cap?: number): Run {
  const days: AllErasRound[][] = [];
  const dailies: Partial<Record<Era, number[]>>[] = [];
  for (let d = 0; d < count; d++) {
    const around: AroundDay[] = [];
    for (let j = Math.max(0, d - HISTORY); j < d; j++) around.push({ offset: j - d, rounds: days[j] });
    const today: Partial<Record<Era, number[]>> = {};
    if (withDailies) for (const e of eras) today[e.era] = pickSet(e.ids.length, rng, { gap: dayGapOf(e.era) });
    dailies.push(today);
    days.push(allErasDay(rng, { eras, around, eraDailies: today, cap }));
  }
  return { days, dailies };
}

/** A round's place in the four eras' list in time order, for eras of the sizes in `eras`. */
function globalOf(eras: EraPlaces[]): (r: AllErasRound) => number {
  const start = new Map<Era, number>();
  let at = 0;
  for (const era of TIME_ORDER) {
    start.set(era, at);
    at += eras.find((e) => e.era === era)?.ids.length ?? 0;
  }
  return (r) => start.get(r.era)! + r.place;
}

const idOf = (eras: EraPlaces[]) => (r: AllErasRound) => `${r.era}:${eras.find((e) => e.era === r.era)!.ids[r.place]}`;
const show = (day: AllErasRound[]) => day.map((r) => `${r.era} ${r.place}`).join(", ");

// Each check gathers what breaks its rule and expects nothing, so a run of 20,000 days makes a handful of expect calls,
// and a failure names every day that broke the rule.

/** The cap: five rounds a day, at most `cap` of one era. */
function expectCap(days: AllErasRound[][], cap: number): void {
  const broken: string[] = [];
  days.forEach((day, d) => {
    if (day.length !== DAY_MAPS) broken.push(`day ${d + 1} has ${day.length} rounds`);
    for (const era of ERAS) if (day.filter((r) => r.era === era).length > cap) broken.push(`day ${d + 1}: ${show(day)}`);
  });
  expect(broken).toEqual([]);
}

/** Rule 1: no map twice in a day. */
function expectNoMapTwice(days: AllErasRound[][], eras: EraPlaces[]): void {
  const id = idOf(eras);
  const broken = days.flatMap((day, d) => (new Set(day.map(id)).size === day.length ? [] : [`day ${d + 1}: ${show(day)}`]));
  expect(broken).toEqual([]);
}

/** Rule 2: a map shown on a day is not shown again within its era's R days. */
function expectWindow(days: AllErasRound[][], eras: EraPlaces[]): void {
  const id = idOf(eras);
  const windowOf = new Map(eras.map((e) => [e.era, allErasWindow(e.ids.length)]));
  const last = new Map<string, number>();
  const broken: string[] = [];
  days.forEach((day, d) => {
    for (const r of day) {
      const seen = last.get(id(r));
      if (seen !== undefined && d - seen <= windowOf.get(r.era)!) broken.push(`${id(r)} on days ${seen + 1} and ${d + 1}`);
      last.set(id(r), d);
    }
  });
  expect(broken).toEqual([]);
}

/** Rule 3: whether two rounds are closer than the larger of their eras' gaps in the list in time order. */
const tooClose = (a: AllErasRound, b: AllErasRound, at: (r: AllErasRound) => number) =>
  Math.abs(at(a) - at(b)) < Math.max(dayGapOf(a.era), dayGapOf(b.era));

/** Rule 3: inside each day, and against the day before. */
function expectGaps(days: AllErasRound[][], eras: EraPlaces[]): void {
  const at = globalOf(eras);
  const broken: string[] = [];
  days.forEach((day, d) => {
    for (let i = 0; i < day.length; i++) {
      for (let j = i + 1; j < day.length; j++) if (tooClose(day[i], day[j], at)) broken.push(`day ${d + 1}: ${show(day)}`);
      if (d > 0) for (const q of days[d - 1]) if (tooClose(day[i], q, at)) broken.push(`days ${d} and ${d + 1}: ${show(days[d - 1])} then ${show(day)}`);
    }
  });
  expect(broken).toEqual([]);
}

/** Rule 4: each round at least its era's gap from its era's own daily of the day. */
function expectDailyGap({ days, dailies }: Run): void {
  const broken: string[] = [];
  days.forEach((day, d) => {
    for (const r of day) {
      for (const q of dailies[d][r.era] ?? []) if (Math.abs(r.place - q) < dayGapOf(r.era)) broken.push(`day ${d + 1}: ${r.era} ${r.place} by its daily's ${q}`);
    }
  });
  expect(broken).toEqual([]);
}

describe("the constants", () => {
  test("at most two maps of one era a day, Peter's default", () => {
    expect(MAX_PER_ERA).toBe(2);
  });

  test("the eras in time order, every era once", () => {
    expect(TIME_ORDER).toEqual(["classical-ancient", "medieval", "early-modern", "modern"]);
    expect([...TIME_ORDER].sort()).toEqual([...ERAS].sort());
  });

  test("R is four times the era daily's: 40, 44 and 60 for the eras of v0.5.0", () => {
    expect([104, 116, 151].map(allErasWindow)).toEqual([40, 44, 60]);
    expect([0, 1, 9, 10].map(allErasWindow)).toEqual([4, 4, 4, 4]);
  });
});

describe("the orders of eras", () => {
  test("600 orders of four eras with at most two of each, every one different", () => {
    const orders = eraOrders([2, 2, 2, 2]);
    expect(orders).toHaveLength(600);
    expect(new Set(orders.map((o) => o.join(""))).size).toBe(600);
    for (const o of orders) {
      expect(o).toHaveLength(DAY_MAPS);
      for (const e of range(4)) expect(o.filter((x) => x === e).length).toBeLessThanOrEqual(2);
    }
  });

  test("fewer eras and other caps", () => {
    expect(eraOrders([3, 3])).toHaveLength(20);
    expect(eraOrders([5])).toEqual([[0, 0, 0, 0, 0]]);
    expect(eraOrders([1, 1])).toEqual([]);
    expect(eraOrders([2, 2, 1])).toHaveLength(30);
  });
});

describe("the eras of v0.5.0, over 20,000 days", () => {
  // drawn once, for every test below
  let drawn: (Run & { ms: number }) | null = null;
  const long = () => {
    if (!drawn) {
      const started = performance.now();
      const r = run(REAL, 20_000, seeded(1));
      drawn = { ...r, ms: performance.now() - started };
    }
    return drawn;
  };

  test("every rule holds on every day", () => {
    const r = long();
    expectCap(r.days, MAX_PER_ERA);
    expectNoMapTwice(r.days, REAL);
    expectWindow(r.days, REAL);
    expectGaps(r.days, REAL);
    expectDailyGap(r);
  }, 30_000);

  test("the eras come as the counting says: a quarter each, all four on 40% of days, one missing on 15%", () => {
    const { days } = long();
    const rounds = days.flat();
    for (const era of ERAS) {
      expect(rounds.filter((r) => r.era === era).length / rounds.length, era).toBeCloseTo(0.25, 1);
      const missing = days.filter((day) => !day.some((r) => r.era === era)).length / days.length;
      expect(Math.abs(missing - 0.15), `${era} missing on ${missing}`).toBeLessThan(0.015);
    }
    const allFour = days.filter((day) => new Set(day.map((r) => r.era)).size === 4).length / days.length;
    expect(Math.abs(allFour - 0.4), `all four on ${allFour}`).toBeLessThan(0.02);
    // every round's place in the day is as likely to be any era
    for (const k of range(DAY_MAPS)) {
      for (const era of ERAS) expect(Math.abs(days.filter((day) => day[k].era === era).length / days.length - 0.25), `round ${k + 1}, ${era}`).toBeLessThan(0.02);
    }
  }, 30_000);

  test("every one of the 600 orders comes, none far more often than another", () => {
    const { days } = long();
    const counts = new Map<string, number>();
    for (const day of days) {
      const key = day.map((r) => r.era).join(",");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(600);
    // about 33 each; a fair draw keeps every one of 600 between 10 and 65 all but never
    for (const [order, n] of counts) {
      expect(n, order).toBeGreaterThanOrEqual(10);
      expect(n, order).toBeLessThanOrEqual(65);
    }
  }, 30_000);

  test("a map comes back on average every places / 1.25 days, never within R", () => {
    const { days } = long();
    for (const { era, ids } of REAL) {
      const last = new Map<number, number>();
      const gaps: number[] = [];
      days.forEach((day, d) => {
        for (const r of day) {
          if (r.era !== era) continue;
          const seen = last.get(r.place);
          // past the first 2R days, when every map has had its chance
          if (seen !== undefined && d > 2 * allErasWindow(ids.length)) gaps.push(d - seen);
          last.set(r.place, d);
        }
      });
      const average = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      expect(Math.abs(average / (ids.length / 1.25) - 1), `${era}: ${average}`).toBeLessThan(0.05);
      expect(Math.min(...gaps), era).toBeGreaterThan(allErasWindow(ids.length));
    }
  }, 30_000);

  test("a day takes well under a millisecond", () => {
    const { days, ms } = long();
    expect(ms / days.length).toBeLessThan(1);
  }, 30_000);
});

describe("the days around, either side", () => {
  test("a day drawn before the days after it keeps the rules against them", () => {
    for (const seed of range(20).map((i) => i + 1)) {
      const rng = seeded(seed);
      // days 1 to 60 stored first (as a player at UTC+14 may have tomorrow drawn first), then day 0
      const later = run(REAL, HISTORY, rng, false).days;
      const day = allErasDay(rng, { eras: REAL, around: later.map((rounds, i) => ({ offset: i + 1, rounds })) });
      const all = [day, ...later];
      expectNoMapTwice([day], REAL);
      expectWindow(all, REAL);
      expectGaps(all.slice(0, 2), REAL);
    }
  });

  test("history further than R does not count, and a day not given is simply absent", () => {
    const rng = seeded(3);
    // modern alone, its R 40: a map shown 41 days ago is open again, one shown 40 days ago is not
    const modern: EraPlaces[] = [{ era: "modern", ids: idsOf("mo", 104) }];
    const around: AroundDay[] = [
      { offset: -40, rounds: range(50).map((p) => ({ era: "modern", place: p })) },
      { offset: -41, rounds: range(50).map((p) => ({ era: "modern", place: p + 50 })) },
    ];
    for (let t = 0; t < 200; t++) {
      for (const r of allErasDay(rng, { eras: modern, around })) expect(r.place, `${r.place}`).toBeGreaterThanOrEqual(50);
    }
  });
});

describe("the gap across the join of two eras", () => {
  const twoEras = (a: Era, b: Era): EraPlaces[] => REAL.filter((e) => e.era === a || e.era === b);

  test("Ancient's last map and Medieval's first are one place apart: none of Medieval's first four after Ancient's last", () => {
    const eras = twoEras("classical-ancient", "medieval");
    const rng = seeded(7);
    const around: AroundDay[] = [{ offset: -1, rounds: [{ era: "classical-ancient", place: 150 }] }];
    let medieval = 0;
    for (let t = 0; t < 2_000; t++) {
      for (const r of allErasDay(rng, { eras, around })) {
        if (r.era === "medieval") {
          medieval += 1;
          expect(r.place).toBeGreaterThanOrEqual(4);
        } else expect(r.place).toBeLessThanOrEqual(145);
      }
    }
    expect(medieval).toBeGreaterThan(0);
  });

  test("the modern era's gap of 8 counts across its join with Early modern", () => {
    const eras = twoEras("early-modern", "modern");
    const rng = seeded(8);
    const around: AroundDay[] = [{ offset: 1, rounds: [{ era: "modern", place: 0 }] }];
    for (let t = 0; t < 2_000; t++) {
      for (const r of allErasDay(rng, { eras, around })) {
        if (r.era === "early-modern") expect(r.place, "early modern").toBeLessThanOrEqual(115 - 7);
        else expect(r.place, "modern").toBeGreaterThanOrEqual(8);
      }
    }
  });

  test("eras not next to each other in time are never held apart: Ancient's last map may follow Early modern's first", () => {
    const eras = twoEras("classical-ancient", "early-modern");
    const rng = seeded(9);
    const around: AroundDay[] = [{ offset: -1, rounds: [{ era: "early-modern", place: 0 }] }];
    let last = 0;
    for (let t = 0; t < 3_000; t++) last += allErasDay(rng, { eras, around }).filter((r) => r.era === "classical-ancient" && r.place === 150).length;
    expect(last).toBeGreaterThan(0);
  });
});

describe("the era's own daily of the day", () => {
  test("where its gap cannot hold, a round is still never one of the daily's maps", () => {
    // modern's daily every 8 places of 40: every place is within 4 of one, so rule 4's gap fails for every place, and
    // the draw steps down to rule 4's "not the same map"
    const eras: EraPlaces[] = [
      { era: "medieval", ids: idsOf("me", 40) },
      { era: "modern", ids: idsOf("mo", 40) },
    ];
    const own = [0, 8, 16, 24, 32];
    const rng = seeded(11);
    for (let t = 0; t < 200; t++) {
      const day = allErasDay(rng, { eras, eraDailies: { modern: own } });
      expect(day).toHaveLength(DAY_MAPS);
      for (const r of day) if (r.era === "modern") expect(own, `modern ${r.place}`).not.toContain(r.place);
    }
  });
});

describe("what the data and the database may hold", () => {
  test("rounds of an era not held, places out of the list, and bad daily places are passed over", () => {
    const eras = REAL.filter((e) => e.era !== "medieval");
    const around: AroundDay[] = [
      { offset: -1, rounds: [{ era: "medieval", place: 3 }, { era: "modern", place: -1 }, { era: "modern", place: 104 }, { era: "early-modern", place: 1.5 }] },
      { offset: 2, rounds: [] },
    ];
    const options: AllErasDayOptions = { eras, around, eraDailies: { modern: [-3, 500, 2.5], medieval: [1, 2] } };
    const rng = seeded(12);
    for (let t = 0; t < 200; t++) {
      const day = allErasDay(rng, options);
      expect(day).toHaveLength(DAY_MAPS);
      expect(day.some((r) => r.era === "medieval")).toBe(false);
    }
  });

  test("a world that comes back (two places, one id) is one map: never twice in a day", () => {
    // medieval's places 0 and 10, 20 and 30, ... share an id, so 30 places hold 15 maps
    const ids = range(30).map((p) => `me${p % 15}`);
    const eras: EraPlaces[] = [{ era: "medieval", ids }];
    const rng = seeded(13);
    const days = run(eras, 300, rng, false, 5).days;
    expectNoMapTwice(days, eras);
  });

  test("never throws, and keeps the cap and rule 1 where the catalogue allows, for 1 to 4 eras of 0 to 12 places", () => {
    const rng = seeded(14);
    const subsets = range(15).map((mask) => TIME_ORDER.filter((_, i) => ((mask + 1) >> i) & 1));
    for (const subset of subsets) {
      for (let size = 0; size <= 12; size++) {
        for (const mixed of [false, true]) {
          const eras: EraPlaces[] = subset.map((era, i) => ({ era, ids: idsOf(era, mixed ? (size + 3 * i) % 13 : size) }));
          const held = eras.filter((e) => e.ids.length > 0);
          const days = run(eras, 6, rng, true).days;
          for (const day of days) {
            if (held.length === 0) {
              expect(day).toEqual([]);
              continue;
            }
            expect(day).toHaveLength(DAY_MAPS);
            for (const r of day) {
              const e = held.find((h) => h.era === r.era);
              expect(e, `${r.era} is held`).toBeDefined();
              expect(Number.isInteger(r.place) && r.place >= 0 && r.place < e!.ids.length).toBe(true);
            }
            const cap = Math.max(MAX_PER_ERA, Math.ceil(DAY_MAPS / held.length));
            for (const e of held) expect(day.filter((r) => r.era === e.era).length).toBeLessThanOrEqual(cap);
            // rule 1 holds whenever the held eras have five different maps between them under their caps
            const room = held.reduce((n, e) => n + Math.min(cap, e.ids.length), 0);
            if (room >= DAY_MAPS) expectNoMapTwice([day], eras);
          }
        }
      }
    }
  });

  test("no era at all gives an empty day", () => {
    expect(allErasDay(seeded(1), { eras: [] })).toEqual([]);
    expect(allErasDay(seeded(1), { eras: [{ era: "modern", ids: [] }] })).toEqual([]);
  });

  test("a cap of three with two eras, and the cap raised when one era is held", () => {
    const rng = seeded(15);
    const two = REAL.filter((e) => e.era === "medieval" || e.era === "modern");
    expectCap(run(two, 200, rng).days, 3);
    const one = REAL.filter((e) => e.era === "modern");
    const days = run(one, 200, rng, false).days;
    expectCap(days, 5);
    expectNoMapTwice(days, one);
  });
});

describe("the random numbers and the arguments", () => {
  test("seeded runs repeat", () => {
    expect(run(REAL, 100, seeded(42)).days).toEqual(run(REAL, 100, seeded(42)).days);
    expect(run(REAL, 100, seeded(42)).days).not.toEqual(run(REAL, 100, seeded(43)).days);
  });

  test("arguments no caller gives throw", () => {
    const rng = seeded(1);
    expect(() => allErasDay(rng, { eras: REAL, cap: 0 })).toThrow("cap");
    expect(() => allErasDay(rng, { eras: REAL, cap: 1.5 })).toThrow("cap");
    expect(() => allErasDay(rng, { eras: [REAL[0], REAL[0]] })).toThrow("once");
    expect(() => allErasDay(rng, { eras: [{ era: "all" as Era, ids: ["x"] }] })).toThrow("one of the four");
    expect(() => allErasDay(rng, { eras: REAL, around: [{ offset: 0, rounds: [] }] })).toThrow("not 0");
    expect(() => allErasDay(() => 1, { eras: REAL })).toThrow("[0, 1)");
  });
});
