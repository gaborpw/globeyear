// Which addresses the proxy (src/proxy.ts) answers 404 for as an older era's page with a name that is no era. The rest
// of the proxy (its headers, the development pages) is checked against the real server in e2e/headers.spec.ts.
import { expect, test } from "vitest";
import { isUnknownEra } from "../src/proxy";

test("an era's page with a name that is no older era is unknown", () => {
  // a malformed escape is no era's name, and is answered 404 rather than thrown
  for (const path of ["/era/renaissance", "/era/renaissance/random", "/era/modern", "/era/Medieval", "/era/renaissance/", "/era/%E0%A4%A", "/era/%", "/era/%6Dodern"]) {
    expect(isUnknownEra(path), path).toBe(true);
  }
});

test("the older eras' pages, and every other address, are not", () => {
  // the route reads its name decoded, so an encoded era's name is that era
  for (const path of ["/era/medieval", "/era/medieval/random", "/era/%6dedieval", "/era/%6Dedieval/random", "/era/early%2Dmodern", "/era/classical-ancient", "/era/early-modern/random", "/", "/random", "/era", "/credits", "/era/medieval/other"]) {
    expect(isUnknownEra(path), path).toBe(false);
  }
});
