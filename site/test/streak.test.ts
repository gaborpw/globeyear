// The daily streaks (src/game/streak.ts): the current run of days played up to today, and the longest run ever.
import { expect, test } from "vitest";
import { streaks } from "../src/game/streak";

test("the plan's cases", () => {
  expect(streaks([1, 2, 3, 5, 6], 6)).toEqual({ current: 2, best: 3 });
  // today unplayed: the current streak counts back from yesterday, so it is not lost before the day is over
  expect(streaks([1, 2, 3], 4)).toEqual({ current: 3, best: 3 });
  // yesterday unplayed too: the streak is over
  expect(streaks([1, 2, 3], 5)).toEqual({ current: 0, best: 3 });
  expect(streaks([], 9)).toEqual({ current: 0, best: 0 });
});

test("the days may come in any order, and a day given twice counts once", () => {
  expect(streaks([6, 3, 5, 1, 3, 2, 6, 1], 6)).toEqual({ current: 2, best: 3 });
  expect(streaks([4, 4, 4], 4)).toEqual({ current: 1, best: 1 });
});

test("playing today adds today to the streak", () => {
  expect(streaks([1, 2, 3], 4)).toEqual({ current: 3, best: 3 });
  expect(streaks([1, 2, 3, 4], 4)).toEqual({ current: 4, best: 4 });
  // a single day played today is a streak of one, where the day before it was none
  expect(streaks([7], 8)).toEqual({ current: 1, best: 1 });
  expect(streaks([7, 9], 9)).toEqual({ current: 1, best: 1 });
});

test("a longer run in the past is the best; the current run is only the one reaching today", () => {
  expect(streaks([1, 2, 3, 4, 5, 8, 9], 9)).toEqual({ current: 2, best: 5 });
  expect(streaks([1, 2, 3, 4, 5, 8, 9], 10)).toEqual({ current: 2, best: 5 });
  expect(streaks([1, 2, 3, 4, 5, 8, 9], 11)).toEqual({ current: 0, best: 5 });
});

test("a day after today (a device whose clock went back) counts towards the best streak, not the current one", () => {
  expect(streaks([5, 6, 7], 5)).toEqual({ current: 1, best: 3 });
  expect(streaks([6, 7], 4)).toEqual({ current: 0, best: 2 });
});

test("only whole numbers are days, and a today that is not one is refused rather than counted for ever", () => {
  expect(streaks([1, 2, 2.5, Number.NaN, Number.POSITIVE_INFINITY, 3], 3)).toEqual({ current: 3, best: 3 });
  for (const today of [Number.NaN, Number.POSITIVE_INFINITY, 2.5]) expect(() => streaks([1, 2], today)).toThrow();
});
