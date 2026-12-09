// Tests for the seam at 1945 (src/seam.ts): every atom held on every day from 31 December 1944 to 31 December 1945, and the 1944 to 1945 changes.
import { describe, expect, test } from "vitest";
import type { Atom } from "../src/atoms.ts";
import type { Period } from "../src/periods.ts";
import { hasSources, noStateEntries, realAtoms, realPeriods, unclaimedIds } from "../src/real.ts";
import { noStateOn } from "../src/unclaimed.ts";
import { seamChanges, seamGaps, seamReport } from "../src/seam.ts";

const P = (polity: string, start: string, end: string | null, atoms: string[], ruler: string | null = null, name: string = polity, note = ""): Period =>
  ({ polity, name, start, end, ruler, atoms, source: "https://a.org", sourceKind: "official", note });
const atom = (id: string, areaKm2: number): Atom => ({ id, name: "", parent: "", areaKm2 });
const atoms = [atom("A0:AAA", 100_000), atom("A0:BBB", 50_000), atom("A0:UUU", 10)];

test("a row that starts inside 1945 with no predecessor leaves a gap, named by its first day", () => {
  const periods = [P("a", "1880-01-01", null, ["A0:AAA"]), P("b", "1880-01-01", "1944-12-31", ["A0:BBB"], "a"), P("b", "1945-08-15", null, ["A0:BBB"])];
  expect(seamGaps(periods, atoms, ["A0:UUU"])).toEqual(["1945-01-01 A0:BBB"]);
  periods[1] = { ...periods[1], end: "1945-08-14" };
  expect(seamGaps(periods, atoms, ["A0:UUU"])).toEqual([]);
  expect(seamGaps(periods, atoms, [])).toEqual(["1944-12-31 A0:UUU"]);
  // land with no recorded state is no gap on the days its entry covers
  expect(seamGaps(periods, atoms, [], [{ atoms: ["A0:UUU"], start: "1880-01-01", end: "1944-12-31", why: "x" }])).toEqual(["1945-01-01 A0:UUU"]);
});

test("the changes list each atom whose holder, name or occupied mark differs between the two year ends, and group them biggest first", () => {
  const periods = [
    P("a", "1880-01-01", null, ["A0:AAA"]),
    P("b", "1940-01-01", "1945-05-07", ["A0:BBB"], "a", "Bee", "occupied; x"),
    P("b", "1945-05-08", null, ["A0:BBB"], null, "Bee"),
  ];
  const changes = seamChanges(periods, atoms);
  expect(changes).toEqual([{ atom: "A0:BBB", km2: 50_000, before: 'b/a occupied "Bee"', after: 'b "Bee"' }]);
  expect(seamReport([...changes, { atom: "A0:UUU", km2: 10, before: null, after: 'a "A"' }])).toEqual([
    `${" ".repeat(4)}50000 km2  b/a occupied "Bee" -> b "Bee"  [A0:BBB]`,
    `${" ".repeat(7)}10 km2  (no holder) -> a "A"  [A0:UUU]`,
  ]);
});

describe.skipIf(!hasSources())("the real seam", () => {
  test("every atom has exactly one holder on every day from 31 December 1944 to 31 December 1945", () => {
    expect(seamGaps(realPeriods(), realAtoms(), unclaimedIds(), noStateEntries())).toEqual([]);
  }, 60_000);

  test("every atom the 1945 table holds was held on 31 December 1944 or had no recorded state, and none goes from held to unheld", () => {
    const changes = seamChanges(realPeriods(), realAtoms());
    const none = noStateOn(noStateEntries(), "1944-12-31");
    expect(changes.length).toBeGreaterThan(0);
    expect(changes.filter(c => (c.before === null && !none.has(c.atom)) || c.after === null)).toEqual([]);
  }, 60_000);
});
