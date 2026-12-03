// Tests for clioSpans: runs of years whose Cliopatria world looks the same on a globe. A new span starts when some piece of land of at least
// minKm2 has passed from one holder (name and ruler) to another since the span began; smaller pieces, and creeping change that never adds up
// to such a piece, do not split a span.
import type { MultiPolygon } from "geojson";
import { expect, test } from "vitest";
import type { ClioRow } from "../src/cliopatria.ts";
import { Painter, clioSpans, frameYears, largestOverlap, yearsIn } from "../src/cliopatria-spans.ts";
import { rasterise, runsKm2 } from "../src/raster.ts";
import { MIN_VISIBLE_KM2 } from "../src/spans.ts";

const box = (x: number, y: number, w: number, h: number) => [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]];
const shape = (...polygons: number[][][][]): MultiPolygon => ({ type: "MultiPolygon", coordinates: polygons });
let next = 0;
const P = (name: string, from: number, to: number, geometry: MultiPolygon, area = 1e6): ClioRow => ({ row: next++, name, from, to, type: "POLITY", composite: false, components: [], area, geometry });
const SUBJECT = (a: string, b: string, from: number, to: number): ClioRow => ({ row: next++, name: `(${a} subject to ${b})`, from, to, type: "RELATION", composite: false, components: [a, b], area: 1, geometry: shape(box(0, 0, 1, 1)) });
const brief = (spans: Array<{ startYear: number; endYear: number }>) => spans.map(s => [s.startYear, s.endYear]);

test("a polity issued again in a new row with the same shape does not start a new map", () => {
  const rows = [P("A", 1, 9, shape(box(0, 0, 10, 10))), P("A", 10, 30, shape(box(0, 0, 10, 10)))];
  expect(frameYears(rows, 1, 30)).toEqual([1, 10]);
  expect(brief(clioSpans(rows, 1, 30))).toEqual([[1, 30]]);
});

test("a large gain of land starts a new map in the year it happens", () => {
  const rows = [P("A", 1, 9, shape(box(0, 0, 10, 10))), P("A", 10, 30, shape(box(0, 0, 15, 10)))];
  expect(brief(clioSpans(rows, 1, 30))).toEqual([[1, 9], [10, 30]]);
});

test("a gain smaller than MIN_VISIBLE_KM2 does not", () => {
  // 0.2 by 0.2 degrees at the equator holds four cells, about 490 km2.
  const rows = [P("A", 1, 9, shape(box(0, 0, 10, 10))), P("A", 10, 30, shape(box(0, 0, 10, 10), box(10, 0, 0.2, 0.2)))];
  expect(MIN_VISIBLE_KM2).toBe(3000);
  expect(brief(clioSpans(rows, 1, 30))).toEqual([[1, 30]]);
});

test("a 'subject to' relation on a large polity starts a new map, and its end starts another", () => {
  const rows = [P("A", 1, 30, shape(box(0, 0, 10, 10))), P("B", 1, 30, shape(box(20, 0, 10, 10))), SUBJECT("B", "A", 10, 19)];
  expect(brief(clioSpans(rows, 1, 30))).toEqual([[1, 9], [10, 19], [20, 30]]);
});

test("a ruler from the empires table starts a new map in its first year and after its last, though no row starts or ends then", () => {
  const rows = [P("A", 1, 30, shape(box(0, 0, 10, 10))), P("B", 1, 30, shape(box(20, 0, 10, 10)))];
  const realms = [{ composite: "(A Empire)", rulers: [{ polity: "A", from: 12, to: 24 }], ruled: ["B"], note: "n", source: "https://example.org" }];
  expect(frameYears(rows, 1, 30)).toEqual([1]);
  expect(frameYears(rows, 1, 30, realms)).toEqual([1, 12, 25]);
  expect(brief(clioSpans(rows, 1, 30, MIN_VISIBLE_KM2, new Painter(rows, realms)))).toEqual([[1, 11], [12, 24], [25, 30]]);
});

test("a new name on the same land starts a new map, since names are drawn on the globe", () => {
  const rows = [P("A", 1, 9, shape(box(0, 0, 10, 10))), P("A2", 10, 30, shape(box(0, 0, 10, 10)))];
  expect(brief(clioSpans(rows, 1, 30))).toEqual([[1, 9], [10, 30]]);
});

