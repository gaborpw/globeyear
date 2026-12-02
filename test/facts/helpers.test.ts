// Tests for the fact-test helpers, against the real atoms (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources } from "../../src/real.ts";
import { exists, holder, regionCoverage } from "./helpers.ts";

describe.skipIf(!hasSources())("fact-test helpers", () => {
  // replaced by region coverage tests as rows are written
  test("with no rows yet, nothing exists and every region is uncovered", () => {
    expect(exists(1950, "france")).toBe(false);
    expect(holder(1950, "A0:FRA")).toBeUndefined();
    expect(regionCoverage("africa").length).toBeGreaterThan(0);
    expect(regionCoverage("africa").every((p) => p.kind === "unclaimed")).toBe(true);
  });
});
