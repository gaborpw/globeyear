// Tests for principalAtoms, nameRun and polityNameAt: which atom stands for a state, and how long its label has read the same.
import { beforeAll, describe, expect, test } from "vitest";
import type { Atom } from "../src/atoms.ts";
import { heldNameAt, labelOf, nameRun, polityNameAt, principalAtoms } from "../src/names.ts";
import type { Period } from "../src/periods.ts";
import { hasSources, realAtoms, realPeriods } from "../src/real.ts";

const P = (polity: string, start: string, end: string | null, atoms: string[], ruler: string | null = null, name: string = polity, note: string = ""): Period =>
  ({ polity, name, start, end, ruler, atoms, source: "https://a.org", sourceKind: "official", note });
const atom = (id: string, areaKm2: number): Atom => ({ id, name: "", parent: "", areaKm2 });

const run = (ps: Period[], atoms: Atom[], polity: string, date: string) => nameRun(polity, date, ps, principalAtoms(ps, atoms));

test("the principal atom is the earliest one held without a ruler, then the largest", () => {
  const ps = [
    P("den", "1945-01-01", null, ["A0:DNK"], null, "Denmark", "floor;"),
    P("den", "1953-06-05", null, ["A0:GRL"], null, "Greenland"),
    P("mal", "1963-09-16", null, ["A0:AAA", "A0:BBB"]),
  ];
  const atoms = [atom("A0:DNK", 40000), atom("A0:GRL", 2000000), atom("A0:AAA", 50000), atom("A0:BBB", 120000)];
  const principal = principalAtoms(ps, atoms);
  expect(principal.get("den")).toBe("A0:DNK");
  expect(principal.get("mal")).toBe("A0:BBB");
});

test("from a first year, rows that end before it do not choose the principal atom", () => {
  // The Soviet Union's rows of 1939 to 1944 (work item 9b) start before its 1945 floor; a build that starts in 1945 keeps the 1945 choice.
  const ps = [
    P("sov", "1939-11-01", "1941-06-21", ["A1:EAST"], null, "Soviet Union"),
    P("sov", "1944-07-28", "1944-12-31", ["A1:EAST"], null, "Soviet Union"),
    P("sov", "1945-01-01", "1991-12-24", ["A1:BIG", "A1:EAST"], null, "Soviet Union", "floor;"),
  ];
  const atoms = [atom("A1:EAST", 30000), atom("A1:BIG", 3000000)];
  expect(principalAtoms(ps, atoms).get("sov")).toBe("A1:EAST");
  expect(principalAtoms(ps, atoms, 1945).get("sov")).toBe("A1:BIG");
  expect(run(ps, atoms, "sov", "1950-12-31")).toMatchObject({ start: "1944-07-28", fromFloor: false });
  expect(nameRun("sov", "1950-12-31", ps, principalAtoms(ps, atoms, 1945))).toMatchObject({ start: "1945-01-01", fromFloor: true });
});

test("equal start and equal area go to the smaller id", () => {
  const ps = [P("tie", "1950-01-01", null, ["A0:ZZZ", "A0:MMM"])];
  expect(principalAtoms(ps, [atom("A0:ZZZ", 10000), atom("A0:MMM", 10000)]).get("tie")).toBe("A0:MMM");
});

const sur = [
  P("sur", "1945-01-01", "1954-12-28", ["A0:SUR"], "nld", "Suriname"),
  P("sur", "1975-11-25", null, ["A0:SUR"], null, "Suriname"),
  P("nld", "1945-01-01", null, ["A0:NLD"], null, "Netherlands"),
  P("nld", "1954-12-29", "1975-11-24", ["A0:SUR"], null, "Suriname"),
];
const surAtoms = [atom("A0:SUR", 163000), atom("A0:NLD", 41000)];

test("years under a ruler do not make an atom principal", () => {
  const principal = principalAtoms(sur, surAtoms);
  expect(principal.get("sur")).toBe("A0:SUR");
  expect(principal.get("nld")).toBe("A0:NLD");
});

test("a polity that is always ruled has no principal atom", () => {
  const ps = [P("col", "1945-01-01", null, ["A0:COL"], "emp"), P("emp", "1945-01-01", null, ["A0:EMP"])];
  const principal = principalAtoms(ps, [atom("A0:COL", 5000), atom("A0:EMP", 9000)]);
  expect(principal.has("col")).toBe(false);
  expect(principal.get("emp")).toBe("A0:EMP");
});

test("a row naming an atom that is not in the atom list is an error", () => {
  expect(() => principalAtoms([P("a", "1945-01-01", null, ["A0:GHOST"])], [])).toThrow(/A0:GHOST/);
});

