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
import { MAX_PER_ERA, TIME_ORDER, allErasDay, allErasWindow, eraOrders, historyDays, slotsFor } from "../src/server/all-eras-day";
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

type Run = { days: AllErasRound[][]; dailies: Partial<Record<Era, number[]>>[] };

/**
 * Draws `count` days in order, each with the historyDays(eras) days before it as its days around, as the stored
 * schedule will read them, and, when `withDailies`, each
 * era's own daily of the day: five places at least the era's gap apart (pickSet), as a day of the five-map daily is.
 */
function run(eras: EraPlaces[], count: number, rng: () => number, withDailies = true, cap?: number): Run {
  const days: AllErasRound[][] = [];
  const dailies: Partial<Record<Era, number[]>>[] = [];
  for (let d = 0; d < count; d++) {
    const around: AroundDay[] = [];
    for (let j = Math.max(0, d - historyDays(eras)); j < d; j++) around.push({ offset: j - d, rounds: days[j] });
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

/** Every day drawn, and each one full: a check over days that are empty, or a run that drew none, would pass. */
function expectFull(days: AllErasRound[][]): void {
  expect(days.length).toBeGreaterThan(0);
  expect(days.filter((day) => day.length !== DAY_MAPS).map(show)).toEqual([]);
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

/**
 * Rule 4: each round at least its era's gap from its era's own daily of the day, except on at most `short` days, where
 * it steps down by at most `places` places; never one of the daily's own maps.
 */
function expectDailyGap({ days, dailies }: Run, short = 0, places = 0): void {
  const broken: string[] = [];
  const shortDays = new Set<number>();
  days.forEach((day, d) => {
    for (const r of day) {
      for (const q of dailies[d][r.era] ?? []) {
        const dist = Math.abs(r.place - q);
        if (dist >= dayGapOf(r.era)) continue;
        shortDays.add(d);
        if (dist === 0 || dist < dayGapOf(r.era) - places) broken.push(`day ${d + 1}: ${r.era} ${r.place} by its daily's ${q}`);
      }
    }
  });
  expect(broken).toEqual([]);
  expect(shortDays.size).toBeLessThanOrEqual(short);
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

  test("the history read is the largest R of the eras held now: 60 on v0.5.0, 64 once an era grows to 160", () => {
    expect(historyDays(REAL)).toBe(60);
    expect(historyDays([...REAL.filter((e) => e.era !== "medieval"), { era: "medieval", ids: idsOf("me", 160) }])).toBe(64);
    expect(historyDays(REAL.filter((e) => e.era === "modern"))).toBe(40);
    expect(historyDays([{ era: "modern", ids: [] }])).toBe(0);
    expect(historyDays([])).toBe(0);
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

  test("the slots: the cap, raised for fewer eras and for five different maps, never past an era's maps", () => {
    expect(slotsFor([151, 151, 116, 104], MAX_PER_ERA)).toEqual([2, 2, 2, 2]);
    expect(slotsFor([151, 104], MAX_PER_ERA)).toEqual([3, 3]);
    expect(slotsFor([104], MAX_PER_ERA)).toEqual([5]);
    // two eras of 1 and 4 maps: a cap of 3 would allow only 4 different maps, so it rises to 4
    expect(slotsFor([1, 4], MAX_PER_ERA)).toEqual([1, 4]);
    expect(slotsFor([1, 1, 1, 2], MAX_PER_ERA)).toEqual([1, 1, 1, 2]);
    expect(slotsFor([1, 1, 3], MAX_PER_ERA)).toEqual([1, 1, 3]);
    // under five maps in all, five different maps cannot be: each era takes what five rounds need
    expect(slotsFor([1, 2], MAX_PER_ERA)).toEqual([3, 3]);
    expect(slotsFor([1, 1, 1, 1], MAX_PER_ERA)).toEqual([2, 2, 2, 2]);
    expect(slotsFor([3], MAX_PER_ERA)).toEqual([5]);
    expect(slotsFor([], MAX_PER_ERA)).toEqual([]);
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
  let drawn: Run | null = null;
  const long = () => {
    drawn ??= run(REAL, 20_000, seeded(1));
    return drawn;
  };

  test("rules 1 to 3 hold on every day, and rule 4 on all but a few, a place short at most", () => {
    const r = long();
    expectCap(r.days, MAX_PER_ERA);
    expectNoMapTwice(r.days, REAL);
    expectWindow(r.days, REAL);
    expectGaps(r.days, REAL);
    // the day's order of eras is never drawn again, so on a rare day (1 to 5 in 20,000) its rounds cannot all keep
    // the full gap from their eras' own dailies, and rule 4 steps down one place
    expectDailyGap(r, 10, 1);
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

  // How long a day takes is measured on allErasDay alone, its history and dailies made beforehand, with a bound far
  // above what it takes (about 0.1 ms a day on a laptop): a slow runner must not fail a draw that is right. The time
  // the long run above takes is no measure: most of it is the test's own dailies (pickSet) and checks.
  test("a day takes far less than the stored schedule's request could notice: under 20 ms on average", () => {
    const { days, dailies } = long();
    const rng = seeded(2);
    const asked = range(500).map((i) => 1_000 + i * 30);
    // each day's arguments made first, so the time is the draws' alone
    const args: AllErasDayOptions[] = asked.map((d) => {
      const around: AroundDay[] = [];
      for (let j = d - historyDays(REAL); j < d; j++) around.push({ offset: j - d, rounds: days[j] });
      return { eras: REAL, around, eraDailies: dailies[d] };
    });
    const started = performance.now();
    for (const options of args) allErasDay(rng, options);
    expect((performance.now() - started) / asked.length).toBeLessThan(20);
  }, 30_000);
});

describe("the order of eras is drawn once, whatever the maps' rules find", () => {
  test("an era with one open map still comes twice on 40% of days, its second round stepping down", () => {
    // every modern place but 50 was shown yesterday: at the full rules modern has one open map, and none at all while
    // the gap against yesterday holds. Were the order drawn again after a failed try, modern would almost never come
    // twice; drawn once, it comes twice on the 240 of the 600 orders that ask it, as on any day.
    const around: AroundDay[] = [{ offset: -1, rounds: range(104).filter((p) => p !== 50).map((p) => ({ era: "modern", place: p })) }];
    const rng = seeded(19);
    const days = range(3_000).map(() => allErasDay(rng, { eras: REAL, around }));
    expectCap(days, MAX_PER_ERA);
    expectNoMapTwice(days, REAL);
    const share = (k: number) => days.filter((day) => day.filter((r) => r.era === "modern").length === k).length / days.length;
    expect(Math.abs(share(2) - 0.4), `twice on ${share(2)}`).toBeLessThan(0.03);
    expect(Math.abs(share(0) - 0.15), `missing on ${share(0)}`).toBeLessThan(0.03);
    // one modern round takes the one open map: rule 2 holds for it, and only a second steps down
    for (const day of days) {
      const modern = day.filter((r) => r.era === "modern");
      if (modern.length === 1) expect(modern[0].place).toBe(50);
    }
  }, 30_000);
});

describe("the days around, either side", () => {
  test("a day drawn before the days after it keeps the rules against them", () => {
    for (const seed of range(20).map((i) => i + 1)) {
      const rng = seeded(seed);
      // days 1 to 60 stored first (as a player at UTC+14 may have tomorrow drawn first), then day 0
      const later = run(REAL, historyDays(REAL), rng, false).days;
      const day = allErasDay(rng, { eras: REAL, around: later.map((rounds, i) => ({ offset: i + 1, rounds })) });
      const all = [day, ...later];
      expectFull(all);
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
      const day = allErasDay(rng, { eras: modern, around });
      expectFull([day]);
      for (const r of day) expect(r.place, `${r.place}`).toBeGreaterThanOrEqual(50);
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
      const day = allErasDay(rng, { eras, around });
      expectFull([day]);
      for (const r of day) {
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
      const day = allErasDay(rng, { eras, around });
      expectFull([day]);
      for (const r of day) {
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
    for (let t = 0; t < 3_000; t++) {
      const day = allErasDay(rng, { eras, around });
      expectFull([day]);
      last += day.filter((r) => r.era === "classical-ancient" && r.place === 150).length;
    }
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
      expectFull([day]);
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
      expectFull([day]);
      expect(day.some((r) => r.era === "medieval")).toBe(false);
    }
  });

  test("a world that comes back (two places, one id) is one map: never twice in a day", () => {
    // medieval's places 0 and 10, 20 and 30, ... share an id, so 30 places hold 15 maps
    const ids = range(30).map((p) => `me${p % 15}`);
    const eras: EraPlaces[] = [{ era: "medieval", ids }];
    const rng = seeded(13);
    const days = run(eras, 300, rng, false, 5).days;
    expectFull(days);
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
            const maps = held.map((e) => new Set(e.ids).size);
            const slots = slotsFor(maps, MAX_PER_ERA);
            held.forEach((e, i) => expect(day.filter((r) => r.era === e.era).length).toBeLessThanOrEqual(slots[i]));
            // rule 1 holds whenever the held eras have five different maps between them
            if (maps.reduce((a, b) => a + b, 0) >= DAY_MAPS) expectNoMapTwice([day], eras);
          }
        }
      }
    }
  });

  test("two eras of 1 and 4 maps: every day shows all five, the cap rising for it", () => {
    const eras: EraPlaces[] = [
      { era: "medieval", ids: idsOf("me", 1) },
      { era: "modern", ids: idsOf("mo", 4) },
    ];
    const rng = seeded(16);
    for (let t = 0; t < 200; t++) {
      const day = allErasDay(rng, { eras });
      expectFull([day]);
      expectNoMapTwice([day], eras);
      expect(day.filter((r) => r.era === "medieval")).toHaveLength(1);
    }
  });

  test("under five maps in all, a map repeats only once its era has shown all of its own", () => {
    const eras: EraPlaces[] = [
      { era: "medieval", ids: idsOf("me", 1) },
      { era: "modern", ids: idsOf("mo", 2) },
    ];
    const rng = seeded(17);
    const id = idOf(eras);
    let repeats = 0;
    for (let t = 0; t < 200; t++) {
      const day = allErasDay(rng, { eras });
      expectFull([day]);
      // round by round: an era's map comes again only once every map of that era has come
      const seen = new Map<Era, Set<string>>();
      for (const [k, r] of day.entries()) {
        // a place of its era's list, naming one of its maps: a place outside it would count as a map of its own
        const ids = eras.find((e) => e.era === r.era)!.ids;
        expect(Number.isInteger(r.place) && r.place >= 0 && r.place < ids.length, `round ${k + 1} of ${show(day)}`).toBe(true);
        const ofEra = seen.get(r.era) ?? new Set<string>();
        if (ofEra.has(id(r))) {
          repeats += 1;
          expect(ofEra.size, `round ${k + 1} of ${show(day)}`).toBe(new Set(eras.find((e) => e.era === r.era)!.ids).size);
        }
        ofEra.add(id(r));
        seen.set(r.era, ofEra);
      }
      // each era takes 2 or 3 rounds (slots of 3), so both of modern's maps and medieval's one are always there
      expect(new Set(day.map(id)).size).toBe(3);
    }
    expect(repeats).toBeGreaterThan(0);
  });

  test("an era grown to 160 places keeps its R of 64: a map shown 64 days ago waits, one shown 65 days ago may come", () => {
    const eras: EraPlaces[] = [{ era: "medieval", ids: idsOf("me", 160) }];
    const around: AroundDay[] = [
      { offset: -historyDays(eras), rounds: range(70).map((p) => ({ era: "medieval", place: p })) },
      { offset: -historyDays(eras) - 1, rounds: range(70).map((p) => ({ era: "medieval", place: 70 + p })) },
    ];
    const rng = seeded(18);
    let open = 0;
    for (let t = 0; t < 300; t++) {
      const day = allErasDay(rng, { eras, around });
      expectFull([day]);
      for (const r of day) {
        expect(r.place, `${r.place}`).toBeGreaterThanOrEqual(70);
        if (r.place < 140) open += 1;
      }
    }
    expect(open).toBeGreaterThan(0);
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
