// The countdown to the next daily (src/game/countdown.ts): hours and minutes to the player's own local midnight. The
// clocks here are made with local-time constructors, so the tests mean the same in any time zone.
import { describe, expect, test } from "vitest";
import { nextPuzzleText, untilMidnight } from "../src/game/countdown";

/** 2 December 2026 at hh:mm:ss, local time. */
const at = (hh: number, mm: number, ss = 0, ms = 0) => new Date(2026, 11, 2, hh, mm, ss, ms);

describe("untilMidnight", () => {
  test("counts whole hours and minutes left to the local midnight after the clock", () => {
    expect(untilMidnight(at(18, 48))).toEqual({ hours: 5, minutes: 12 });
    expect(untilMidnight(at(0, 0))).toEqual({ hours: 24, minutes: 0 });
    expect(untilMidnight(at(23, 0))).toEqual({ hours: 1, minutes: 0 });
  });

  test("leaves out a part-minute: 30 seconds past is still the minute before", () => {
    expect(untilMidnight(at(18, 47, 30))).toEqual({ hours: 5, minutes: 12 });
    expect(untilMidnight(at(23, 59, 30))).toEqual({ hours: 0, minutes: 0 });
  });
});

describe("nextPuzzleText", () => {
  test("Next puzzle in 5h 12m, counting to the midnight after the round was opened", () => {
    expect(nextPuzzleText(at(18, 48), at(9, 0))).toBe("Next puzzle in 5h 12m");
    expect(nextPuzzleText(at(23, 0), at(9, 0))).toBe("Next puzzle in 1h 0m");
  });

  test("under an hour shows the minutes only, and the last minute says so", () => {
    expect(nextPuzzleText(at(23, 48), at(9, 0))).toBe("Next puzzle in 12m");
    expect(nextPuzzleText(at(23, 59, 30), at(9, 0))).toBe("Next puzzle in less than a minute");
  });

  test("once that midnight has passed, the next puzzle is ready", () => {
    const opened = at(22, 0);
    expect(nextPuzzleText(new Date(2026, 11, 3, 0, 0, 0), opened)).toBe("The next puzzle is ready. Reload to play it.");
    expect(nextPuzzleText(new Date(2026, 11, 4, 9, 0), opened)).toBe("The next puzzle is ready. Reload to play it.");
  });

  test("sentence case and no exclamation marks", () => {
    for (const text of [nextPuzzleText(at(1, 2), at(1, 0)), nextPuzzleText(at(25, 0), at(1, 0))]) {
      expect(text).not.toContain("!");
      expect(text[0]).toBe(text[0].toUpperCase());
    }
  });
});
