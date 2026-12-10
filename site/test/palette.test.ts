// The globe's two palettes, one per theme, and the colour of a shape (src/game/palette.ts). The light one is the
// prototype's Ink and wash; the dark one came with the dark theme (Peter, 10 December 2026), when the palette menu and
// its second palette, Old atlas, went.
import { describe, expect, test } from "vitest";
import { PALETTES, colourFor, mix } from "../src/game/palette";
import type { Theme } from "../src/game/theme";
import { drawLabels, labelsFor } from "../src/components/globe/labels";
import { box, colourDistance, contrast, drawnNames, fixedMeasure, luminance, recordingContext, shape } from "./globe-fixtures";

const THEMES = Object.keys(PALETTES) as Theme[];

describe("colourFor", () => {
  const light = PALETTES.light;

  test("a country's colour is its land colour", () => {
    expect(colourFor(light, 2, 0)).toBe(light.land[2]);
  });

  test("a dependent territory's colour is its land colour washed 55% towards the palette's wash: in light, the paper", () => {
    const washed = colourFor(light, 2, 1);
    expect(washed).not.toBe(light.land[2]);
    expect(luminance(washed)).toBeGreaterThan(luminance(light.land[2]));
    expect(washed).toBe(mix(light.land[2], light.paper, 0.55));
    const dark = PALETTES.dark;
    expect(colourFor(dark, 2, 1)).toBe(mix(dark.land[2], dark.wash, 0.55));
  });

  test("unclaimed land (8) and anything past the eight colours is the neutral", () => {
    for (const theme of THEMES) {
      const p = PALETTES[theme];
      expect(colourFor(p, 8, 0)).toBe(p.neutral);
      expect(colourFor(p, 8, 1)).toBe(p.neutral);
      expect(colourFor(p, 9, 0)).toBe(p.neutral);
    }
  });

  test("mix goes from one colour to the other", () => {
    expect(mix("#000000", "#ffffff", 0)).toBe("#000000");
    expect(mix("#000000", "#ffffff", 1)).toBe("#ffffff");
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
  });
});

describe("the palettes", () => {
  test("are a light one and a dark one", () => {
    expect(THEMES).toEqual(["light", "dark"]);
  });

  test("the light one is the prototype's Ink and wash, value for value, drawn as before", () => {
    expect(PALETTES.light).toEqual({
      sea: "#c3d0d6", ink: "#2f3540", paper: "#ece7dc", neutral: "#d3cfc6",
      land: ["#a4553f", "#5f7f5c", "#b8923a", "#476a85", "#8d5f6b", "#6c6294", "#4f8c80", "#b0703c"],
      // what the prototype drew with the same colours: borders in the ink, dependencies washed towards the paper, its
      // light and shadow on the ball
      border: "#2f3540", wash: "#ece7dc", shine: "rgba(255,250,235,0.16)", shadow: "rgba(40,30,20,0.22)",
    });
  });

  test.each(THEMES)("%s has eight land colours, all different", (theme) => {
    const { land } = PALETTES[theme];
    expect(land).toHaveLength(8);
    expect(new Set(land.map((c) => c.toLowerCase())).size).toBe(8);
  });

  // A record, not a rule: the prototype's land colours against the ink, which Peter keeps as they are. Ink on these
  // fills alone would be under 3 to 1 for five colours, so a name is not set on the bare fill: it has a light halo (the
  // next describe, which checks what is drawn).
  test("the measured contrast of each light land colour against the ink, as the prototype has them", () => {
    const { land, ink } = PALETTES.light;
    // Under 3 to 1: land 0, 1, 3, 4 and 5 (2.15 to 2.74).
    expect(land.map((c) => Number(contrast(c, ink).toFixed(2)))).toEqual([2.32, 2.74, 4.23, 2.15, 2.34, 2.24, 3.17, 3.07]);
  });
});

