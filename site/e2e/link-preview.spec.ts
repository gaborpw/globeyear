// The link preview card: the Open Graph and Twitter tags each playable page carries, so a link shared in a message or
// a post (the share text links to these same pages, src/game/share.ts) shows the site's name, a line and a picture.
// Every address in the tags is absolute on https://globeyear.com (metadataBase in src/app/layout.tsx), never the host
// the request came in on. The picture (src/app/opengraph-image.tsx) is built once, holds no map and no year, and
// answers as a 1200 by 630 PNG.
import { expect, test } from "./fixtures";
import { ERAS, ERA_NAMES, dailyPath, randomPath } from "../src/game/eras";

const SITE = "https://globeyear.com";
const DESCRIPTION = "Guess the year of a world map.";

/**
 * Each page a share text links to, from the same functions the share buttons use (dailyPath and randomPath), with the
 * title its tags carry: every era's, the modern era's own /era/modern and /era/modern/random included
 * (docs/all-eras-daily.md, section 5). The era pages are built for every era, with or without its maps. And the home
 * page and /random, which old share texts link to and which still play the modern daily and its random rounds.
 */
const PAGES: Array<{ path: string; title: string }> = [
  { path: "/", title: "Globeyear" },
  { path: "/random", title: "Globeyear, random year" },
  ...ERAS.flatMap((era) => [
    { path: dailyPath(era), title: `Globeyear, ${ERA_NAMES[era].toLowerCase()} daily` },
    { path: randomPath(era), title: `Globeyear, ${ERA_NAMES[era].toLowerCase()} random year` },
  ]),
];

/** The content of every <meta> in the page's HTML, by its property or name; a repeated one keeps every value. */
function metaTags(html: string): Map<string, string[]> {
  const tags = new Map<string, string[]>();
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/g)) {
    const key = /\b(?:property|name)="([^"]+)"/.exec(tag)?.[1];
    const content = /\bcontent="([^"]*)"/.exec(tag)?.[1];
    if (key === undefined || content === undefined) continue;
    tags.set(key, [...(tags.get(key) ?? []), content.replaceAll("&amp;", "&")]);
  }
  return tags;
}

/** The one value of a tag, failing when it is missing or given twice. */
function one(tags: Map<string, string[]>, key: string, where: string): string {
  const values = tags.get(key) ?? [];
  expect(values, `${where}: ${key}`).toHaveLength(1);
  return values[0];
}

test.describe("link preview", () => {
  for (const { path, title } of PAGES) {
    test(`${path} carries the Open Graph and Twitter tags, with absolute addresses on ${SITE}`, async ({ request }) => {
      // A forged host must change nothing: the addresses come from metadataBase, not from the request.
      const response = await request.get(path, { headers: { "x-forwarded-host": "evil.example", "x-forwarded-proto": "http" } });
      expect(response.status()).toBe(200);
      const tags = metaTags(await response.text());

      expect(one(tags, "og:title", path)).toBe(title);
      expect(one(tags, "og:description", path)).toBe(DESCRIPTION);
      expect(one(tags, "og:type", path)).toBe("website");
      expect(one(tags, "og:site_name", path)).toBe("Globeyear");
      expect(one(tags, "og:url", path)).toBe(path === "/" ? SITE : `${SITE}${path}`);

      const image = one(tags, "og:image", path);
      expect(image, `${path}: og:image`).toMatch(new RegExp(`^${SITE.replaceAll(".", "\\.")}/opengraph-image(\\?[\\w-]+)?$`));
      expect(one(tags, "og:image:width", path)).toBe("1200");
      expect(one(tags, "og:image:height", path)).toBe("630");
      expect(one(tags, "og:image:type", path)).toBe("image/png");
      expect(one(tags, "og:image:alt", path)).toMatch(/Globeyear/);

      expect(one(tags, "twitter:card", path)).toBe("summary_large_image");
      expect(one(tags, "twitter:title", path)).toBe(title);
      expect(one(tags, "twitter:description", path)).toBe(DESCRIPTION);
      expect(one(tags, "twitter:image", path)).toBe(image);

      // No address in any tag names another host, or plain http.
      for (const [key, values] of tags) {
        for (const value of values) if (/^[a-z]+:\/\//i.test(value)) expect(value, `${path}: ${key}`).toMatch(new RegExp(`^${SITE.replaceAll(".", "\\.")}(/|$)`));
      }
    });
  }

  test("the preview image answers 200 as a 1200 by 630 PNG, with the site's security headers", async ({ request }) => {
    const tags = metaTags(await (await request.get("/")).text());
    const image = new URL(one(tags, "og:image", "/"));
    // The tag's address is the live site's; the same path is fetched from the server under test.
    const response = await request.get(image.pathname + image.search);
    expect(response.status()).toBe(200);
    const headers = response.headers();
    expect(headers["content-type"]).toBe("image/png");
    expect(headers["x-content-type-options"]).toBe("nosniff");

    const png = await response.body();
    // The PNG signature, then the IHDR chunk, whose first eight bytes are the width and height, big-endian.
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(png.subarray(12, 16).toString("ascii")).toBe("IHDR");
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
    // Well under the limits the platforms set (5 MB on X, 8 MB on Facebook), and small enough for a slow phone.
    expect(png.length).toBeLessThan(300_000);
  });
});
