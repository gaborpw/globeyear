// Tests for cluesFor: the short "why this map is from these years" lines shown after a guess, and which ones are worth showing.
import { beforeAll, describe, expect, test } from "vitest";
import type { Atom } from "../src/atoms.ts";
import { clueEra, cluesFor } from "../src/clues.ts";
import type { Period } from "../src/periods.ts";
import { hasSources, realAtoms, realPeriods, realPins } from "../src/real.ts";
import type { MapSpan } from "../src/spans.ts";
import { distinctMaps } from "../src/spans.ts";
import { FIRST_YEAR, SEAM_YEAR, lastFullYear } from "../src/years.ts";

const P = (polity: string, start: string, end: string | null, atoms: string[], ruler: string | null = null, name: string = polity, note: string = ""): Period =>
  ({ polity, name, start, end, ruler, atoms, source: "https://a.org", sourceKind: "official", note });
const atom = (id: string, areaKm2: number): Atom => ({ id, name: "", parent: "", areaKm2 });
const era = { firstYear: 1945, lastYear: 2025 };
const span = (startYear: number, endYear: number = startYear): MapSpan => ({ id: "m", startYear, endYear });

test("a state's own years", () => {
  const ps = [P("ddr", "1949-10-07", "1990-10-02", ["A0:DDR"], null, "East Germany")];
  expect(cluesFor(span(1975), ps, [atom("A0:DDR", 100000)], era)[0]).toBe("East Germany (1949 to 1990)");
});

test("a floor start prints until, an open end prints since, and neither prints nothing", () => {
  const cze = [P("cze", "1945-01-01", "1992-12-31", ["A0:CZE"], null, "Czechoslovakia", "floor; x")];
  expect(cluesFor(span(1980), cze, [atom("A0:CZE", 127000)], era)).toEqual(["Czechoslovakia (until 1992)"]);
  const ssd = [P("ssd", "2011-07-09", null, ["A0:SSD"], null, "South Sudan")];
  expect(cluesFor(span(2015), ssd, [atom("A0:SSD", 619000)], era)).toEqual(["South Sudan (since 2011)"]);
  const fra = [P("fra", "1945-01-01", null, ["A0:FRA"], null, "France", "floor;")];
  expect(cluesFor(span(1980), fra, [atom("A0:FRA", 550000)], era)).toEqual([]);
});

test("a state that ended during a year is not on that year's map", () => {
  const ussr = [P("ussr", "1945-01-01", "1991-12-24", ["A0:SUN"], null, "Soviet Union", "floor;")];
  const atoms = [atom("A0:SUN", 8000000)];
  expect(cluesFor(span(1991), ussr, atoms, era)).toEqual([]);
  expect(cluesFor(span(1990), ussr, atoms, era)).toEqual(["Soviet Union (until 1991)"]);
  const cze = [P("cze", "1945-01-01", "1992-12-31", ["A0:CZE"], null, "Czechoslovakia", "floor;")];
  expect(cluesFor(span(1992), cze, [atom("A0:CZE", 127000)], era)).toEqual(["Czechoslovakia (until 1992)"]);
});

const mya = [
  P("mya", "1945-01-01", "1948-01-03", ["A0:MMR"], "gbr", "Burma"),
  P("mya", "1948-01-04", "1989-06-17", ["A0:MMR"], null, "Burma"),
  P("mya", "1989-06-18", null, ["A0:MMR"], null, "Myanmar"),
];
const myaAtoms = [atom("A0:MMR", 676000)];

test("a rename bounds the clue", () => {
  expect(cluesFor(span(1960), mya, myaAtoms, era)).toEqual(["Burma (1948 to 1989)"]);
  expect(cluesFor(span(2000), mya, myaAtoms, era)).toEqual(["Myanmar (since 1989)"]);
});

test("colonial years are not a state's years", () => {
  const nga = [P("nga", "1945-01-01", "1960-09-30", ["A0:NGA"], "gbr", "Nigeria"), P("nga", "1960-10-01", null, ["A0:NGA"], null, "Nigeria")];
  const atoms = [atom("A0:NGA", 924000)];
  expect(cluesFor(span(1970), nga, atoms, era)).toEqual(["Nigeria (since 1960)"]);
  expect(cluesFor(span(1950), nga, atoms, era)).toEqual([]);
});

