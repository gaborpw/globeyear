// Tests for worldAt and checkCoverage: who holds each atom on a date, and the every-atom-held-once check at each year end.
import { describe, expect, test } from "vitest";
import type { Period } from "../src/periods.ts";
import type { Problem } from "../src/world.ts";
import { worldAt, checkCoverage, describeProblems } from "../src/world.ts";

const P = (polity: string, start: string, end: string | null, atoms: string[], ruler: string | null = null): Period =>
  ({ polity, name: polity, start, end, ruler, atoms, source: "https://a.org", sourceKind: "official", note: "" });
const A = (...ids: string[]) => ids.map(id => ({ id, name: "", parent: "", areaKm2: 1 }));

test("a change on 31 December counts for that year; on 1 January for the next", () => {
  const ps = [P("old", "1945-01-01", "1960-12-30", ["A0:X"]), P("new", "1960-12-31", null, ["A0:X"])];
  expect(worldAt(ps, "1960-12-31").get("A0:X")!.polity).toBe("new");
  const qs = [P("old", "1945-01-01", "1960-12-31", ["A0:X"]), P("new", "1961-01-01", null, ["A0:X"])];
  expect(worldAt(qs, "1960-12-31").get("A0:X")!.polity).toBe("old");
});
test("a polity may stop and start again", () => {
  const ps = [P("syria", "1946-04-17", "1958-02-21", ["A0:SYR"]), P("uar", "1958-02-22", "1961-09-27", ["A0:SYR"]), P("syria", "1961-09-28", null, ["A0:SYR"])];
  expect(checkCoverage(ps, [{ id: "A0:SYR", name: "", parent: "SYR", areaKm2: 1 }], [], 1946, 1970)).toEqual([]);
  expect(worldAt(ps, "1959-12-31").get("A0:SYR")!.polity).toBe("uar");
});
test("reports gaps and double claims, but not listed unclaimed land", () => {
  const atoms = ["A0:X", "A0:Y", "A0:ATA"].map(id => ({ id, name: "", parent: "", areaKm2: 1 }));
  const ps = [P("a", "1945-01-01", null, ["A0:X"]), P("b", "1950-01-01", null, ["A0:X"])];
  const got = checkCoverage(ps, atoms, ["A0:ATA"], 1949, 1950);
  expect(got).toContainEqual({ year: 1950, atom: "A0:X", kind: "claimed-twice", polities: ["a", "b"] });
  expect(got.filter(p => p.atom === "A0:Y").map(p => p.kind)).toEqual(["unclaimed", "unclaimed"]);
  expect(got.some(p => p.atom === "A0:ATA")).toBe(false);
});
test("a period naming an atom that does not exist is a problem", () => {
  expect(() => checkCoverage([P("a", "1945-01-01", null, ["A0:NOPE"])], [], [], 1945, 1945)).toThrow(/unknown atom A0:NOPE/);
});

test("both ends are inclusive and the holder carries name and ruler", () => {
  const ps = [P("nga", "1950-01-01", "1950-06-30", ["A0:X"], "united-kingdom")];
  expect(worldAt(ps, "1950-01-01").get("A0:X")).toEqual({ polity: "nga", name: "nga", ruler: "united-kingdom", occupied: false });
  expect(worldAt(ps, "1950-06-30").has("A0:X")).toBe(true);
  expect(worldAt(ps, "1950-07-01").has("A0:X")).toBe(false);
  expect(worldAt(ps, "1949-12-31").has("A0:X")).toBe(false);
});
test("worldAt throws when two periods claim an atom", () => {
  const ps = [P("b", "1945-01-01", null, ["A0:X"]), P("a", "1945-01-01", null, ["A0:X"])];
  expect(() => worldAt(ps, "1950-01-01")).toThrow("claimed twice: A0:X on 1950-01-01 by a, b");
});
test("checkCoverage names the first unknown atom in sorted order, and unknown unclaimed ids", () => {
  const ps = [P("a", "1945-01-01", null, ["A0:ZZ", "A0:BB"])];
  expect(() => checkCoverage(ps, A("A0:X"), [], 1945, 1945)).toThrow("unknown atom A0:BB");
  expect(() => checkCoverage([], A("A0:X"), ["A0:NOPE"], 1945, 1945)).toThrow("unknown atom A0:NOPE");
});
test("an atom listed as unclaimed that a period claims throws", () => {
  const ps = [P("a", "2000-01-01", null, ["A0:ATA"])];
  expect(() => checkCoverage(ps, A("A0:ATA"), ["A0:ATA"], 1945, 1946)).toThrow("unclaimed atom A0:ATA is claimed by a");
});
test("problems are sorted by year, then atom; from > to is empty", () => {
  const got = checkCoverage([], A("A0:B", "A0:A"), [], 1950, 1951);
  expect(got.map(p => `${p.year} ${p.atom}`)).toEqual(["1950 A0:A", "1950 A0:B", "1951 A0:A", "1951 A0:B"]);
  expect(got[0]).toEqual({ year: 1950, atom: "A0:A", kind: "unclaimed", polities: [] });
  expect(checkCoverage([], A("A0:A"), [], 1951, 1950)).toEqual([]);
});

const SAMPLE: Problem[] = [
  { year: 1950, atom: "A0:X", kind: "unclaimed", polities: [] },
  { year: 1950, atom: "A0:Y", kind: "claimed-twice", polities: ["a", "b"] },
  { year: 1951, atom: "A0:X", kind: "unclaimed", polities: [] },
];
test("describeProblems is empty for no problems", () => {
  expect(describeProblems([])).toBe("");
});
test("describeProblems prints one line per problem, no trailing space, and counts the rest", () => {
  expect(describeProblems(SAMPLE, 2)).toBe("1950 A0:X unclaimed\n1950 A0:Y claimed-twice a,b\n... and 1 more");
});
test("describeProblems has no 'more' line when everything fits the limit", () => {
  expect(describeProblems(SAMPLE, 20)).toBe("1950 A0:X unclaimed\n1950 A0:Y claimed-twice a,b\n1951 A0:X unclaimed");
  expect(describeProblems(SAMPLE)).not.toContain("more");
});

describe("land with no recorded state", () => {
  const ns = (atoms: string[], start: string, end: string) => ({ atoms, start, end, why: "no state recorded" });
  test("is not a gap on the 31 Decembers it is listed for, and is one after", () => {
    const ps = [P("b", "1886-01-01", null, ["A0:X"])];
    const got = checkCoverage(ps, A("A0:X"), [], 1880, 1886, [ns(["A0:X"], "1880-01-01", "1884-12-31")]);
    expect(got).toEqual([{ year: 1885, atom: "A0:X", kind: "unclaimed", polities: [] }]);
  });
  test("may not be held while it is listed", () => {
    const ps = [P("b", "1883-06-01", null, ["A0:X"])];
    const got = checkCoverage(ps, A("A0:X"), [], 1882, 1884, [ns(["A0:X"], "1880-01-01", "1884-12-31")]);
    expect(got).toEqual([
      { year: 1883, atom: "A0:X", kind: "claimed-while-no-state", polities: ["b"] },
      { year: 1884, atom: "A0:X", kind: "claimed-while-no-state", polities: ["b"] },
    ]);
  });
  test("must name a known atom", () => {
    expect(() => checkCoverage([], A("A0:X"), [], 1880, 1880, [ns(["A0:NOPE"], "1880-01-01", "1880-12-31")])).toThrow("unknown atom A0:NOPE");
  });
});
