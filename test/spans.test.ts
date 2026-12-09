// Tests for distinctMaps and fingerprint: which runs of years look the same on a globe, and which changes are too small to split one.
import { beforeAll, describe, expect, test } from "vitest";
import type { Atom } from "../src/atoms.ts";
import type { Period } from "../src/periods.ts";
import { readFileSync } from "node:fs";
import { hasSources, realAtoms, realPeriods, realPins } from "../src/real.ts";
import type { MapSpan } from "../src/spans.ts";
import { MIN_VISIBLE_KM2, distinctMaps, fingerprint, unitOf } from "../src/spans.ts";
import { FIRST_YEAR, lastFullYear } from "../src/years.ts";
import type { Holder } from "../src/world.ts";
import { worldAt } from "../src/world.ts";

const P = (polity: string, start: string, end: string | null, atoms: string[], ruler: string | null = null, name: string = polity): Period =>
  ({ polity, name, start, end, ruler, atoms, source: "https://a.org", sourceKind: "official", note: "" });
const atom = (id: string, areaKm2: number): Atom => ({ id, name: "", parent: "", areaKm2 });

test("a rename does not start a new map", () => {
  const ps = [P("ceylon", "1945-01-01", "1971-12-31", ["A0:X"], null, "Ceylon"), P("ceylon", "1972-01-01", null, ["A0:X"], null, "Sri Lanka")];
  const spans = distinctMaps(ps, [atom("A0:X", 65000)], 1965, 1980);
  expect(spans).toHaveLength(1);
  expect(spans[0]).toMatchObject({ startYear: 1965, endYear: 1980 });
});

test("independence of a large colony starts a new map, split at the year of change", () => {
  const ps = [P("colony", "1945-01-01", "1959-12-31", ["A0:X"], "empire"), P("colony", "1960-01-01", null, ["A0:X"])];
  const spans = distinctMaps(ps, [atom("A0:X", 900000)], 1955, 1965);
  expect(spans.map(s => [s.startYear, s.endYear])).toEqual([[1955, 1959], [1960, 1965]]);
  expect(spans[0].id).not.toBe(spans[1].id);
});

test("independence of a tiny island does not", () => {
  const ps = [P("isle", "1945-01-01", "1959-12-31", ["A0:X"], "empire"), P("isle", "1960-01-01", null, ["A0:X"])];
  const spans = distinctMaps(ps, [atom("A0:X", 400)], 1955, 1965);
  expect(spans).toHaveLength(1);
  expect(spans[0]).toMatchObject({ startYear: 1955, endYear: 1965 });
});

test("spans are contiguous and cover from..to", () => {
  const ps = [P("a", "1945-01-01", "1949-12-31", ["A0:X"]), P("b", "1950-01-01", "1954-12-31", ["A0:X"]), P("c", "1955-01-01", null, ["A0:X"])];
  const spans = distinctMaps(ps, [atom("A0:X", 900000)], 1945, 1960);
  expect(spans).toHaveLength(3);
  expect(spans[0].startYear).toBe(1945);
  expect(spans.at(-1)!.endYear).toBe(1960);
  spans.slice(1).forEach((s, i) => expect(s.startYear).toBe(spans[i].endYear + 1));
});

test("a map that returns after a change gets its own span with the same id", () => {
  const ps = [P("a", "1945-01-01", "1950-12-31", ["A0:X"]), P("b", "1951-01-01", "1955-12-31", ["A0:X"]), P("a", "1956-01-01", null, ["A0:X"])];
  const spans = distinctMaps(ps, [atom("A0:X", 900000)], 1948, 1958);
  expect(spans.map(s => [s.startYear, s.endYear])).toEqual([[1948, 1950], [1951, 1955], [1956, 1958]]);
  expect(spans[0].id).toBe(spans[2].id);
  expect(spans[0].id).not.toBe(spans[1].id);
});

