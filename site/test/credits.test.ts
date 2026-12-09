// The credits page's words that follow the data (src/lib/credits.ts): the modern era's first year comes from the data
// index, and the rule for the years before 1945 (docs/1880-1944-plan.md, section 5) is said only when the data has them.
import { expect, test } from "vitest";
import { RECOGNISED_FROM, creditsFor } from "../src/lib/credits";

test("today's data, from 1945: the page reads as before, with no line on the years before 1945", () => {
  expect(RECOGNISED_FROM).toBe(1945);
  expect(creditsFor(1945)).toEqual({ firstYear: 1945, before: null });
});

test("data from 1880: every border from 1880, and the years 1880 to 1944 drawn as held on 31 December", () => {
  expect(creditsFor(1880)).toEqual({ firstYear: 1880, before: { from: 1880, to: 1944 } });
  expect(creditsFor(1944)).toEqual({ firstYear: 1944, before: { from: 1944, to: 1944 } });
});

test("refuses a first year that is not a whole number", () => {
  for (const bad of [Number.NaN, 1880.5]) expect(() => creditsFor(bad)).toThrow();
});
