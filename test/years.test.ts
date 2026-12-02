// Tests for the year helpers that bound the game's range.
import { expect, test } from "vitest";
import { lastFullYear, FIRST_YEAR } from "../src/years.ts";

test("last full year is the year before now", () => {
  expect(lastFullYear(new Date("2026-12-01T00:00:00Z"))).toBe(2025);
  expect(lastFullYear(new Date("2027-01-01T00:00:00Z"))).toBe(2026);
  expect(FIRST_YEAR).toBe(1945);
});
