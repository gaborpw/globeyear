// Tests for which parts `npm run build` builds: everything by default, and only the modern maps when a workflow opts in with
// GLOBEYEAR_BUILD=modern (the site's workflow, whose site uses only index.json and maps/ until the older eras reach it).
import { expect, test } from "vitest";
import { buildPlan } from "../src/build-plan.ts";

test("by default the build makes the modern maps, the snapshots and the older eras", () => {
  expect(buildPlan({})).toEqual({ modern: true, snapshots: true, eras: true });
  expect(buildPlan({ GLOBEYEAR_BUILD: "" })).toEqual({ modern: true, snapshots: true, eras: true });
  expect(buildPlan({ GLOBEYEAR_BUILD: "all" })).toEqual({ modern: true, snapshots: true, eras: true });
});

test("GLOBEYEAR_BUILD=modern builds only the modern maps", () => {
  expect(buildPlan({ GLOBEYEAR_BUILD: "modern" })).toEqual({ modern: true, snapshots: false, eras: false });
});

test("any other value is refused, so a typo never builds less than asked silently", () => {
  for (const value of ["Modern", "eras", "modern ", "0"]) expect(() => buildPlan({ GLOBEYEAR_BUILD: value })).toThrow(/GLOBEYEAR_BUILD/);
});
