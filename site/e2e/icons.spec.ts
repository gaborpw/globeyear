// The site's icons (src/lib/icon-art.ts): every page's head names the tab icons (src/app/icon.tsx, 32 and 192 pixels),
// the home-screen icon (src/app/apple-icon.tsx, 180) and /favicon.ico (src/app/favicon.ico), and each answers 200 with
// the type and size its tag says, under the site's security headers. Before 16 December 2026 /favicon.ico was 404 and
// no page named an icon.
import { expect, test } from "./fixtures";

/** Every <link> in the page's HTML whose rel names an icon: its rel, address, type and sizes. */
function iconLinks(html: string): Array<{ rel: string; href: string; type?: string; sizes?: string }> {
  const links = [];
  for (const [tag] of html.matchAll(/<link\b[^>]*>/g)) {
    const attr = (name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];
    const rel = attr("rel");
    const href = attr("href");
    if (rel === undefined || href === undefined || !/\bicon\b|apple-touch-icon/.test(rel)) continue;
    links.push({ rel, href: href.replaceAll("&amp;", "&"), type: attr("type"), sizes: attr("sizes") });
  }
  return links;
}

/** A PNG's width and height from its IHDR chunk, after checking its signature. */
function pngSize(png: Buffer): string {
  expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(png.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
}

test.describe("icons", () => {
  for (const path of ["/", "/era/modern", "/credits"]) {
    test(`${path} names the favicon, the tab icons and the home-screen icon`, async ({ request }) => {
      const links = iconLinks(await (await request.get(path)).text());
      const summary = links.map(({ rel, href, sizes }) => `${rel} ${href.split("?")[0]} ${sizes ?? ""}`.trim());
      expect(summary.sort()).toEqual(
        ["apple-touch-icon /apple-icon 180x180", "icon /favicon.ico 48x48", "icon /icon/192 192x192", "icon /icon/32 32x32"].sort(),
      );
    });
  }

  test("each icon answers 200 with the type and size its tag gives, and the site's headers", async ({ request }) => {
    const links = iconLinks(await (await request.get("/")).text());
    expect(links.length).toBe(4);
    for (const { href, type, sizes } of links) {
      const response = await request.get(href);
      expect(response.status(), href).toBe(200);
      const headers = response.headers();
      expect(headers["x-content-type-options"], href).toBe("nosniff");
      expect(headers["content-type"], href).toBe(type);
      const body = await response.body();
      if (type === "image/png") expect(pngSize(body), href).toBe(sizes);
      // Small enough to cost a phone nothing.
      expect(body.length, href).toBeLessThan(60_000);
    }
  });

  test("/favicon.ico is an ICO of PNGs at 16, 32 and 48 pixels", async ({ request }) => {
    const response = await request.get("/favicon.ico");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/x-icon");
    const ico = await response.body();
    expect(ico.readUInt16LE(2), "type: icon").toBe(1);
    const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => {
      const entry = 6 + 16 * i;
      const offset = ico.readUInt32LE(entry + 12);
      return pngSize(ico.subarray(offset, offset + ico.readUInt32LE(entry + 8)));
    });
    expect(sizes).toEqual(["16x16", "32x32", "48x48"]);
  });
});
