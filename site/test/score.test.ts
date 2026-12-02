import { expect, test } from "vitest";
import { distance, score, squares } from "../src/game/score";

// The three tests from the plan (Task 3), as written there.

test("distance is years outside the span", () => {
  const s = { startYear: 1949, endYear: 1953 };
  expect([1949, 1951, 1953, 1948, 1960].map(g => distance(g, s))).toEqual([0, 0, 0, 1, 7]);
});
test("score falls gently from 100, at a pace set by the era's range", () => {
  const modern = { min: 1945, max: 2025 };
  expect([0, 1, 3, 5, 10, 21, 40, 80].map(d => score(d, modern))).toEqual([100, 98, 93, 88, 78, 59, 37, 14]);
  const ancient = { min: -3000, max: 500 };
  expect([100, 500, 1000].map(d => score(d, ancient))).toEqual([94, 75, 56]);
  expect(() => score(1, { min: 2000, max: 2000 })).toThrow();   // a range with no width cannot set a pace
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
