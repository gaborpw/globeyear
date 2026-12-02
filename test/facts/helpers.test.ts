// Tests for the fact-test helpers, against the real atoms (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources } from "../../src/real.ts";
import { regionCoverage } from "./helpers.ts";

describe.skipIf(!hasSources())("fact-test helpers", () => {
  // every region now has its rows, so the table is complete: no region has an uncovered atom
  test("all four regions are fully covered", () => {
    expect(regionCoverage("europe-ussr")).toEqual([]);
    expect(regionCoverage("africa")).toEqual([]);
    expect(regionCoverage("asia-middle-east")).toEqual([]);
    expect(regionCoverage("americas-oceania")).toEqual([]);
  });
});