test("a territory under its state's polity is never a clue", () => {
  const den = [
    P("den", "1945-01-01", null, ["A0:DNK"], null, "Denmark", "floor;"),
    P("den", "1953-06-05", null, ["A0:GRL"], null, "Greenland"),
  ];
  const clues = cluesFor(span(2000), den, [atom("A0:DNK", 43000), atom("A0:GRL", 2166000)], era);
  expect(clues.filter(c => c.includes("Greenland"))).toEqual([]);
  expect(clues).toEqual([]);
});

test("land too small to see is never a clue", () => {
  const ps = [P("x", "1949-10-07", "1990-10-02", ["A0:XXX"], null, "X")];
  expect(cluesFor(span(1975), ps, [atom("A0:XXX", 400)], era)).toEqual([]);
  // the same state with visible land does give one, so the empty answer above is the area rule at work
  expect(cluesFor(span(1975), ps, [atom("A0:XXX", 5000)], era)).toEqual(["X (1949 to 1990)"]);
});

test("a label that changes inside the span is not a clue for it", () => {
  expect(cluesFor(span(1985, 1992), mya, myaAtoms, era)).toEqual([]);
});

const four = [
  P("a", "1971-10-28", "1997-05-16", ["A0:AAA"], null, "Zaire"),
  P("b", "1991-12-25", null, ["A0:BBB"], null, "Russia"),
  P("c", "1945-01-01", "1992-12-31", ["A0:CCC"], null, "Czechoslovakia", "floor;"),
  P("d", "1950-01-01", "2020-06-30", ["A0:DDD"], null, "Wide"),
];
const fourAtoms = ["AAA", "BBB", "CCC", "DDD"].map(s => atom(`A0:${s}`, 100000));

test("clues are picked so that together they pin the years", () => {
  expect(cluesFor(span(1992), four, fourAtoms, era)).toEqual(["Zaire (1971 to 1997)", "Russia (since 1991)", "Czechoslovakia (until 1992)"]);
});

test("a clue that narrows nothing is left out", () => {
  expect(cluesFor(span(1992), [four[0], four[3]], fourAtoms, era)).toEqual(["Zaire (1971 to 1997)"]);
});

test("ties go to the larger polity, then the name", () => {
  const same = (nameA: string, areaA: number, nameB: string, areaB: number) => {
    const ps = [P("pa", "1960-01-01", "1999-12-31", ["A0:AAA"], null, nameA), P("pb", "1960-01-01", "1999-12-31", ["A0:BBB"], null, nameB)];
    return cluesFor(span(1980), ps, [atom("A0:AAA", areaA), atom("A0:BBB", areaB)], era);
  };
  // equal brackets: only one is strictly narrower than nothing, so one clue; the larger area wins even against an earlier name
  expect(same("Alpha", 10000, "Zulu", 20000)).toEqual(["Zulu (1960 to 1999)"]);
  expect(same("Zulu", 20000, "Alpha", 10000)).toEqual(["Zulu (1960 to 1999)"]);
  // equal area: the name earlier in plain string order
  expect(same("Zulu", 10000, "Alpha", 10000)).toEqual(["Alpha (1960 to 1999)"]);
  expect(same("Alpha", 10000, "Zulu", 10000)).toEqual(["Alpha (1960 to 1999)"]);
});

test("a state that began and ended in one year prints the year once", () => {
  const ps = [P("x", "1990-05-01", "1990-12-31", ["A0:XXX"], null, "X")];
  expect(cluesFor(span(1990), ps, [atom("A0:XXX", 50000)], era)).toEqual(["X (1990)"]);
});

test("never more than three", () => {
  // Span 1990, era 1945..2025. N is the narrowest (1980..2000). U (1985..2025) cuts only its low side and V (1945..1996) only its high side,
  // so the picks are N, U, V. W1 and W2 are cut-ins that U and V already cover, so nothing is left to narrow after three.
  const rows: Array<[string, string, string | null, string]> = [
    ["n", "1980-01-01", "2000-12-31", ""],
    ["u", "1985-01-01", null, ""],
    ["v", "1945-01-01", "1996-12-31", "floor;"],
    ["w1", "1983-01-01", null, ""],
    ["w2", "1945-01-01", "1998-12-31", "floor;"],
  ];
  const ps = rows.map(([n, s, e, note], i) => P(n, s, e, [`A0:S${i}`], null, n.toUpperCase(), note));
  const atoms = rows.map((_, i) => atom(`A0:S${i}`, 50000));
  expect(cluesFor(span(1990), ps, atoms, era)).toEqual(["N (1980 to 2000)", "U (since 1985)", "V (until 1996)"]);
});