// What a name is drawn in, as the canvas is asked to draw it: its letters' fill against its halo, the colour right
// round every letter. WCAG 2's 4.5 to 1 for ordinary text, asked of every name: most are small, and the big ones
// meet it too, though large text would need only 3 to 1.
describe("a name reads on every land colour", () => {
  const cases = THEMES.flatMap((theme) => [{ theme, d: 0 as const, kind: "a country" }, { theme, d: 1 as const, kind: "a dependency, in its tint and in italic" }]);
  test.each(cases)("$theme, $kind: letters and halo at least 4.5 to 1 on all eight land colours", ({ theme, d }) => {
    const palette = PALETTES[theme];
    for (let c = 0; c < palette.land.length; c++) {
      const labels = labelsFor([shape([box(-5, -5, 5, 5)], c, d)], [{ name: "Landa", ruler: d ? "France" : null }], fixedMeasure);
      const rec = recordingContext(400);
      drawLabels(rec.ctx, labels, { lon: 0, lat: 0, zoom: 2, size: 400 }, palette);
      const where = `${theme} land ${c} (${palette.land[c]})${d ? " washed" : ""}`;
      expect(drawnNames(rec.texts).map((n) => n.text), where).toEqual([d ? "Landa(Fr.)" : "LANDA"]);
      expect(rec.halos.length, where).toBeGreaterThan(0);
      for (const letter of rec.texts) for (const halo of rec.halos) {
        expect(contrast(letter.style as string, halo.style as string), `${where}: ${letter.style} on ${halo.style}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

// The map has to read in either theme: every country apart from the sea and from its neighbours (the data build gives
// neighbours different colours), a ruled territory apart from the country ruling it, land nobody holds apart from both,
// and the borders visible on every fill. The bounds are the light palette's own worst cases, rounded down, except
// where the light one is weaker than the dark (a ruled territory against the sea, 12; unclaimed land against it, 9.9).
describe("the globe reads in both themes", () => {
  const all = (p: (typeof PALETTES)[Theme]) => ({ land: [...p.land], washed: p.land.map((_, c) => colourFor(p, c, 1)) });

  test.each(THEMES)("%s: countries, ruled territories and unclaimed land stand apart from the sea", (theme) => {
    const p = PALETTES[theme];
    const { land, washed } = all(p);
    for (const c of land) expect(colourDistance(c, p.sea), `${theme} ${c} on the sea`).toBeGreaterThanOrEqual(20);
    for (const c of washed) expect(colourDistance(c, p.sea), `${theme} ruled ${c} on the sea`).toBeGreaterThanOrEqual(11);
    expect(colourDistance(p.neutral, p.sea), `${theme} unclaimed on the sea`).toBeGreaterThanOrEqual(9);
  });

  test.each(THEMES)("%s: the eight colours stand apart, and each ruled tint from its own colour and from unclaimed land", (theme) => {
    const p = PALETTES[theme];
    const { land, washed } = all(p);
    for (let i = 0; i < 8; i++) {
      for (let j = i + 1; j < 8; j++) expect(colourDistance(land[i], land[j]), `${theme} ${land[i]} and ${land[j]}`).toBeGreaterThanOrEqual(14);
      expect(colourDistance(land[i], washed[i]), `${theme} ${land[i]} and its tint ${washed[i]}`).toBeGreaterThanOrEqual(10);
      // the Credits page calls it "a lighter tint of its ruler's colour", in either theme
      expect(luminance(washed[i]), `${theme} tint ${washed[i]} lighter than ${land[i]}`).toBeGreaterThan(luminance(land[i]));
      expect(colourDistance(washed[i], p.neutral), `${theme} tint ${washed[i]} and unclaimed`).toBeGreaterThanOrEqual(12);
      expect(colourDistance(land[i], p.neutral), `${theme} ${land[i]} and unclaimed`).toBeGreaterThanOrEqual(20);
    }
  });

  test.each(THEMES)("%s: the borders show on every fill", (theme) => {
    const p = PALETTES[theme];
    const { land, washed } = all(p);
    for (const c of [...land, ...washed, p.neutral]) expect(contrast(p.border, c), `${theme} border on ${c}`).toBeGreaterThanOrEqual(1.7);
  });

  test("the dark globe is dark: its sea and paper darker than any land, its names light on dark halos", () => {
    const p = PALETTES.dark;
    const darkest = Math.min(...p.land.map(luminance), luminance(p.neutral));
    expect(luminance(p.sea)).toBeLessThan(darkest);
    expect(luminance(p.paper)).toBeLessThan(darkest);
    expect(luminance(p.ink)).toBeGreaterThan(0.5);
  });
});
