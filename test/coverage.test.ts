// The whole-world coverage gate: on every 31 December from FIRST_YEAR (1880 since every region reaches back to it) to the last full year every real atom has exactly one holder, over the real data, with no region filter.
// Also guards the gate itself: in CI the source files (Natural Earth and the pre-1880 snapshots) must exist, because every real-data test skips without them and a skipped gate is no gate.
import { describe, expect, test } from "vitest";
import { hasSnapshots, hasSources, noStateEntries, realAtoms, realPeriods, sourcesRequired, unclaimedIds } from "../src/real.ts";
import { FIRST_YEAR, lastFullYear } from "../src/years.ts";
import { checkCoverage, describeProblems, worldAt } from "../src/world.ts";

test("in CI the source files must be present, so no real-data test is skipped", () => {
  if (sourcesRequired()) {
    expect(hasSources(), "sources/ is missing in CI: run npm run fetch (check the fetch step and the sources cache)").toBe(true);
  }
});

test("in CI the snapshot files must be present too", () => {
  if (sourcesRequired()) {
    expect(hasSnapshots(), "sources/historical-basemaps is missing in CI: run npm run fetch (check the fetch step and the sources cache)").toBe(true);
  }
});

test("sourcesRequired is true only when CI is set to something other than empty, false or 0", () => {
  expect(sourcesRequired({})).toBe(false);
  expect(sourcesRequired({ CI: "true" })).toBe(true);
  expect(sourcesRequired({ CI: "1" })).toBe(true);
  expect(sourcesRequired({ CI: "false" })).toBe(false);
  expect(sourcesRequired({ CI: "0" })).toBe(false);
  expect(sourcesRequired({ CI: "" })).toBe(false);
});

describe.skipIf(!hasSources())("the real world", () => {
  test("the whole-world gate starts in 1880", () => {
    expect(FIRST_YEAR).toBe(1880);
  });

  test("every atom has exactly one holder on every 31 December, 1880 to the last full year", () => {
    const problems = checkCoverage(realPeriods(), realAtoms(), unclaimedIds(), FIRST_YEAR, lastFullYear(), noStateEntries());
    expect(describeProblems(problems)).toBe("");
    expect(problems).toEqual([]);
  }, 30_000);

  test("exactly 11 atoms are left unclaimed, and nobody holds them at either end", () => {
    const ids = unclaimedIds();
    expect(ids).toHaveLength(11);
    const periods = realPeriods();
    for (const year of [FIRST_YEAR, lastFullYear()]) {
      const world = worldAt(periods, `${year}-12-31`);
      expect(ids.filter((id) => world.has(id))).toEqual([]);
    }
  });
});
