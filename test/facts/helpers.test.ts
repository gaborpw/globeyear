// Tests for the fact-test helpers, against the real atoms (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources } from "../../src/real.ts";
import { regionCoverage } from "./helpers.ts";

describe.skipIf(!hasSources())("fact-test helpers", () => {
  // replaced by region coverage tests as rows are written
  test("a region nobody has written yet is uncovered, and only unclaimed", () => {
    expect(regionCoverage("americas-oceania").length).toBeGreaterThan(0);
    expect(regionCoverage("americas-oceania").every((p) => p.kind === "unclaimed")).toBe(true);
  });
});
