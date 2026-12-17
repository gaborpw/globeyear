// The home-screen icon an iPhone or iPad uses when a player adds the site to it (Next.js's apple-icon file convention):
// the globe of the preview card (src/lib/icon-art.ts), the large drawing, 180 pixels square, on the light theme's paper.
// The square is filled because iOS puts black behind a transparent icon, and it rounds the corners itself, so the
// globe keeps clear of them. Built once at build time (no request data), like the preview picture.
import { ImageResponse } from "next/og";
import { PALETTES } from "@/game/palette";
import { iconDataUrl } from "@/lib/icon-art";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex" }}>
        <img src={iconDataUrl(size.width, "large", PALETTES.light.paper)} width={size.width} height={size.height} alt="" />
      </div>
    ),
    size,
  );
}