test("change is measured against the span's first year, so creeping gains split once they add up to a piece", () => {
  // Each 2 by 10 degree strip at the equator is about 247,000 km2; two side by side are one piece of about 494,000.
  const rows = [
    P("A", 1, 9, shape(box(0, 0, 10, 10))),
    P("A", 10, 19, shape(box(0, 0, 12, 10))),
    P("A", 20, 30, shape(box(0, 0, 14, 10))),
  ];
  expect(brief(clioSpans(rows, 1, 30, 400_000))).toEqual([[1, 19], [20, 30]]);
});

test("two separate pieces each under the limit do not split a span, though together they are over it", () => {
  const rows = [P("A", 1, 9, shape(box(0, 0, 10, 10))), P("A", 10, 30, shape(box(-2, 0, 14, 10)))];
  expect(brief(clioSpans(rows, 1, 30, 400_000))).toEqual([[1, 30]]);
  expect(brief(clioSpans(rows, 1, 30, 200_000))).toEqual([[1, 9], [10, 30]]);
});

test("where two polities overlap the smaller keeps the land, so the larger growing under it changes nothing", () => {
  const rows = [
    P("Big", 1, 9, shape(box(0, 0, 10, 10)), 1e6),
    P("Big", 10, 30, shape(box(0, 0, 20, 10)), 2e6),
    P("Small", 1, 30, shape(box(10, 0, 10, 10)), 5e5),
  ];
  expect(brief(clioSpans(rows, 1, 30))).toEqual([[1, 30]]);
});

test("spans are contiguous, cover from..to, and skip year 0", () => {
  const rows = [P("A", -10, -3, shape(box(0, 0, 10, 10))), P("B", -2, 20, shape(box(0, 0, 10, 10)))];
  const spans = clioSpans(rows, -5, 5);
  expect(brief(spans)).toEqual([[-5, -3], [-2, 5]]);
  expect(spans.map(yearsIn)).toEqual([3, 7]);
  expect(yearsIn({ startYear: -2, endYear: 2 })).toBe(4);
  expect(() => clioSpans(rows, 5, -5)).toThrow(/after/);
  expect(() => clioSpans(rows, 0, 5)).toThrow(/year 0/);
});

test("the largest overlap is the largest single pair's own area, with that pair's names", () => {
  // Year 5 has two pairs: Small inside Big (2.2 by 2.2 degrees, about 60,000 km2) and Tiny inside Other (1.8 by 1.8, about 40,000 km2).
  // Their sum, about 100,000 km2, is no one pair's overlap. Year 1 has one pair of about 50,000 km2, the largest in no year.
  const small = shape(box(1, 1, 2.2, 2.2)), tiny = shape(box(31, 1, 1.8, 1.8));
  const rows = [
    P("Big", 1, 9, shape(box(0, 0, 10, 10)), 1e6),
    P("Small", 5, 9, small, 1e4),
    P("Other", 1, 9, shape(box(30, 0, 10, 10)), 1e6),
    P("Tiny", 5, 9, tiny, 1e4),
    P("Middle", 1, 4, shape(box(1, 1, 2, 2)), 1e4),
  ];
  const pair60 = runsKm2(rasterise(small)), pair40 = runsKm2(rasterise(tiny));
  expect(pair60).toBeGreaterThan(59_000);
  expect(pair60).toBeLessThan(61_000);
  expect(pair40).toBeGreaterThan(39_000);
  expect(pair40).toBeLessThan(41_000);
  const found = largestOverlap(rows, [1, 5]);
  expect([found.year, found.pair]).toEqual([5, "Big / Small"]);
  expect(found.km2).toBeCloseTo(pair60, 3); // cell by cell, not run by run, so the sum can differ in the last bits
});

test("a pair's overlap counts the land both hold even where a third polity lies over it", () => {
  // A holds 10 by 10 degrees; B its western 4 degrees, C its southern 5. A and C share 50 square degrees, 20 of them under B as well,
  // and A and B share 40: the largest pair is A and C.
  const rows = [
    P("A", 1, 9, shape(box(0, 0, 10, 10)), 1e6),
    P("B", 1, 9, shape(box(0, 0, 4, 10)), 5e5),
    P("C", 1, 9, shape(box(0, 0, 10, 5)), 4e5),
  ];
  const found = largestOverlap(rows, [1]);
  expect([found.year, found.pair]).toEqual([1, "A / C"]);
  expect(found.km2).toBeCloseTo(runsKm2(rasterise(shape(box(0, 0, 10, 5)))), 3);
});
