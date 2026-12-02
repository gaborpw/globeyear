// Streak milestones (src/game/milestones.ts): badges at 5, 14, 30 and 100 days of best streak, the next one to earn,
// and the guess that makes the current streak reach one.
import { describe, expect, test } from "vitest";
import { MILESTONES, badges, daysToGo, nextMilestone, reachedMilestone } from "../src/game/milestones";

test("the milestones are 5, 14, 30 and 100 days", () => {
  expect(MILESTONES).toEqual([5, 14, 30, 100]);
});

describe("badges", () => {
  test("a badge is earned once the best streak reaches it", () => {
    expect(badges(0).map((b) => b.earned)).toEqual([false, false, false, false]);
    expect(badges(4).map((b) => b.earned)).toEqual([false, false, false, false]);
    expect(badges(5).map((b) => b.earned)).toEqual([true, false, false, false]);
    expect(badges(29).map((b) => b.earned)).toEqual([true, true, false, false]);
    expect(badges(100).map((b) => b.earned)).toEqual([true, true, true, true]);
    expect(badges(250).map((b) => b.days)).toEqual([5, 14, 30, 100]);
  });
});

describe("nextMilestone", () => {
  test("is the first milestone above the best streak, with the days the current streak still needs", () => {
    expect(nextMilestone(0, 0)).toEqual({ days: 5, toGo: 5 });
    expect(nextMilestone(11, 11)).toEqual({ days: 14, toGo: 3 });
    // the best streak is long past, the current one is short: it is the current one that must reach 14
    expect(nextMilestone(12, 2)).toEqual({ days: 14, toGo: 12 });
    expect(nextMilestone(5, 5)).toEqual({ days: 14, toGo: 9 });
    expect(nextMilestone(99, 99)).toEqual({ days: 100, toGo: 1 });
  });

  test("is null once every badge is earned", () => {
    expect(nextMilestone(100, 100)).toBeNull();
    expect(nextMilestone(140, 3)).toBeNull();
  });
});

describe("daysToGo", () => {
  test("says one day or many", () => {
    expect(daysToGo(1)).toBe("1 day to go");
    expect(daysToGo(3)).toBe("3 days to go");
  });
});

describe("reachedMilestone", () => {
  test("is the milestone the current streak equals exactly, else null", () => {
    expect(MILESTONES.map(reachedMilestone)).toEqual([5, 14, 30, 100]);
    for (const n of [0, 1, 4, 6, 13, 15, 31, 99, 101, 200]) expect(reachedMilestone(n), String(n)).toBeNull();
  });
});
