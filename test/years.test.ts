// Tests for the year helpers that bound the game's range.
import { expect, test } from "vitest";
import { REGIONS } from "../src/regions.ts";
import { EARLIEST_YEAR, FIRST_YEAR, REGIONS_FROM_EARLIEST, SEAM_YEAR, coverageFrom, lastFullYear } from "../src/years.ts";

test("last full year is the year before now", () => {
  expect(lastFullYear(new Date("2026-12-01T00:00:00Z"))).toBe(2025);
  expect(lastFullYear(new Date("2027-01-01T00:00:00Z"))).toBe(2026);
});

test("the build starts in 1880 now that every region reaches back to it (plan item 15)", () => {
  expect(FIRST_YEAR).toBe(1880);
  expect(EARLIEST_YEAR).toBe(1880);
  expect(SEAM_YEAR).toBe(1945);
  // All four regions are listed (PR 84), so the build and the whole-world gate start in 1880 (item 15).
  expect(REGIONS_FROM_EARLIEST).toHaveLength(4);
  expect([...REGIONS_FROM_EARLIEST].sort()).toEqual([...REGIONS].sort());
  for (const region of REGIONS) expect(coverageFrom(region)).toBe(1880);
});

test("a region's coverage starts in 1880 once it is listed, otherwise with the build (now 1880 as well)", () => {
  expect(coverageFrom("africa", [])).toBe(FIRST_YEAR);
  expect(coverageFrom("africa", ["africa"])).toBe(1880);
  expect(coverageFrom("europe-ussr", ["africa"])).toBe(FIRST_YEAR);
});