test("the fingerprint text is exactly atom=polity|ruler, sorted, joined by ;", () => {
  const atoms = [atom("A0:AAA", 5000), atom("A0:BBB", 5000)];
  const world = new Map<string, Holder>([
    ["A0:BBB", { polity: "bland", name: "Bland", ruler: "aland", occupied: false }],
    ["A0:AAA", { polity: "aland", name: "Aland", ruler: null, occupied: false }],
  ]);
  expect(fingerprint(world, atoms)).toBe("A0:AAA=aland|;A0:BBB=bland|aland");
});

test("the id is m plus 12 hex characters", () => {
  const spans = distinctMaps([P("a", "1945-01-01", null, ["A0:X"])], [atom("A0:X", 5000)], 1950, 1951);
  expect(spans[0].id).toMatch(/^m[0-9a-f]{12}$/);
});

test("an atom under the threshold is left out whoever holds it", () => {
  // the first list moves the small atom to a differently named polity; `same` below moves it to the one that already holds the big atom
  const ps = [
    P("aland", "1945-01-01", null, ["A0:AAA"]),
    P("sss", "1945-01-01", "1996-12-31", ["A0:SSS"], "bland"),
    P("aland2", "1997-01-01", null, ["A0:SSS"]),
  ];
  // the small atom moves to a polity that already holds visible land, which is the Hong Kong shape
  const same = [P("aland", "1945-01-01", null, ["A0:AAA"]), P("sss", "1945-01-01", "1996-12-31", ["A0:SSS"], "bland"), P("aland", "1997-01-01", null, ["A0:SSS"])];
  const atoms = [atom("A0:AAA", 900000), atom("A0:SSS", 1100)];
  expect(distinctMaps(same, atoms, 1990, 2000)).toHaveLength(1);
  expect(distinctMaps(ps, atoms, 1990, 2000)).toHaveLength(1);
});

test("an atom exactly at the threshold counts", () => {
  expect(MIN_VISIBLE_KM2).toBe(3000);
  const ps = [P("old", "1945-01-01", "1959-12-31", ["A0:X"]), P("new", "1960-01-01", null, ["A0:X"])];
  const spans = distinctMaps(ps, [atom("A0:X", 3000)], 1955, 1965);
  expect(spans.map(s => [s.startYear, s.endYear])).toEqual([[1955, 1959], [1960, 1965]]);
});

test("a change of ruler on visible land starts a new map", () => {
  const ps = [P("p", "1945-01-01", "1959-12-31", ["A0:X"], "aland"), P("p", "1960-01-01", null, ["A0:X"], "bland")];
  const spans = distinctMaps(ps, [atom("A0:X", 900000)], 1955, 1965);
  expect(spans.map(s => [s.startYear, s.endYear])).toEqual([[1955, 1959], [1960, 1965]]);
});

test("an atom in the world that is not in the atom list is an error", () => {
  const ps = [P("a", "1945-01-01", null, ["A0:GHOST"])];
  expect(() => distinctMaps(ps, [], 1950, 1950)).toThrow(/A0:GHOST/);
  expect(() => fingerprint(worldAt(ps, "1950-12-31"), [])).toThrow(/A0:GHOST/);
});

test("from after to is an error", () => {
  expect(() => distinctMaps([], [], 1960, 1950)).toThrow(/from/);
});

