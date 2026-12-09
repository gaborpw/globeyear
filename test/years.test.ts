// Tests for the year helpers that bound the game's range.
import { expect, test } from "vitest";
import { EARLIEST_YEAR, FIRST_YEAR, REGIONS_FROM_EARLIEST, SEAM_YEAR, coverageFrom, lastFullYear } from "../src/years.ts";

test("last full year is the year before now", () => {
  expect(lastFullYear(new Date("2026-12-01T00:00:00Z"))).toBe(2025);
  expect(lastFullYear(new Date("2027-01-01T00:00:00Z"))).toBe(2026);
});

test("the build starts in 1945 until every region reaches back to 1880", () => {
  expect(FIRST_YEAR).toBe(1945);
  expect(EARLIEST_YEAR).toBe(1880);
  expect(SEAM_YEAR).toBe(1945);
  // All four regions are listed; flipping FIRST_YEAR to 1880 is its own change (docs/1880-1944-plan.md, item 15).
  expect(REGIONS_FROM_EARLIEST).toHaveLength(4);
});

test("a region's coverage starts in 1880 once it is listed, otherwise with the build", () => {
  expect(coverageFrom("africa", [])).toBe(1945);
  expect(coverageFrom("africa", ["africa"])).toBe(1880);
  expect(coverageFrom("europe-ussr", ["africa"])).toBe(1945);
});
