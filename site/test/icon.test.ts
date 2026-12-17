// The site's icon (src/lib/icon-art.ts) and the committed favicon (src/app/favicon.ico, written by `npm run icons`,
// scripts/make-favicon.ts): the favicon is a well-formed ICO of PNGs at 16, 32 and 48 pixels, and it is exactly what
// the script writes from today's drawing, so a change to the drawing cannot leave a stale favicon behind. The drawing
// holds no text, fetches nothing and needs no font.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { iconSvg } from "../src/lib/icon-art";
import { FAVICON_PATH, FAVICON_SIZES, makeFavicon, packIco } from "../scripts/make-favicon";

/** The images an ICO file lists: each entry's width, height and the bytes it points at. */
function readIco(ico: Buffer): Array<{ width: number; height: number; data: Buffer }> {
  expect(ico.readUInt16LE(0), "reserved").toBe(0);
  expect(ico.readUInt16LE(2), "type: icon").toBe(1);
  const count = ico.readUInt16LE(4);
  return Array.from({ length: count }, (_, i) => {
    const entry = 6 + 16 * i;
    const length = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    expect(offset + length, `image ${i} inside the file`).toBeLessThanOrEqual(ico.length);
    return { width: ico.readUInt8(entry) || 256, height: ico.readUInt8(entry + 1) || 256, data: ico.subarray(offset, offset + length) };
  });
}

/** A PNG's width and height from its IHDR chunk, after checking its signature. */
function pngSize(png: Buffer): { width: number; height: number } {
  expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(png.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

describe("the favicon", () => {
  const committed = readFileSync(FAVICON_PATH);

  test("is an ICO of PNGs at 16, 32 and 48 pixels, each the size its entry says", () => {
    const images = readIco(committed);
    expect(images.map((image) => image.width)).toEqual([...FAVICON_SIZES]);
    for (const { width, height, data } of images) expect(pngSize(data)).toEqual({ width, height });
    // Small enough to cost nothing on a first visit.
    expect(committed.length).toBeLessThan(20_000);
  });

  test("is what `npm run icons` writes from today's drawing", async () => {
    const fresh = await makeFavicon();
    expect(fresh.equals(committed), "src/app/favicon.ico is stale: run `npm run icons` in site/ and commit it").toBe(true);
  });

  test("packIco writes 256 as 0 and refuses a size it cannot hold", () => {
    const png = Buffer.from("89504e470d0a1a0a", "hex");
    const ico = packIco([{ size: 256, png }]);
    expect(ico.readUInt8(6)).toBe(0);
    expect(ico.readUInt32LE(6 + 12)).toBe(22);
    expect(() => packIco([{ size: 512, png }])).toThrow(/1 to 256 pixels/);
  });
});

describe("the drawing", () => {
  test.each(["small", "large"] as const)("%s: no text, no font, nothing fetched", (detail) => {
    const svg = iconSvg(64, detail);
    expect(svg).not.toMatch(/<text|font|<image|href=/);
    // The only address in it is the SVG namespace.
    expect(svg.match(/https?:\/\/[^"]+/g)).toEqual(["http://www.w3.org/2000/svg"]);
  });

  test("leaves the corners clear unless it is given a background", () => {
    expect(iconSvg(32, "small")).not.toContain("<rect");
    expect(iconSvg(180, "large", "#ece7dc")).toContain('<rect x="-256" y="-256" width="512" height="512" fill="#ece7dc"/>');
  });
});
