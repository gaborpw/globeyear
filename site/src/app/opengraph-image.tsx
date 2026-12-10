// The picture on a shared link's preview card (src/lib/page-metadata.ts), for every page of the site: a globe in the
// light theme's palette, Ink and wash (src/game/palette.ts), whatever theme the one sharing sees, with a graticule over
// a wash of colour that suggests land and is no land at all, beside the site's name. It shows no map of any day or set
// and no year, so it can never give an answer away. Built once at build time (no request data), as a 1200 by 630 PNG, in Next.js's own font: the site loads no font
// of its own (src/app/globals.css), and nothing is fetched from another host.
import { ImageResponse } from "next/og";
import { PALETTES } from "@/game/palette";
import { PREVIEW_ALT, PREVIEW_SIZE, SITE_NAME } from "@/lib/page-metadata";

export const alt = PREVIEW_ALT;
export const size = PREVIEW_SIZE;
export const contentType = "image/png";

const { sea, ink, paper, land } = PALETTES.light;
/** The page's own soft text, rule and accent colours (src/app/globals.css :root). */
const SOFT = "#5f5246";
const LINE = "#d7c9aa";
const ACCENT = "#8a4b2f";

/** The globe's radius and centre in the picture's left half. */
const R = 220;
const CX = 300;
const CY = 315;

/** Lines of the graticule every 30 degrees, seen from over the equator: meridians as ellipses, parallels as chords. */
const MERIDIANS = [30, 60].map((deg) => R * Math.sin((deg * Math.PI) / 180));
const PARALLELS = [-60, -30, 0, 30, 60].map((deg) => ({ y: R * Math.sin((deg * Math.PI) / 180), half: R * Math.cos((deg * Math.PI) / 180) }));

/**
 * Soft blots of the palette's land colours, blurred into washes. Their shapes are loose made-up curves in the globe's
 * own frame (centre 0,0), not any coastline.
 */
const WASHES: Array<{ d: string; fill: string; opacity: number }> = [
  { d: "M-150,-120 C-90,-185 10,-170 30,-110 C50,-50 -20,-30 -60,10 C-100,50 -170,30 -180,-30 C-188,-70 -175,-95 -150,-120 Z", fill: land[1], opacity: 0.6 },
  { d: "M40,-60 C90,-120 170,-90 175,-20 C180,40 130,60 100,110 C75,150 20,140 15,90 C10,40 0,-10 40,-60 Z", fill: land[2], opacity: 0.55 },
  { d: "M-110,70 C-60,40 -10,80 -20,130 C-30,175 -90,195 -130,165 C-165,140 -150,95 -110,70 Z", fill: land[0], opacity: 0.5 },
  { d: "M110,-170 C140,-190 185,-160 170,-130 C155,-105 115,-115 105,-135 C100,-150 100,-162 110,-170 Z", fill: land[3], opacity: 0.45 },
];

/** Room round the globe inside its drawing, so the blurred shadow fades out before the edge rather than at it. */
const MARGIN = 70;

function Globe() {
  const size = 2 * (R + MARGIN);
  const o = R + MARGIN;
  return (
    <svg width={size} height={size} viewBox={`${-o} ${-o} ${size} ${size}`} xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="sea" cx="38%" cy="34%" r="75%">
          <stop offset="0%" stopColor="#dbe4e7" />
          <stop offset="100%" stopColor={sea} />
        </radialGradient>
        <filter id="wash" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="9" />
        </filter>
        <filter id="shadow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="16" />
        </filter>
        <clipPath id="globe">
          <circle cx="0" cy="0" r={R} />
        </clipPath>
      </defs>
      {/* A wash of shadow under the globe, as ink bleeds on wet paper. */}
      <ellipse cx="10" cy="14" rx={R} ry={R} fill={ink} opacity="0.12" filter="url(#shadow)" />
      <circle cx="0" cy="0" r={R} fill="url(#sea)" />
      <g clipPath="url(#globe)">
        <g filter="url(#wash)">
          {WASHES.map((w) => (
            <path key={w.d} d={w.d} fill={w.fill} opacity={w.opacity} />
          ))}
        </g>
        <g fill="none" stroke={ink} strokeOpacity="0.32" strokeWidth="1.6">
          <line x1="0" y1={-R} x2="0" y2={R} />
          {MERIDIANS.map((rx) => (
            <ellipse key={rx} cx="0" cy="0" rx={rx} ry={R} />
          ))}
          {PARALLELS.map((p) => (
            <line key={p.y} x1={-p.half} y1={p.y} x2={p.half} y2={p.y} />
          ))}
        </g>
      </g>
      {/* The rim drawn twice, a little apart, as a pen goes round twice. */}
      <circle cx="1.5" cy="2" r={R} fill="none" stroke={ink} strokeOpacity="0.25" strokeWidth="2" />
      <circle cx="0" cy="0" r={R} fill="none" stroke={ink} strokeWidth="3" />
    </svg>
  );
}

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          background: `radial-gradient(circle at 30% 45%, #f4f0e7 0%, ${paper} 55%, #e2dbcc 100%)`,
          color: ink,
        }}
      >
        <div style={{ display: "flex", position: "absolute", left: CX - R - MARGIN, top: CY - R - MARGIN }}>
          <Globe />
        </div>
        <div style={{ display: "flex", flexDirection: "column", marginLeft: 600, width: 540 }}>
          <div style={{ fontSize: 112, lineHeight: 1, letterSpacing: -2 }}>{SITE_NAME}</div>
          <div style={{ width: 120, height: 3, background: LINE, marginTop: 34, marginBottom: 30 }} />
          {/* Broken by hand, so the line never leaves one word alone on the second. */}
          <div style={{ display: "flex", flexDirection: "column", fontSize: 42, lineHeight: 1.3, color: SOFT }}>
            <div>Guess the year</div>
            <div>of the world map</div>
          </div>
          <div style={{ fontSize: 28, marginTop: 44, color: ACCENT }}>globeyear.com</div>
        </div>
      </div>
    ),
    size,
  );
}
