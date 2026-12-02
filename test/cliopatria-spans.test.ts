// Tests for clioSpans: runs of years whose Cliopatria world looks the same on a globe. A new span starts when some piece of land of at least
// minKm2 has passed from one holder (name and ruler) to another since the span began; smaller pieces, and creeping change that never adds up
// to such a piece, do not split a span.
import type { MultiPolygon } from "geojson";
import { expect, test } from "vitest";
import type { ClioRow } from "../src/cliopatria.ts";
import { clioSpans, frameYears, yearsIn } from "../src/cliopatria-spans.ts";
import { MIN_VISIBLE_KM2 } from "../src/spans.ts";

const box = (x: number, y: number, w: number, h: number) => [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]];
const shape = (...polygons: number[][][][]): MultiPolygon => ({ type: "MultiPolygon", coordinates: polygons });
let next = 0;
const P = (name: string, from: number, to: number, geometry: MultiPolygon, area = 1e6): ClioRow => ({ row: next++, name, from, to, type: "POLITY", composite: false, area, geometry });
const SUBJECT = (a: string, b: string, from: number, to: number): ClioRow => ({ row: next++, name: `(${a} subject to ${b})`, from, to, type: "RELATION", composite: false, area: 1, geometry: shape(box(0, 0, 1, 1)) });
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
