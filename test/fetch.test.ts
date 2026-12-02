// Tests for the checks in scripts/fetch-sources.ts that run before anything is downloaded: where a manifest entry may write, and which URLs it may fetch.
// Importing the script must not download anything, so these also show the script only runs when started directly.
import { join } from "node:path";
import { expect, test } from "vitest";
import { requireHttps, sourcePath } from "../scripts/fetch-sources.ts";

const root = join(import.meta.dirname, "..");

test("a path inside sources/ resolves under the repository", () => {
  expect(sourcePath(root, "sources/a/b.geojson")).toBe(join(root, "sources", "a", "b.geojson"));
  expect(sourcePath(root, "sources/natural-earth/ne_10m_admin_0_countries.geojson")).toBe(join(root, "sources", "natural-earth", "ne_10m_admin_0_countries.geojson"));
});

test.each(["../x", "/etc/passwd", "sources/../../x", "data/periods.csv", "sources", "sources/", "", "sources/../data/periods.csv", "sourcesx/a", "./sources/../x"])(
  "the path %j is refused, and the error names it",
  path => {
    expect(() => sourcePath(root, path)).toThrow(path === "" ? /manifest path/ : new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  },
);

test("only https URLs are fetched", () => {
  expect(() => requireHttps("https://raw.githubusercontent.com/x/y")).not.toThrow();
  for (const url of ["http://example.com/x", "ftp://example.com/x", "file:///etc/passwd", "not a url", ""]) expect(() => requireHttps(url)).toThrow(/https/);
});