const mya = [
  P("mya", "1945-01-01", "1948-01-03", ["A0:MMR"], "gbr", "Burma"),
  P("mya", "1948-01-04", "1989-06-17", ["A0:MMR"], null, "Burma"),
  P("mya", "1989-06-18", null, ["A0:MMR"], null, "Myanmar"),
];
const myaAtoms = [atom("A0:MMR", 676000)];

test("a name run follows renames inside one polity", () => {
  expect(run(mya, myaAtoms, "mya", "1960-12-31")).toEqual({ name: "Burma", start: "1948-01-04", end: "1989-06-17", fromFloor: false, occupied: false });
  expect(run(mya, myaAtoms, "mya", "2000-12-31")).toEqual({ name: "Myanmar", start: "1989-06-18", end: null, fromFloor: false, occupied: false });
  expect(run(mya, myaAtoms, "mya", "1946-12-31")).toBeUndefined();
});

test("a polity with no principal atom has no run", () => {
  expect(run(mya, myaAtoms, "nobody", "1960-12-31")).toBeUndefined();
});

test("two rows with the same name that touch are one run, and a floor start is flagged", () => {
  const ps = [
    P("cze", "1945-01-01", "1968-12-31", ["A0:CZE"], null, "Czechoslovakia", "floor; x"),
    P("cze", "1969-01-01", "1992-12-31", ["A0:CZE"], null, "Czechoslovakia"),
  ];
  expect(run(ps, [atom("A0:CZE", 127000)], "cze", "1980-12-31")).toEqual({ name: "Czechoslovakia", start: "1945-01-01", end: "1992-12-31", fromFloor: true, occupied: false });
});

test("from a first year, a run does not chain back into rows that end before it", () => {
  // Sakha's Soviet rows of 1922 to 1944 (work item 9d-3b) touch its 1945 floor row; a build that starts in 1945 still reads that floor.
  const ps = [
    P("sov", "1922-12-30", "1944-12-31", ["A1:SA"], null, "Soviet Union"),
    P("sov", "1945-01-01", "1991-12-24", ["A1:SA"], null, "Soviet Union", "floor; x"),
  ];
  const atoms = [atom("A1:SA", 3000000)];
  const principal = principalAtoms(ps, atoms, 1945);
  expect(nameRun("sov", "1980-12-31", ps, principal)).toEqual({ name: "Soviet Union", start: "1922-12-30", end: "1991-12-24", fromFloor: false, occupied: false });
  expect(nameRun("sov", "1980-12-31", ps, principal, 1945)).toEqual({ name: "Soviet Union", start: "1945-01-01", end: "1991-12-24", fromFloor: true, occupied: false });
  expect(nameRun("sov", "1930-12-31", ps, principal, 1945)).toBeUndefined();
});

test("a run does not join across a gap of even one day", () => {
  const ps = [P("x", "1950-01-01", "1959-12-30", ["A0:XXX"], null, "X"), P("x", "1960-01-01", null, ["A0:XXX"], null, "X")];
  expect(run(ps, [atom("A0:XXX", 9000)], "x", "1970-12-31")).toEqual({ name: "X", start: "1960-01-01", end: null, fromFloor: false, occupied: false });
});

const egy = [
  P("egy", "1945-01-01", "1958-02-21", ["A0:EGY"], null, "Egypt", "floor;"),
  P("uar", "1958-02-22", "1961-09-27", ["A0:EGY", "A0:SYR"], null, "United Arab Republic"),
  P("egy", "1961-09-28", "1971-09-01", ["A0:EGY"], null, "United Arab Republic"),
  P("egy", "1971-09-02", null, ["A0:EGY"], null, "Egypt"),
  P("syr", "1945-01-01", "1958-02-21", ["A0:SYR"], null, "Syria", "floor;"),
  P("syr", "1961-09-28", null, ["A0:SYR"], null, "Syria"),
];
const egyAtoms = [atom("A0:EGY", 1000000), atom("A0:SYR", 185000)];

test("a run continues through a change of polity when the name stays", () => {
  const uarRun = { name: "United Arab Republic", start: "1958-02-22", end: "1971-09-01", fromFloor: false, occupied: false };
  expect(run(egy, egyAtoms, "egy", "1965-12-31")).toEqual(uarRun);
  expect(run(egy, egyAtoms, "uar", "1960-12-31")).toEqual(uarRun);
  expect(run(egy, egyAtoms, "egy", "1950-12-31")).toEqual({ name: "Egypt", start: "1945-01-01", end: "1958-02-21", fromFloor: true, occupied: false });
});

test("a polity that shares a union's land does not take the union's name on its own atom", () => {
  // the UAR row holds SYR too, but uar's principal atom is EGY, so it is no label row of SYR
  expect(run(egy, egyAtoms, "syr", "1960-12-31")).toBeUndefined();
  expect(run(egy, egyAtoms, "syr", "1970-12-31")).toEqual({ name: "Syria", start: "1961-09-28", end: null, fromFloor: false, occupied: false });
});

