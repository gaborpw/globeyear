// The month calendar of a player's dailies (src/game/calendar.ts): months as weeks from Monday, moving between months,
// and the label read out for a day played.
import { describe, expect, test } from "vitest";
import { addMonths, dayLabel, monthGrid, monthOf, monthTitle, sameMonth } from "../src/game/calendar";

describe("monthOf and monthTitle", () => {
  test("read the month of a YYYY-MM-DD date and name it", () => {
    expect(monthOf("2026-12-02")).toEqual({ year: 2026, month: 12 });
    expect(monthTitle({ year: 2026, month: 12 })).toBe("December 2026");
    expect(monthTitle({ year: 2027, month: 1 })).toBe("January 2027");
  });
});

describe("addMonths", () => {
  test("moves across the end of a year both ways", () => {
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(addMonths({ year: 2027, month: 1 }, -1)).toEqual({ year: 2026, month: 12 });
    expect(addMonths({ year: 2026, month: 5 }, -17)).toEqual({ year: 2024, month: 12 });
    expect(sameMonth({ year: 2026, month: 5 }, { year: 2026, month: 5 })).toBe(true);
    expect(sameMonth({ year: 2026, month: 5 }, { year: 2025, month: 5 })).toBe(false);
  });
});

describe("monthGrid", () => {
  test("December 2026 starts on a Tuesday: weeks run Monday to Sunday, with blanks outside the month", () => {
    const weeks = monthGrid({ year: 2026, month: 12 });
    expect(weeks[0]).toEqual([null, 1, 2, 3, 4, 5, 6]);
    expect(weeks[weeks.length - 1]).toEqual([28, 29, 30, 31, null, null, null]);
    expect(weeks.flat().filter((d) => d !== null)).toHaveLength(31);
    for (const week of weeks) expect(week).toHaveLength(7);
  });

  test("a leap February, and a month that starts on a Monday", () => {
    expect(monthGrid({ year: 2028, month: 2 }).flat().filter((d) => d !== null)).toHaveLength(29);
    expect(monthGrid({ year: 2027, month: 2 }).flat().filter((d) => d !== null)).toHaveLength(28);
    // 1 June 2026 is a Monday
    expect(monthGrid({ year: 2026, month: 6 })[0]).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});

describe("dayLabel", () => {
  test("names the day, the score and how far off, with no year", () => {
    expect(dayLabel("2026-12-03", 86, 6)).toBe("3 December: 86, off by 6 years");
    expect(dayLabel("2027-01-21", 98, 1)).toBe("21 January: 98, off by 1 year");
    expect(dayLabel("2027-01-21", 100, 0)).toBe("21 January: 100, exact");
  });

  test("a five-map day reads its average over 5 maps, and a one-map day as before", () => {
    expect(dayLabel("2026-12-04", 74, 9, 5)).toBe("4 December: average 74 of 5 maps");
    expect(dayLabel("2026-12-03", 86, 6, 1)).toBe("3 December: 86, off by 6 years");
  });
});