describe.skipIf(!hasSources())("the real clues", () => {
  // Vitest runs a skipped describe's body to collect tests, so real data is read in beforeAll, never here.
  let spans: MapSpan[];
  let clues: string[][];
  beforeAll(() => {
    const atoms = realAtoms();
    const periods = realPeriods();
    spans = distinctMaps(periods, atoms, FIRST_YEAR, lastFullYear(), realPins());
    clues = spans.map(s => cluesFor(s, periods, atoms));
  }, 120_000);

  test("every real span has a clue, and every clue is well formed", () => {
    expect(spans.length).toBeGreaterThan(0);
    const without = spans.filter((_, i) => clues[i].length === 0).map(s => `${s.startYear}-${s.endYear}`);
    expect(without).toEqual([]);
    const shape = /^.+ \((occupied, )?(\d{4} to \d{4}|since \d{4}|until \d{4}|\d{4})\)$/;
    clues.forEach(list => {
      expect(list.length).toBeLessThanOrEqual(3);
      list.forEach(c => expect(c).toMatch(shape));
    });
  }, 120_000);

  test("no real clue names a territory held under its state's polity", () => {
    expect(spans.length).toBeGreaterThan(0);
    const territories = ["Greenland", "Faroe Islands", "Hong Kong", "Macau", "Aruba", "Curacao", "Sint Maarten", "Netherlands Antilles", "Guadeloupe", "Saint Pierre and Miquelon"];
    clues.forEach(list => list.forEach(c => territories.forEach(t => expect(c.startsWith(t)).toBe(false))));
    spans.forEach((s, i) => {
      if (s.endYear < 1975) clues[i].forEach(c => expect(c.startsWith("Suriname")).toBe(false));
    });
  }, 120_000);
});

test("an occupation's own years say it was occupied; a state that stays itself through one prints no break", () => {
  const deu = [P("deu-occ", "1945-05-08", "1949-05-22", ["A0:DEU"], "allies", "Germany", "occupied; x")];
  expect(cluesFor(span(1947), deu, [atom("A0:DEU", 357000)], era)).toEqual(["Germany (occupied, 1945 to 1949)"]);
  const aut = [
    P("aut", "1945-04-27", "1955-05-14", ["A0:AUT"], "allies", "Austria", "occupied; x"),
    P("aut", "1955-05-15", null, ["A0:AUT"], null, "Austria"),
  ];
  expect(cluesFor(span(1960), aut, [atom("A0:AUT", 84000)], { firstYear: 1940, lastYear: 2025 })).toEqual(["Austria (since 1945)"]);
});

describe("the 1880 floor and the seam", () => {
  const ussr = [
    P("russia", "1880-01-01", "1917-11-06", ["A0:RUS"], null, "Russia", "floor; x"),
    P("russian-sfsr", "1917-11-07", "1922-12-29", ["A0:RUS"], null, "Russian SFSR"),
    P("ussr", "1922-12-30", "1991-12-25", ["A0:RUS"], null, "Soviet Union"),
  ];
  const fra = [P("france", "1880-01-01", null, ["A0:FRA"], null, "France", "floor; x")];
  const atoms = [atom("A0:RUS", 17_000_000), atom("A0:FRA", 550_000)];
  const early = { firstYear: 1880, lastYear: 2025 };

  test("a state on the 1880 floor prints until, or nothing when it never ends", () => {
    expect(cluesFor(span(1900), [...ussr, ...fra], atoms, early)).toEqual(["Russia (until 1917)"]);
    expect(cluesFor(span(1900), fra, atoms, early)).toEqual([]);
  });

  test("an earlier span reads from 1880, a span of the 1945 table keeps its 1945 era and so its clues", () => {
    expect(clueEra(span(1913, 1914), 2025)).toEqual({ firstYear: FIRST_YEAR, lastYear: 2025 });
    expect(clueEra(span(1945), 2025)).toEqual({ firstYear: SEAM_YEAR, lastYear: 2025 });
    expect(clueEra(span(1960, 1961), 2025)).toEqual({ firstYear: SEAM_YEAR, lastYear: 2025 });
    expect(cluesFor(span(1930), ussr, atoms, clueEra(span(1930), 2025))).toEqual(["Soviet Union (1922 to 1991)"]);
  });
});
