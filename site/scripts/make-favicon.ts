// `npm run icons`: writes src/app/favicon.ico, the icon a browser asks for at /favicon.ico (a tab with no other icon,
// a bookmark, a feed reader), from the drawing in src/lib/icon-art.ts. Next.js serves a favicon only as a committed
// file (it cannot generate one the way src/app/icon.tsx does), so run this again after changing the drawing:
// test/icon.test.ts fails while the committed file differs from what this writes.
//
// The file holds the small drawing at 16, 32 and 48 pixels, each as a PNG, which every browser that reads .ico files
// today takes (the ICO format allows PNG entries since Windows Vista). Each PNG is drawn by Next.js's own ImageResponse,
// the renderer src/app/icon.tsx uses, so the favicon and the tab icon come out the same.
// Run by Node's built-in TypeScript support (`node scripts/make-favicon.ts`), so it uses erasable syntax only and
// imports our own files with their .ts extension.
import { writeFile } from "node:fs/promises";
import { createElement } from "react";
// "next/og.js", not "next/og": Next.js has no exports map, so Node needs the file's own name.
import { ImageResponse } from "next/og.js";
import { iconDataUrl } from "../src/lib/icon-art.ts";
import type { IconDetail } from "../src/lib/icon-art.ts";

/** The sizes in the favicon, in pixels: a tab (16), a high-density tab (32), and Windows' and search results' 48. */
export const FAVICON_SIZES = [16, 32, 48] as const;

/** Where the favicon goes: Next.js serves src/app/favicon.ico at /favicon.ico. */
export const FAVICON_PATH = new URL("../src/app/favicon.ico", import.meta.url);

/** The drawing as a PNG, `size` pixels square, as ImageResponse draws it. */
export async function renderPng(size: number, detail: IconDetail, background?: string): Promise<Buffer> {
  const element = createElement(
    "div",
    { style: { width: "100%", height: "100%", display: "flex" } },
    createElement("img", { src: iconDataUrl(size, detail, background), width: size, height: size, alt: "" }),
  );
  return Buffer.from(await new ImageResponse(element, { width: size, height: size }).arrayBuffer());
}

/**
 * An ICO file holding each PNG as it is: a 6-byte header (reserved 0, type 1 for an icon, the count), a 16-byte entry
 * per image (width and height, with 0 meaning 256; no palette; 1 plane; 32 bits; the PNG's length and where it starts),
 * then the PNGs. All numbers little-endian.
 */
export function packIco(images: Array<{ size: number; png: Buffer }>): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map(({ size, png }) => {
    if (!Number.isInteger(size) || size < 1 || size > 256) throw new Error(`an icon is 1 to 256 pixels, not ${size}`);
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size % 256, 0);
    entry.writeUInt8(size % 256, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += png.length;
    return entry;
  });
  return Buffer.concat([header, ...entries, ...images.map((image) => image.png)]);
}

/** The favicon's bytes, as this script writes them. */
export async function makeFavicon(): Promise<Buffer> {
  const images = [];
  for (const size of FAVICON_SIZES) images.push({ size, png: await renderPng(size, "small") });
  return packIco(images);
}

if (import.meta.main) {
  const ico = await makeFavicon();
  await writeFile(FAVICON_PATH, ico);
  console.log(`Wrote ${FAVICON_PATH.pathname} (${ico.length} bytes; ${FAVICON_SIZES.join(", ")} pixels).`);
}
