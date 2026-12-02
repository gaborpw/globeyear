// The development pages' switch and the map the globe's page shows (src/server/devpages.ts).
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { devPagesOn, newestMap } from "../src/server/devpages";

const FIXTURE = fileURLToPath(new URL("./fixtures/data", import.meta.url));

test("the development pages are on in development and tests, and off in production unless GLOBEYEAR_DEV_PAGES is 1", () => {
  expect(devPagesOn({ NODE_ENV: "development" })).toBe(true);
  expect(devPagesOn({ NODE_ENV: "test" })).toBe(true);
  expect(devPagesOn({ NODE_ENV: "production" })).toBe(false);
  expect(devPagesOn({ NODE_ENV: "production", GLOBEYEAR_DEV_PAGES: "" })).toBe(false);
  expect(devPagesOn({ NODE_ENV: "production", GLOBEYEAR_DEV_PAGES: "true" })).toBe(false);
  expect(devPagesOn({ NODE_ENV: "production", GLOBEYEAR_DEV_PAGES: "1" })).toBe(true);
  // no NODE_ENV at all is treated as production: off
  expect(devPagesOn({})).toBe(false);
});

test("the newest map is the one whose span ends last, given as its play file and names, with no id or year", async () => {
  const newest = await newestMap(FIXTURE);
  // the fixture's newest map is mc19e7f05a2b8 (1956 to 1960), the only one with "Nuevia"
  expect(newest.names.map((n) => n.name)).toContain("Nuevia");
  const play = JSON.parse(newest.map);
  expect(play.type).toBe("Topology");
  expect(play.objects.w.geometries).toHaveLength(newest.names.length);
  const sent = JSON.stringify(newest);
  expect(sent).not.toMatch(/m[0-9a-f]{12}/);
  expect(Object.keys(newest).sort()).toEqual(["map", "names"]);
  // the play file and the names carry no span or clues: checked by key, so a real name such as "Spanish Sahara" passes
  expect(newest.map).not.toMatch(/startYear|endYear|"clues"/);
  expect(newest.names.length).toBeGreaterThan(0);
  for (const n of newest.names) expect(Object.keys(n).sort()).toEqual(["name", "ruler"]);
});
