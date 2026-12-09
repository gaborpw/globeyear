// Tests for the colour assignment: owners, which owners touch, and a stable spread of eight colours over them.
import { describe, expect, test } from "vitest";
import type { Period } from "../src/periods.ts";
import { PALETTE_SIZE, assignColours, colourOf, ownerOf, ownerPairs, rowsFrom } from "../src/colours.ts";

const P = (polity: string, start: string, end: string | null, atoms: string[], ruler: string | null = null, name: string = polity, note: string = ""): Period =>
  ({ polity, name, start, end, ruler, atoms, source: "https://a.org", sourceKind: "official", note });
const own = (polity: string, ruler: string | null = null) => P(polity, "1945-01-01", null, [`A0:${polity.toUpperCase()}`], ruler);
const entries = (m: Map<string, number>) => [...m.entries()].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));

test("the palette has eight colours and an owner is the ruler, else the polity", () => {
  expect(PALETTE_SIZE).toBe(8);
  expect(ownerOf({ polity: "col", name: "", ruler: "a", occupied: false })).toBe("a");
  expect(ownerOf({ polity: "a", name: "", ruler: null, occupied: false })).toBe("a");
  // a single occupier lends its colour; the Allied Powers, who hold no land, leave the land its own
  expect(ownerOf({ polity: "kor", name: "", ruler: "a", occupied: true })).toBe("a");
  expect(ownerOf({ polity: "deu", name: "", ruler: "allies", occupied: true })).toBe("deu");
});

test("independent neighbours never share a colour; a colony takes its ruler's", () => {
  const names = ["a", "b", "c", "d", "e", "f"];
  const ps = [...names.map(n => own(n)), own("col", "a")];
  const ring: Array<[string, string]> = names.map((n, i) => [n, names[(i + 1) % 6]]);
  const colours = assignColours(ps, ring);
  for (const [x, y] of ring) expect(colours.get(x)).not.toBe(colours.get(y));
  expect(colourOf({ polity: "col", name: "", ruler: "a", occupied: false }, colours)).toBe(colours.get("a"));
});

test("every polity gets an index from 0 to 7, neighbours or not", () => {
  const ps = [own("a"), own("b"), own("c"), own("lone")];
  const colours = assignColours(ps, [["a", "b"]]);
  expect([...colours.keys()].sort()).toEqual(["a", "b", "c", "lone"]);
  for (const i of colours.values()) {
    expect(Number.isInteger(i)).toBe(true);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(i).toBeLessThan(PALETTE_SIZE);
  }
});

test("the same polity has one colour whatever the year", () => {
  const ps = [P("a", "1945-01-01", "1959-12-31", ["A0:A"]), P("a", "1960-01-01", null, ["A0:A"], "b"), own("b")];
  const colours = assignColours(ps, [["a", "b"]]);
  expect(colours.size).toBe(2);
  expect(colours.get("a")).not.toBe(colours.get("b"));
});

test("sixteen polities with no neighbours use each colour twice", () => {
  const ps = Array.from({ length: 16 }, (_, i) => own(`p${String(i).padStart(2, "0")}`));
  const colours = assignColours(ps, []);
  const used = new Map<number, number>();
  for (const i of colours.values()) used.set(i, (used.get(i) ?? 0) + 1);
  expect(used.size).toBe(8);
  expect([...used.values()]).toEqual(Array(8).fill(2));
});

test("the result does not depend on input order", () => {
  const names = ["a", "b", "c", "d", "e", "f", "g"];
  const ps = [...names.map(n => own(n)), own("col", "a")];
  const nb: Array<[string, string]> = [["a", "b"], ["b", "c"], ["c", "d"], ["d", "e"], ["e", "f"], ["f", "g"], ["g", "a"], ["a", "d"], ["b", "e"]];
  const forward = assignColours(ps, nb);
  const backward = assignColours([...ps].reverse(), [...nb].reverse().map(([x, y]) => [y, x] as [string, string]));
  expect(entries(backward)).toEqual(entries(forward));
});

test("nine mutual neighbours cannot be coloured", () => {
  const names = Array.from({ length: 9 }, (_, i) => `p${i}`);
  const nb: Array<[string, string]> = [];
  for (let i = 0; i < 9; i++) for (let j = i + 1; j < 9; j++) nb.push([names[i], names[j]]);
  expect(() => assignColours(names.map(n => own(n)), nb)).toThrow(/cannot colour/);
});

test("eight mutual neighbours can be", () => {
  const names = Array.from({ length: 8 }, (_, i) => `p${i}`);
  const nb: Array<[string, string]> = [];
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) nb.push([names[i], names[j]]);
  expect(new Set(assignColours(names.map(n => own(n)), nb).values()).size).toBe(8);
});