describe.skipIf(!hasSources())("the real spans", () => {
  // Vitest runs a skipped describe's body to collect tests, so real data is read in beforeAll, never here.
  let atoms: Atom[];
  let periods: Period[];
  let spans: MapSpan[];
  beforeAll(() => {
    atoms = realAtoms();
    periods = realPeriods();
    spans = distinctMaps(periods, atoms, FIRST_YEAR, lastFullYear(), realPins());
  }, 60_000);

  test("the real spans are contiguous from 1945 to the last full year", () => {
    expect(spans.length).toBeGreaterThan(1);
    expect(spans[0].startYear).toBe(FIRST_YEAR);
    expect(spans.at(-1)!.endYear).toBe(lastFullYear());
    spans.forEach(s => expect(s.startYear).toBeLessThanOrEqual(s.endYear));
    spans.slice(1).forEach((s, i) => expect(s.startYear).toBe(spans[i].endYear + 1));
  }, 60_000);

  test("big changes start a map and unseen ones do not", () => {
    const starts = spans.map(s => s.startYear);
    expect(starts).toEqual(expect.arrayContaining([1990, 1991, 2011, 2014]));
    expect(starts).not.toContain(1997); // Hong Kong's handover: 1,100 km2
    expect(spans.at(-1)).toMatchObject({ startYear: 2014, endYear: lastFullYear() });
  }, 60_000);

  test("no polity is made only of atoms under the threshold that together reach it", () => {
    // Guards the per-atom rule: if this ever fails, the rule needs a decision, not a tweak to the test.
    const area = new Map(atoms.map(a => [a.id, a.areaKm2]));
    const offending: string[] = [];
    let polityYears = 0;
    for (let year = FIRST_YEAR; year <= lastFullYear(); year++) {
      const byPolity = new Map<string, { total: number; biggest: number }>();
      for (const [id, holder] of worldAt(periods, `${year}-12-31`)) {
        const a = area.get(id)!;
        const t = byPolity.get(holder.polity) ?? { total: 0, biggest: 0 };
        byPolity.set(holder.polity, { total: t.total + a, biggest: Math.max(t.biggest, a) });
      }
      for (const [polity, t] of byPolity) {
        polityYears++;
        if (t.total >= MIN_VISIBLE_KM2 && t.biggest < MIN_VISIBLE_KM2) offending.push(`${year} ${polity}`);
      }
    }
    expect(polityYears).toBeGreaterThan(0);
    expect(offending).toEqual([]);
  }, 60_000);
});

describe("pinned atoms keep map ids when an atom is cut into pieces", () => {
  // A0:BIG (900,000 km2) and A0:SML (2,000 km2) were the atoms of the release; BIG is later cut into two provinces.
  const pins = { visible: ["A0:BIG"], hidden: ["A0:SML"] };
  const whole = [atom("A0:BIG", 900000), atom("A0:SML", 2000)];
  const cut = [atom("A1:BIG:B-1", 500000), atom("A1:BIG:B-2", 400000), atom("A0:SML", 2000)];
  const world = (entries: Array<[string, string, string | null]>) =>
    new Map<string, Holder>(entries.map(([id, polity, ruler]) => [id, { polity, name: polity, ruler, occupied: false }]));

  test("pieces with one holder read as the whole pinned atom", () => {
    const before = fingerprint(world([["A0:BIG", "a", null], ["A0:SML", "b", null]]), whole, pins);
    const after = fingerprint(world([["A1:BIG:B-1", "a", null], ["A1:BIG:B-2", "a", null], ["A0:SML", "b", null]]), cut, pins);
    expect(after).toBe(before);
    expect(after).toBe("A0:BIG=a|");
  });

  test("the text with pins is the text without them while nothing is cut", () => {
    const w = world([["A0:BIG", "a", "c"], ["A0:SML", "b", null]]);
    expect(fingerprint(w, whole, pins)).toBe(fingerprint(w, whole));
  });

  test("pieces with different holders are listed one by one, each by its own size", () => {
    const small = [atom("A1:BIG:B-1", 898000), atom("A1:BIG:B-2", 2000), atom("A0:SML", 2000)];
    expect(fingerprint(world([["A1:BIG:B-1", "a", null], ["A1:BIG:B-2", "x", null], ["A0:SML", "b", null]]), cut, pins))
      .toBe("A1:BIG:B-1=a|;A1:BIG:B-2=x|");
    expect(fingerprint(world([["A1:BIG:B-1", "a", null], ["A1:BIG:B-2", "x", null], ["A0:SML", "b", null]]), small, pins))
      .toBe("A1:BIG:B-1=a|");
  });

  test("a pinned atom's visibility comes from the pin, not from the pieces' measured area", () => {
    const shrunk = [atom("A1:BIG:B-1", 1000), atom("A1:BIG:B-2", 1000), atom("A0:SML", 9000)];
    expect(fingerprint(world([["A1:BIG:B-1", "a", null], ["A1:BIG:B-2", "a", null], ["A0:SML", "b", null]]), shrunk, pins)).toBe("A0:BIG=a|");
  });

  test("a cut piece names its pinned atom before a tilde", () => {
    const pieces = [atom("A0:BIG~1", 450000), atom("A0:BIG~2", 450000), atom("A0:SML", 2000)];
    expect(fingerprint(world([["A0:BIG~1", "a", null], ["A0:BIG~2", "a", null]]), pieces, pins)).toBe("A0:BIG=a|");
  });

  test("an atom that is in no pin and no pinned country stands for itself, by its own area", () => {
    const extra = [...whole, atom("A0:NEW", 5000)];
    expect(fingerprint(world([["A0:BIG", "a", null], ["A0:NEW", "n", null]]), extra, pins)).toBe("A0:BIG=a|;A0:NEW=n|");
  });
});

