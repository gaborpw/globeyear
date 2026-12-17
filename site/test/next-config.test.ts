// The settings in next.config.ts that are not about headers (those are in test/security-headers.test.ts).
import { describe, expect, test } from "vitest";
import nextConfig from "../next.config";

describe("next.config.ts", () => {
  test("turns Next.js's image optimizer off, so /_next/image is no endpoint for anyone to use", () => {
    // The site shows no image through next/image. With the optimizer on, /_next/image fetches any address on the
    // site itself (the API's GET routes among them) on a client's behalf; with `unoptimized` it answers 404.
    expect(nextConfig.images?.unoptimized).toBe(true);
  });

  test("sends /all to the home page for good (308), and leaves /random to All eras' random sets", async () => {
    // docs/all-eras-daily.md, sections 5 and 7: the All eras daily took the home page, and /random is its random sets'
    expect(await nextConfig.redirects!()).toEqual([{ source: "/all", destination: "/", permanent: true }]);
  });
});
