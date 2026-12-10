// The globe's two palettes, one for each theme (theme.ts), and the colour of each shape. The light one is the
// prototype's "Ink and wash" (~/Globeyear/prototype/index.html, PALETTES), value for value, drawn as the prototype drew
// it. The dark one came with the dark theme (Peter, 10 December 2026): the same eight colours, a tenth of the way to
// the night paper, on a dark sea. Until then a menu also offered the prototype's second palette, "Old atlas"; it is
// gone. This file reads no DOM, so the server and the unit tests can import it.
import type { Theme } from "./theme";

/**
 * Sea; ink (the names, and the rim); paper (the page under the globe, which names' halos are washed towards); unclaimed
 * land; the eight colours the data build gives the countries (c 0 to 7); what a dependent territory's colour is washed
 * towards (wash); the borders between shapes (border; the coast is drawn half way from it to the sea); and the light
 * and shadow that make the disc read as a ball (shine, shadow).
 */
export type Palette = {
  readonly sea: string;
  readonly ink: string;
  readonly paper: string;
  readonly neutral: string;
  readonly land: readonly [string, string, string, string, string, string, string, string];
  readonly wash: string;
  readonly border: string;
  readonly shine: string;
  readonly shadow: string;
};

export const PALETTES: Readonly<Record<Theme, Palette>> = {
  // Ink and wash. Borders in the ink and dependencies washed towards the paper, as the prototype drew them.
  light: {
    sea: "#c3d0d6",
    ink: "#2f3540",
    paper: "#ece7dc",
    neutral: "#d3cfc6",
    land: ["#a4553f", "#5f7f5c", "#b8923a", "#476a85", "#8d5f6b", "#6c6294", "#4f8c80", "#b0703c"],
    wash: "#ece7dc",
    border: "#2f3540",
    shine: "rgba(255,250,235,0.16)",
    shadow: "rgba(40,30,20,0.22)",
  },
  // Its night version. The names are light, so the borders have a dark colour of their own; and a dependency is washed
  // towards a warm grey rather than the near-black paper, which would sink it into the sea: it reads as its ruler's
  // colour faded, and stays clear of the sea and of unclaimed land. test/palette.test.ts checks every name reaches 4.5
  // to 1 on its halo and every colour stands apart as far as the light palette's do.
  dark: {
    sea: "#1c2a33",
    ink: "#ece4d4",
    paper: "#1a1b1f",
    neutral: "#3f3e3a",
    land: ["#964f3c", "#587556", "#a88637", "#43627b", "#825863", "#645b88", "#4a8176", "#a16839"],
    wash: "#9a958a",
    border: "#111215",
    shine: "rgba(255,250,235,0.06)",
    shadow: "rgba(0,0,0,0.35)",
  },
};

/** The colour `t` of the way from `hex` to `other` (both #rrggbb), as #rrggbb. The prototype's mix. */
export function mix(hex: string, other: string, t: number): string {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const a = rgb(hex), b = rgb(other);
  return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, "0")).join("");
}

/**
 * A shape's fill: its land colour; a dependent territory's (d 1) washed 55% towards the palette's wash (the paper in
 * the light theme), so it reads as a paler tint of the country that rules it; the neutral for unclaimed land (c 8) or
 * anything else that is not one of the eight.
 */
export function colourFor(palette: Palette, c: number, d: number): string {
  if (!Number.isInteger(c) || c < 0 || c >= palette.land.length) return palette.neutral;
  return d ? mix(palette.land[c], palette.wash, 0.55) : palette.land[c];
}

/**
 * How far a name's halo is mixed from the land under it towards the paper. Peter keeps the prototype's land colours,
 * and ink on five of the eight is under 3 to 1 (2.15 at worst), so the prototype's halo in the land's own colour added
 * nothing. A halo of the land washed half way to the paper is a tint of that land, as a printed globe knocks out the
 * colour round its lettering, not a patch of paper: pale in the light theme, dark in the dark one. Half way was the
 * smallest step of 0.05 at which ink reached 4.5 to 1 on all eight colours of both palettes the menu offered until 10
 * December 2026 (Old atlas needed it); it is kept so the names look as they did, and gives at least 5.10 to 1 in the
 * light theme and 6.11 in the dark (test/palette.test.ts checks every name drawn).
 */
export const HALO_TO_PAPER = 0.5;

/**
 * How far a dependent territory's italic name is mixed from the ink towards its land, so it reads a touch lighter than
 * a country's. The prototype's 0.3 falls short of 4.5 to 1 on its halo (4.27 in the light theme); 0.15 gives at least
 * 5.69 in the light theme and 5.17 in the dark.
 */
export const TERRITORY_INK = 0.15;

/** The colours a name is set in on a shape: its letters, and the halo round them (see HALO_TO_PAPER). */
export function nameColours(palette: Palette, c: number, d: number, dependent: boolean): { ink: string; halo: string } {
  const under = colourFor(palette, c, d);
  return { ink: dependent ? mix(palette.ink, under, TERRITORY_INK) : palette.ink, halo: mix(under, palette.paper, HALO_TO_PAPER) };
}