describe.skipIf(!hasSources())("the release's map ids", () => {
  test("1945 to 2025 gives exactly the 46 spans of data release v0.1.0, with the ids of v0.1.0 except where the world changed since", () => {
    const fixture = JSON.parse(readFileSync(new URL("./fixtures/v0.1.0-spans.json", import.meta.url), "utf8"));
    expect(fixture.spans).toHaveLength(46);
    // The maps of 1945 to 1954 changed holder when the Allied occupations got their occupier as ruler (Peter, 3 December 2026): Germany to
    // 1948, Japan to 1951, Korea to 1947 and Austria to 1954. Every year is still its own span; only these ids moved.
    const occupations: Record<number, [string, string]> = {
      // 1945 and 1946 moved again when the seam was fixed (Peter, 9 December 2026): Libya, Eritrea and Italian Somaliland stay British-occupied
      // and the Marshall Islands United States-occupied to 1947, and French Guiana is a colony until March 1946
      1945: ["m215f3157fab6", "m0c4b4ebb9fc9"],
      1946: ["m6b014de973ac", "m4bdfe4625842"],
      1947: ["mf98b51964af7", "mddb0ff31f1d7"],
      1948: ["m271e424183b2", "mf44c115bf658"],
      1949: ["m8beb970758df", "m0b09736e01a6"],
      1950: ["m8f053e4b08a9", "m92e4987ae443"],
      1951: ["mbea9b43c0403", "m4ffbbb7a7f63"],
      1952: ["m112a70c4902f", "mb2c2f57162bf"],
      1953: ["m72ce7ff72537", "m6b5286628058"],
      1954: ["mec1246e7460a", "m10833bc6d5f0"],
    };
    const expected = (fixture.spans as MapSpan[]).map(s => {
      const moved = occupations[s.startYear];
      if (!moved) return s;
      expect(s).toEqual({ id: moved[0], startYear: s.startYear, endYear: s.startYear });
      return { ...s, id: moved[1] };
    });
    expect(distinctMaps(realPeriods(), realAtoms(), 1945, 2025, realPins())).toEqual(expected);
  }, 60_000);

  test("every pinned atom is still drawn, whole or in pieces that name it", () => {
    const pins = realPins();
    // An empty or truncated inventory would pass the checks below, so its size is pinned first.
    expect(pins.visible).toHaveLength(464);
    expect(pins.hidden).toHaveLength(125);
    const units = new Set(realAtoms().map(a => unitOf(a.id, pins)));
    expect([...pins.visible, ...pins.hidden].filter(id => !units.has(id))).toEqual([]);
    expect(new Set([...pins.visible, ...pins.hidden]).size).toBe(pins.visible.length + pins.hidden.length);
  });
});