test("a territory under the state's polity never joins a run on its own atom", () => {
  // the nld row on A0:SUR ends the day before the sur row starts and has the same name, but it is nld's territory
  expect(run(sur, surAtoms, "sur", "1980-12-31")?.start).toBe("1975-11-25");
});

test("day arithmetic crosses a leap day and a year end", () => {
  const two = (end1: string, start2: string) => [P("x", "1990-01-01", end1, ["A0:XXX"], null, "X"), P("x", start2, null, ["A0:XXX"], null, "X")];
  const atoms = [atom("A0:XXX", 9000)];
  expect(run(two("2000-02-28", "2000-02-29"), atoms, "x", "2010-12-31")?.start).toBe("1990-01-01");
  expect(run(two("1999-12-31", "2000-01-01"), atoms, "x", "2010-12-31")?.start).toBe("1990-01-01");
  expect(run(two("2000-02-28", "2000-03-01"), atoms, "x", "2010-12-31")?.start).toBe("2000-03-01");
});

test("polityNameAt falls back to the largest holding, then null", () => {
  const ps = [
    P("p", "1945-01-01", "1959-12-31", ["A0:SML"], null, "Small"),
    P("p", "1960-01-01", null, ["A0:BIG"], null, "Big"),
    P("p", "1960-01-01", null, ["A0:MID"], null, "Mid"),
    P("p", "1960-01-01", null, ["A0:RUL"], "q", "Ruled"),
    P("q", "1945-01-01", null, ["A0:Q"], null, "Q"),
  ];
  const atoms = [atom("A0:SML", 1000), atom("A0:BIG", 90000), atom("A0:MID", 50000), atom("A0:RUL", 900000), atom("A0:Q", 2000)];
  const principal = principalAtoms(ps, atoms);
  expect(principal.get("p")).toBe("A0:SML");
  // principal atom held: its own label
  expect(polityNameAt("p", "1950-12-31", ps, principal, atoms)).toBe("Small");
  // principal atom not held: the largest atom a no-ruler row holds, ignoring the bigger ruled one
  expect(polityNameAt("p", "1970-12-31", ps, principal, atoms)).toBe("Big");
  // nothing held without a ruler on that day
  expect(polityNameAt("p", "1944-12-31", ps, principal, atoms)).toBeNull();
  expect(polityNameAt("ghost", "1970-12-31", ps, principal, atoms)).toBeNull();
});

test("a ruler that is itself ruled is named by the land it holds, and a ruler that holds nothing is still an error", () => {
  const ps = [
    P("uk", "1880-01-01", null, ["A0:GBR"], null, "United Kingdom"),
    P("nz", "1880-01-01", "1907-09-25", ["A0:NZL"], "uk", "New Zealand"),
    P("nz", "1907-09-26", null, ["A0:NZL"], null, "New Zealand"),
    P("niue", "1901-06-11", null, ["A0:NIU"], "nz", "Niue"),
  ];
  const atoms = [atom("A0:GBR", 240000), atom("A0:NZL", 268000), atom("A0:NIU", 260)];
  const principal = principalAtoms(ps, atoms);
  const niue = { polity: "niue", name: "Niue", ruler: "nz", occupied: false };
  expect(polityNameAt("nz", "1901-12-31", ps, principal, atoms)).toBeNull();
  expect(heldNameAt("nz", "1901-12-31", ps, atoms)).toBe("New Zealand");
  expect(labelOf(niue, "1901-12-31", ps, principal, atoms)).toEqual({ name: "Niue", ruler: "New Zealand" });
  expect(labelOf(niue, "1950-12-31", ps, principal, atoms)).toEqual({ name: "Niue", ruler: "New Zealand" });
  expect(() => labelOf({ ...niue, ruler: "ghost" }, "1950-12-31", ps, principal, atoms)).toThrow(/ghost/);
});