test("a neighbour that is no polity is an error", () => {
  expect(() => assignColours([own("a")], [["a", "ghost"]])).toThrow(/ghost/);
  expect(() => assignColours([own("a")], [["ghost", "a"]])).toThrow(/ghost/);
});

test("colourOf refuses an owner with no colour", () => {
  const colours = assignColours([own("a")], []);
  expect(() => colourOf({ polity: "col", name: "", ruler: "zzz", occupied: false }, colours)).toThrow(/zzz/);
  expect(() => colourOf({ polity: "zzz", name: "", ruler: null, occupied: false }, colours)).toThrow(/zzz/);
});

describe("owner pairs", () => {
  const base = [
    P("col", "1945-01-01", null, ["A0:X"], "a"),
    P("b", "1945-01-01", null, ["A0:Y"]),
    P("b", "1945-01-01", "1954-12-31", ["A0:Z"]),
    P("a", "1955-01-01", null, ["A0:Z"]),
  ];
  const nb: Array<[string, string]> = [["A0:X", "A0:Y"], ["A0:Y", "A0:Z"]];

  test("owner pairs come from neighbouring atoms with different owners", () => {
    expect(ownerPairs(base, nb, 1950, 1960)).toEqual([["a", "b"]]);
  });

  test("a year in which an atom is unheld adds nothing", () => {
    const ps = [P("col", "1945-01-01", null, ["A0:X"], "a"), P("b", "1950-01-01", null, ["A0:Y"])];
    expect(ownerPairs(ps, nb, 1945, 1949)).toEqual([]);
    expect(ownerPairs(ps, nb, 1945, 1950)).toEqual([["a", "b"]]);
  });

  test("two atoms of one owner give no pair", () => {
    const ps = [P("p", "1945-01-01", null, ["A0:X", "A0:Y"])];
    expect(ownerPairs(ps, nb, 1950, 1960)).toEqual([]);
  });

  test("each pair is sorted and the list is sorted", () => {
    const ps = [P("m", "1945-01-01", null, ["A0:X"]), P("z", "1945-01-01", null, ["A0:Y"]), P("c", "1945-01-01", null, ["A0:Z"])];
    expect(ownerPairs(ps, [["A0:X", "A0:Y"], ["A0:Z", "A0:Y"], ["A0:Z", "A0:X"]], 1950, 1950)).toEqual([["c", "m"], ["c", "z"], ["m", "z"]]);
  });

  test("from after to is an error", () => {
    expect(() => ownerPairs(base, nb, 1960, 1950)).toThrow(/from/);
  });
});

describe("only the rows that reach the build's first year are coloured", () => {
  // A polity that ended before the first year built is on no map, so it must not take a colour and move everyone else's (the 1945 maps did not change when the 1880 rows came in).
  const modern = [own("a"), own("b"), own("lone"), own("zed")];
  const old = P("ancient", "1880-01-01", "1918-11-12", ["A0:ANC"]);
  const ruledEarlier = P("colony", "1880-01-01", null, ["A0:COL"], "empire");
  const empire = P("empire", "1880-01-01", "1944-12-31", ["A0:EMP"]);

  test("rows wholly before the first year are left out, rows that reach it are kept", () => {
    expect(rowsFrom([...modern, old], 1945)).toEqual(modern);
    expect(rowsFrom([...modern, old], 1880)).toEqual([...modern, old]);
    // with a last year too, a row that starts after it is on no map of those years
    const later = P("later", "1960-01-01", null, ["A0:LAT"]);
    expect(rowsFrom([old, later], 1880, 1944)).toEqual([old]);
    expect(rowsFrom([old, later], 1880)).toEqual([old, later]);
    // a map is the world on 31 December, so a row must reach 31 December of the first year to be on one
    expect(rowsFrom([P("late", "1880-01-01", "1945-12-31", ["A0:L"])], 1945)).toHaveLength(1);
    expect(rowsFrom([P("seam", "1880-01-01", "1945-08-14", ["A0:L"])], 1945)).toHaveLength(0);
  });

  test("a ruler of a kept row keeps its rows, so its colonies can borrow its colour", () => {
    expect(rowsFrom([ruledEarlier, empire], 1945)).toEqual([ruledEarlier, empire]);
  });

  test("an old polity with no neighbours does not change the modern colours", () => {
    const pairs: Array<[string, string]> = [["a", "b"]];
    expect(entries(assignColours(rowsFrom([...modern, old], 1945), pairs))).toEqual(entries(assignColours(modern, pairs)));
    // without the filter it would: the lone polities after it in slug order shift
    const unfiltered = entries(assignColours([...modern, old], pairs)).filter(([p]) => p !== "ancient");
    expect(unfiltered).not.toEqual(entries(assignColours(modern, pairs)));
  });
});
