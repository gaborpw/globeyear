import { expect, test } from "vitest";
import { ERA_PACE, MODERN_PACE, dayScore, distance, paceOf, score, squares } from "../src/game/score";

// The three tests from the plan (Task 3), as written there.

test("distance is years outside the span", () => {
  const s = { startYear: 1949, endYear: 1953 };
  expect([1949, 1951, 1953, 1948, 1960].map(g => distance(g, s))).toEqual([0, 0, 0, 1, 7]);
});
test("score falls gently from 100, at the modern era's pace of 40 years", () => {
  const modern = { min: 1945, max: 2025 };
  expect([0, 1, 3, 5, 10, 21, 40, 80].map(d => score(d, modern))).toEqual([100, 98, 93, 88, 78, 59, 37, 14]);
  expect(() => score(1, { min: 2000, max: 2000 })).toThrow();   // a range with no width is refused
});
test("squares", () => { expect([100, 66, 4, 0].map(squares)).toEqual([10, 7, 0, 0]); });

// The edges the functions refuse. The server only passes whole numbers from validated input,
// so anything else is a bug upstream: it throws rather than being quietly repaired.

const modern = { min: 1945, max: 2025 };

test("distance counts a span of one year", () => {
  const s = { startYear: 1950, endYear: 1950 };
  expect([1950, 1948, 1953].map(g => distance(g, s))).toEqual([0, 2, 3]);
});

test("distance refuses a span that ends before it starts", () => {
  expect(() => distance(1950, { startYear: 1953, endYear: 1949 })).toThrow("a span cannot end before it starts");
});

test("score refuses a distance that is negative, fractional or not a finite number", () => {
  for (const d of [-1, 0.5, 12.25, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    expect(() => score(d, modern)).toThrow("distance must be a whole number of years, zero or more");
  }
});

test("score refuses a range with no width, a negative one or one that is not a number", () => {
  const message = "the era's range must be more than zero years wide";
  expect(() => score(1, { min: 2000, max: 2000 })).toThrow(message);
  expect(() => score(1, { min: 2025, max: 1945 })).toThrow(message);
  expect(() => score(1, { min: Number.NaN, max: 2025 })).toThrow(message);
  // Checked even when the guess is perfect, so a bad range is never hidden by a lucky guess.
  expect(() => score(0, { min: 2000, max: 2000 })).toThrow(message);
});

test("a guess that is not a number is never counted as inside the span", () => {
  const d = distance(Number.NaN, { startYear: 1949, endYear: 1953 });
  expect(() => score(d, modern)).toThrow("distance must be a whole number of years, zero or more");
});

// The older eras (docs/older-eras-proposal.md, sections 3 and 5): years before AD 1 are negative and there is no year
// 0, and each era's score falls at its own pace, from the density of its maps (Peter's decision B1).

test("distance counts across 1 BC and AD 1 without a year 0", () => {
  const ad = { startYear: 1, endYear: 5 };
  expect([-1, -2, -10, 1, 3, 6].map((g) => distance(g, ad))).toEqual([1, 2, 10, 0, 0, 1]);
  const bc = { startYear: -10, endYear: -1 };
  expect([1, 2, 10, -11, -5].map((g) => distance(g, bc))).toEqual([1, 2, 10, 1, 0]);
  const both = { startYear: -5, endYear: 3 };
  expect([-6, 4, -1, 1].map((g) => distance(g, both))).toEqual([1, 1, 0, 0]);
  // a guess and a span on the same side of year 0 count as before
  expect(distance(-300, { startYear: -202, endYear: -198 })).toBe(98);
});

test("the older eras score at their own pace: 228, 151 and 77 years", () => {
  expect(ERA_PACE).toEqual({ "classical-ancient": 228, medieval: 151, "early-modern": 77 });
  const ancient = { min: -1000, max: 499 };
  const medieval = { min: 500, max: 1491 };
  const early = { min: 1492, max: 1879 };
  // the proposal's table, section 5: 5, 25, 50, 100 and 250 years off
  const off = [5, 25, 50, 100, 250];
  expect(off.map((d) => score(d, ancient, "classical-ancient"))).toEqual([98, 90, 80, 64, 33]);
  expect(off.map((d) => score(d, medieval, "medieval"))).toEqual([97, 85, 72, 52, 19]);
  expect(off.map((d) => score(d, early, "early-modern"))).toEqual([94, 72, 52, 27, 4]);
  expect(score(0, early, "early-modern")).toBe(100);
});

test("the modern era keeps its pace of 40 years, whether it is named or not", () => {
  expect([0, 1, 3, 5, 10, 21, 40, 80].map((d) => score(d, modern, "modern"))).toEqual([100, 98, 93, 88, 78, 59, 37, 14]);
  expect(MODERN_PACE).toBe(40);
  expect(paceOf("modern")).toBe(40);
  expect(paceOf("medieval")).toBe(151);
});

// The modern era from 1880 (docs/1880-1944-plan.md, section 7, Peter's decision B1): the pace stays 40 years, not half
// the wider era's width (72.5 years for 1880 to 2025), so a guess scores as it did when the era began in 1945.

test("a modern era from 1880 scores as the one from 1945: the pace is 40 years, not a share of the width", () => {
  const from1880 = { min: 1880, max: 2025 };
  const off = [0, 1, 3, 5, 10, 21, 40, 80];
  expect(off.map((d) => score(d, from1880))).toEqual([100, 98, 93, 88, 78, 59, 37, 14]);
  expect(off.map((d) => score(d, from1880, "modern"))).toEqual(off.map((d) => score(d, modern)));
  // a guess from the far end of the era: 1880 for a map of 2020
  expect(score(140, from1880)).toBe(3);
  // and a narrow range (the test fixture's 1945 to 1960) does not speed it up
  expect(off.map((d) => score(d, { min: 1945, max: 1960 }))).toEqual([100, 98, 93, 88, 78, 59, 37, 14]);
});

test("a day's score is the mean of its rounds' scores, rounded; a one-map day's is its one score", () => {
  // the plan's share text: 84, 61, 100, 33 and 92 average 74 (74.0)
  expect(dayScore([84, 61, 100, 33, 92])).toBe(74);
  // a mean of five whole numbers ends in .0, .2, .4, .6 or .8: 74.4 down, 74.6 up
  expect(dayScore([84, 61, 100, 33, 94])).toBe(74);
  expect(dayScore([84, 61, 100, 33, 95])).toBe(75);
  expect(dayScore([0, 0, 0, 0, 0])).toBe(0);
  expect(dayScore([100, 100, 100, 100, 100])).toBe(100);
  expect(dayScore([86])).toBe(86);
  // halves round up, as Math.round does for the stats' other averages
  expect(dayScore([50, 51])).toBe(51);
  expect(() => dayScore([])).toThrow();
  for (const bad of [-1, 101, 50.5, Number.NaN]) expect(() => dayScore([50, bad]), String(bad)).toThrow();
});
