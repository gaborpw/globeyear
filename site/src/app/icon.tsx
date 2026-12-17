// The site's icon for the browser's tab, bookmarks and history (Next.js's icon file convention): the globe of the
// preview card, drawn in src/lib/icon-art.ts. Two sizes, each a PNG with transparent corners: 32 pixels, the small
// drawing, for the tab; 192, the large one, which Chrome on Android takes for a shortcut added to the home screen
// (iPhones take src/app/apple-icon.tsx). Built once at build time (no request data), like the preview picture.
// /favicon.ico is the same small drawing, as a committed file (src/app/favicon.ico, `npm run icons`).
import { ImageResponse } from "next/og";
import { iconDataUrl } from "@/lib/icon-art";
import type { IconDetail } from "@/lib/icon-art";

export const contentType = "image/png";

/** Each size, by its address: /icon/32 and /icon/192. */
const SIZES: Record<string, { px: number; detail: IconDetail }> = {
  "32": { px: 32, detail: "small" },
  "192": { px: 192, detail: "large" },
};

export function generateImageMetadata() {
  return Object.entries(SIZES).map(([id, { px }]) => ({ id, contentType, size: { width: px, height: px } }));
}

export default async function Icon({ id }: { id: Promise<string | number> }) {
  const { px, detail } = SIZES[String(await id)] ?? SIZES["32"];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex" }}>
        <img src={iconDataUrl(px, detail)} width={px} height={px} alt="" />
      </div>
    ),
    { width: px, height: px },
  );
}
