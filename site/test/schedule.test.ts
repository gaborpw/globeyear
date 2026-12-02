// The daily schedule's pure parts (src/server/schedule.ts): the shuffled cycle of maps, the year and the starting view
// of each day. They take a random number generator, so the tests pass a seeded one (test/seeded.ts) and can repeat.
// What touches the database (ensureSchedule) is tested in test/db/schedule.db.test.ts.
import { describe, expect, test } from "vitest";
import type { Catalogue, MapEntry } from "../src/server/catalogue";
import type { Db } from "../src/server/db/client";
import { buildCycle, ensureSchedule, pickView, pickYear, secureRandom } from "../src/server/schedule";
import { seeded } from "./seeded";

const SEEDS = Array.from({ length: 500 }, (_, i) => i + 1);

// The plan's test (Task 5, Step 1), as written there.
test("a cycle uses each id once and never repeats across the join", () => {
  const ids = ["a", "b", "c", "d"]; const rng = seeded(7);
  const one = buildCycle(ids, rng); const two = buildCycle(ids, rng, one.at(-1));
  expect([...one].sort()).toEqual(ids); expect(two[0]).not.toBe(one.at(-1));
});

describe("buildCycle", () => {
  test("uses each id once, for every seed, and starts with any id but the previous last", () => {
    const ids = ["a", "b", "c", "d", "e"];
    const firsts = new Set<string>();
    for (const seed of SEEDS) {
      const cycle = buildCycle(ids, seeded(seed), "c");
      expect([...cycle].sort()).toEqual(ids);
      expect(cycle[0]).not.toBe("c");
      firsts.add(cycle[0]);
    }
    expect([...firsts].sort()).toEqual(["a", "b", "d", "e"]);
  });

  test("never shows a map two days running across many joined cycles", () => {
    const ids = ["a", "b", "c", "d"];
    const rng = seeded(11);
    const days: string[] = [];
    for (let i = 0; i < 200; i++) days.push(...buildCycle(ids, rng, days.at(-1)));
    expect(days).toHaveLength(800);
    days.slice(1).forEach((id, i) => expect(id, `days ${i + 1} and ${i + 2}`).not.toBe(days[i]));
  });

  test("with two ids, the first is always the one that was not last", () => {
    for (const seed of SEEDS) {
      expect(buildCycle(["a", "b"], seeded(seed), "a")).toEqual(["b", "a"]);
      expect(buildCycle(["a", "b"], seeded(seed), "b")).toEqual(["a", "b"]);
    }
  });

  test("with one id, the same map comes back every day, as it must", () => {
    expect(buildCycle(["a"], seeded(1))).toEqual(["a"]);
    expect(buildCycle(["a"], seeded(1), "a")).toEqual(["a"]);
  });

  test("a previous last that is no longer in the catalogue changes nothing", () => {
    for (const seed of SEEDS.slice(0, 50)) {
      expect(buildCycle(["a", "b", "c"], seeded(seed), "gone")).toEqual(buildCycle(["a", "b", "c"], seeded(seed)));
    }
  });

  test("every order that starts with an allowed id comes out, and only those", () => {
    // The 4 orders of a, b, c that do not start with a are equally allowed; each should turn up.
    const seen = new Map<string, number>();
    for (let seed = 1; seed <= 4000; seed++) {
      const key = buildCycle(["a", "b", "c"], seeded(seed), "a").join("");
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    expect([...seen.keys()].sort()).toEqual(["bac", "bca", "cab", "cba"]);
    // Roughly even: 1000 each expected; a wide margin, so only a lopsided shuffle fails.
    for (const [key, count] of seen) expect(count, key).toBeGreaterThan(850);
  });

  test("does not change the array it is given", () => {
    const ids = Object.freeze(["a", "b", "c", "d"]) as string[];
    const cycle = buildCycle(ids, seeded(3), "a");
    expect(ids).toEqual(["a", "b", "c", "d"]);
    expect(cycle).not.toBe(ids);
  });

  test("an empty list gives an empty cycle", () => {
    expect(buildCycle([], seeded(1), "a")).toEqual([]);
  });

  test("refuses a list with an id twice, since a cycle shows each map once", () => {
    expect(() => buildCycle(["a", "b", "a"], seeded(1))).toThrow();
  });

  test("refuses a generator that gives a number outside [0, 1)", () => {
    for (const bad of [1, -0.1, Number.NaN, 2]) expect(() => buildCycle(["a", "b"], () => bad)).toThrow();
  });
});

const entry = (startYear: number, endYear: number): MapEntry => ({ id: "m0f3a5c7e9b1d", startYear, endYear, clues: [] });

describe("pickYear", () => {
  test("only ever returns a year inside one of the spans", () => {
    const entries = [entry(1950, 1952), entry(1970, 1971), entry(1999, 1999)];
    const inside = (y: number) => entries.some((e) => e.startYear <= y && y <= e.endYear);
    for (const seed of SEEDS) {
      const rng = seeded(seed);
      for (let i = 0; i < 10; i++) {
        const year = pickYear(entries, rng);
        expect(Number.isInteger(year)).toBe(true);
        expect(inside(year), String(year)).toBe(true);
      }
    }
  });

  test("comes to every year of the spans, each about as often", () => {
    const entries = [entry(1950, 1952), entry(1970, 1971), entry(1999, 1999)];
    const counts = new Map<number, number>();
    const rng = seeded(5);
    for (let i = 0; i < 6000; i++) {
      const year = pickYear(entries, rng);
      counts.set(year, (counts.get(year) ?? 0) + 1);
    }
    expect([...counts.keys()].sort()).toEqual([1950, 1951, 1952, 1970, 1971, 1999]);
    // Uniform over the six years, not over the three spans: 1000 each expected, so 1999 is not picked a third of the time.
    for (const [year, count] of counts) expect(count, String(year)).toBeGreaterThan(850);
    for (const [year, count] of counts) expect(count, String(year)).toBeLessThan(1150);
  });

  test("a one-year span gives that year", () => {
    for (const seed of SEEDS.slice(0, 20)) expect(pickYear([entry(1961, 1961)], seeded(seed))).toBe(1961);
  });

  test("reaches both ends of a span", () => {
    expect(pickYear([entry(1950, 1959)], () => 0)).toBe(1950);
    expect(pickYear([entry(1950, 1959)], () => 0.999999999)).toBe(1959);
  });

  test("refuses no spans at all", () => {
    expect(() => pickYear([], seeded(1))).toThrow();
  });
});

describe("pickView", () => {
  const onGrid = (v: number) => v === Math.round(v * 100) / 100;

  test("stays inside lon -180 to 180 (180 itself left out, it is -180) and lat -50 to 60, in hundredths of a degree", () => {
    for (const seed of SEEDS) {
      const rng = seeded(seed);
      for (let i = 0; i < 20; i++) {
        const { lon, lat } = pickView(rng);
        expect(lon).toBeGreaterThanOrEqual(-180);
        expect(lon).toBeLessThan(180);
        expect(lat).toBeGreaterThanOrEqual(-50);
        expect(lat).toBeLessThanOrEqual(60);
        expect(onGrid(lon) && onGrid(lat), `${lon} ${lat}`).toBe(true);
      }
    }
  });

  test("reaches the ends of both ranges", () => {
    expect(pickView(() => 0)).toEqual({ lon: -180, lat: -50 });
    expect(pickView(() => 0.9999999999)).toEqual({ lon: 179.99, lat: 60 });
  });

  test("spreads over the whole globe", () => {
    const rng = seeded(9);
    const views = Array.from({ length: 2000 }, () => pickView(rng));
    expect(Math.min(...views.map((v) => v.lon))).toBeLessThan(-170);
    expect(Math.max(...views.map((v) => v.lon))).toBeGreaterThan(170);
    expect(Math.min(...views.map((v) => v.lat))).toBeLessThan(-45);
    expect(Math.max(...views.map((v) => v.lat))).toBeGreaterThan(55);
  });
});

describe("secureRandom", () => {
  test("gives numbers in [0, 1) that differ", () => {
    const values = Array.from({ length: 1000 }, () => secureRandom());
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(new Set(values).size).toBeGreaterThan(990);
  });
});

describe("ensureSchedule, before it reaches the database", () => {
  // A database that fails the test if anything uses it: these calls must be refused first.
  const untouchable = new Proxy({}, { get: () => { throw new Error("the database was used"); } }) as Db;
  const catalogue: Catalogue = { era: "modern", firstYear: 1945, lastYear: 1950, maps: [entry(1945, 1950)] };

  test("refuses a day number that is not a whole number from 1", async () => {
    for (const upTo of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(ensureSchedule(upTo, { db: untouchable, catalogue }), String(upTo)).rejects.toThrow(/whole number/);
    }
  });

  test("refuses a catalogue with no maps", async () => {
    const empty: Catalogue = { ...catalogue, maps: [] };
    await expect(ensureSchedule(1, { db: untouchable, catalogue: empty })).rejects.toThrow(/no maps/);
  });
});