describe.skipIf(!hasSources())("the real names", () => {
  // Vitest runs a skipped describe's body to collect tests, so real data is read in beforeAll, never here.
  let atoms: Atom[];
  let periods: Period[];
  let principal: Map<string, string>;
  beforeAll(() => {
    atoms = realAtoms();
    periods = realPeriods();
    principal = principalAtoms(periods, atoms);
  }, 60_000);

  test("principal atoms of states that hold territories", () => {
    expect(principal.size).toBeGreaterThan(0);
    // Denmark and France are split into provinces: Denmark's largest is Midtjylland, not Greenland (a later row of its own). France's earliest
    // rows are now its 1880 floor (work item 9c), so its largest department then, the Gironde, stands for it (French Guiana was a colony to
    // 1946); since the seam fix (Peter, 9 December 2026) French Guiana joins France only on 19 March 1946, so the 1945 floor row's largest atom
    // is the Gironde too (compile.ts and clues.ts pass their first year).
    expect(principal.get("denmark")).toBe("A1:DNK:DK-82");
    expect(principal.get("netherlands")).toBe("A0:NLD");
    expect(principal.get("france")).toBe("A1:FRA:FR-33");
    expect(principalAtoms(periods, atoms, 1945).get("france")).toBe("A1:FRA:FR-33");
    // China's earliest rows are now its own 1880 floor (work item 11), whose largest atom, Xinjiang, stands for it, as on the 1945 maps,
    // which read their names from 1945 on.
    expect(principal.get("china")).toBe("A1:CHN:CN-XJ");
    expect(principalAtoms(periods, atoms, 1945).get("china")).toBe("A1:CHN:CN-XJ");
    // The Soviet Union's earliest rows are those of its founding on 30 December 1922, whose largest atom is now Sakha (work item 9d-3b), as on
    // the 1945 maps, which read their names from 1945 on (compile.ts and clues.ts pass their first year).
    expect(principal.get("ussr")).toBe("A1:RUS:RU-SA");
    expect(principalAtoms(periods, atoms, 1945).get("ussr")).toBe("A1:RUS:RU-SA");
    expect(principal.get("egypt")).toBe("A0:EGY");
    expect(principal.get("uar")).toBe("A0:EGY");
    expect(principal.get("suriname")).toBe("A0:SUR");
  });

  test("real name runs", () => {
    expect(nameRun("dr-congo", "1980-12-31", periods, principal)).toEqual({ name: "Zaire", start: "1971-10-28", end: "1997-05-16", fromFloor: false, occupied: false });
    expect(nameRun("myanmar", "1960-12-31", periods, principal)).toEqual({ name: "Burma", start: "1948-01-04", end: "1989-06-17", fromFloor: false, occupied: false });
    expect(nameRun("egypt", "1965-12-31", periods, principal)).toEqual({ name: "United Arab Republic", start: "1958-02-22", end: "1971-09-01", fromFloor: false, occupied: false });
    const cze = nameRun("czechoslovakia", "1980-12-31", periods, principal);
    expect(cze).toMatchObject({ start: "1945-01-01", end: "1992-12-31", fromFloor: true, occupied: false });
  }, 60_000);
});

describe("occupied land keeps its own name", () => {
  const atoms = [atom("A0:JPN", 378000), atom("A0:USA", 9000000), atom("A0:DEU", 357000), atom("A0:MHL", 200)];
  const jpn = [
    P("japan", "1945-01-01", "1945-09-01", ["A0:JPN"], null, "Japan", "floor;"),
    P("japan", "1945-09-02", "1952-04-27", ["A0:JPN"], "allies", "Japan", "occupied; x"),
    P("japan", "1952-04-28", null, ["A0:JPN"], null, "Japan"),
    P("mhl", "1945-01-01", "1947-07-17", ["A0:MHL"], "japan", "South Seas Mandate", "floor;"),
  ];
  const deu = [
    P("germany", "1880-01-01", "1945-05-07", ["A0:DEU"], null, "Germany", "floor;"),
    P("germany-occupied", "1945-05-08", "1949-05-22", ["A0:DEU"], "allies", "Germany", "occupied; x"),
    P("germany-west", "1949-05-23", null, ["A0:DEU"], null, "West Germany"),
  ];

  test("an occupied row counts as the state's own label, so an occupied ruler still has its name", () => {
    const principal = principalAtoms(jpn, atoms);
    expect(principal.get("japan")).toBe("A0:JPN");
    expect(polityNameAt("japan", "1946-12-31", jpn, principal, atoms)).toBe("Japan");
  });

  test("a run goes on through its own occupation, and says it is occupied only when all of it is", () => {
    expect(run(jpn, atoms, "japan", "1950-12-31")).toEqual({ name: "Japan", start: "1945-01-01", end: null, fromFloor: true, occupied: false });
    expect(run(deu, atoms, "germany-occupied", "1947-12-31")).toEqual({ name: "Germany", start: "1945-05-08", end: "1949-05-22", fromFloor: false, occupied: true });
  });

  test("a run does not join another polity's row across an occupation", () => {
    expect(run(deu, atoms, "germany", "1940-12-31")).toMatchObject({ start: "1880-01-01", end: "1945-05-07" });
  });

  test("the Allied Powers are named though they hold no land", () => {
    expect(polityNameAt("allies", "1947-12-31", deu, principalAtoms(deu, atoms), atoms)).toBe("Allied Powers");
  });
});
