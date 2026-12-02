// The globe's two palettes, the colour of each shape, and the palette the player picked, kept on the device.
// The colours are the prototype's (~/Globeyear/prototype/index.html, PALETTES), value for value: "Ink and wash" is
// the default and "Old atlas" the second choice (design section 17, item 3). This file reads no DOM at load, so the
// server and the unit tests can import it.

export type PaletteName = "ink-and-wash" | "old-atlas";

/** Sea, border ink, page, unclaimed land, and the eight colours the data build gives the countries (c 0 to 7). */
export type Palette = {
  readonly sea: string;
  readonly ink: string;
  readonly paper: string;
  readonly neutral: string;
  readonly land: readonly [string, string, string, string, string, string, string, string];
};

export const PALETTES: Readonly<Record<PaletteName, Palette>> = {
  "ink-and-wash": {
    sea: "#c3d0d6",
    ink: "#2f3540",
    paper: "#ece7dc",
    neutral: "#d3cfc6",
    land: ["#a4553f", "#5f7f5c", "#b8923a", "#476a85", "#8d5f6b", "#6c6294", "#4f8c80", "#b0703c"],
  },
  "old-atlas": {
    sea: "#cfd8cf",
    ink: "#4a3f33",
    paper: "#efe6d0",
    neutral: "#d8d2c2",
    land: ["#b5654a", "#7d8f5a", "#c9a24b", "#5f7f8e", "#a0736b", "#8a7a9c", "#6f9a86", "#c08552"],
  },
};

/** What each palette is called where the player picks one. */
export const PALETTE_LABELS: Readonly<Record<PaletteName, string>> = { "ink-and-wash": "Ink and wash", "old-atlas": "Old atlas" };

export const DEFAULT_PALETTE: PaletteName = "ink-and-wash";

/** The localStorage key the picked palette is kept under. */
export const PALETTE_KEY = "gy_palette";

export function isPaletteName(value: unknown): value is PaletteName {
  return typeof value === "string" && Object.hasOwn(PALETTES, value);
}

/** The colour `t` of the way from `hex` to `other` (both #rrggbb), as #rrggbb. The prototype's mix. */
export function mix(hex: string, other: string, t: number): string {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const a = rgb(hex), b = rgb(other);
  return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, "0")).join("");
}

/**
 * A shape's fill: its land colour; a dependent territory's (d 1) washed 55% towards the paper, so it reads lighter
 * than the country that rules it; the neutral for unclaimed land (c 8) or anything else that is not one of the eight.
 */
export function colourFor(palette: Palette, c: number, d: number): string {
  if (!Number.isInteger(c) || c < 0 || c >= palette.land.length) return palette.neutral;
  return d ? mix(palette.land[c], palette.paper, 0.55) : palette.land[c];
}

/**
 * How far a name's halo is mixed from the land under it towards the paper. Peter keeps the prototype's land colours,
 * and ink on five of the eight in each palette is under 3 to 1 (2.15 at worst), so the prototype's halo in the land's
 * own colour added nothing. A halo of the land washed half way to the paper is a pale tint of that land, as a printed
 * globe knocks out the colour round its lettering, not a white patch: the smallest step of 0.05 at which ink reaches
 * 4.5 to 1 on all eight colours of both palettes (at least 5.10 in Ink and wash, 4.67 in Old atlas; 0.45 gives 4.37).
 */
export const HALO_TO_PAPER = 0.5;

/**
 * How far a dependent territory's italic name is mixed from the ink towards its land, so it reads a touch lighter than
 * a country's. The prototype's 0.3 cannot reach 4.5 to 1 even on bare paper in Old atlas (4.37); 0.15 gives at least
 * 4.93 on its halo.
 */
export const TERRITORY_INK = 0.15;

/** The colours a name is set in on a shape: its letters, and the halo round them (see HALO_TO_PAPER). */
export function nameColours(palette: Palette, c: number, d: number, dependent: boolean): { ink: string; halo: string } {
  const under = colourFor(palette, c, d);
  return { ink: dependent ? mix(palette.ink, under, TERRITORY_INK) : palette.ink, halo: mix(under, palette.paper, HALO_TO_PAPER) };
}

type Reader = { getItem(key: string): string | null };
type Writer = { setItem(key: string, value: string): void };

/**
 * The device's localStorage, or null. Even reading `window.localStorage` can throw (a SecurityError when the browser
 * blocks storage for the site), so it is only ever touched inside a try.
 */
function deviceStorage(): (Reader & Writer) | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** The palette kept on this device, or Ink and wash when none is kept, it is not one we know, or storage is blocked. */
export function loadPalette(storage: Reader | null = deviceStorage()): PaletteName {
  try {
    const kept = storage?.getItem(PALETTE_KEY);
    return isPaletteName(kept) ? kept : DEFAULT_PALETTE;
  } catch {
    return DEFAULT_PALETTE;
  }
}

/** Keeps the palette on this device. False when storage is blocked or full: then the choice lasts only as long as the page. */
export function savePalette(name: PaletteName, storage: Writer | null = deviceStorage()): boolean {
  try {
    if (!storage) return false;
    storage.setItem(PALETTE_KEY, name);
    return true;
  } catch {
    return false;
  }
}
