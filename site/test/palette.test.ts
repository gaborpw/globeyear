// The two palettes, the colour of a shape, and the palette kept on the device (src/game/palette.ts).
import { describe, expect, test } from "vitest";
import { DEFAULT_PALETTE, PALETTES, PALETTE_KEY, PALETTE_LABELS, colourFor, loadPalette, mix, savePalette } from "../src/game/palette";
import type { PaletteName } from "../src/game/palette";
import { drawLabels, labelsFor } from "../src/components/globe/labels";
import { box, contrast, drawnNames, fixedMeasure, luminance, recordingContext, shape } from "./globe-fixtures";

const NAMES = Object.keys(PALETTES) as PaletteName[];

describe("colourFor", () => {
  const ink = PALETTES["ink-and-wash"];

  test("a country's colour is its land colour", () => {
    expect(colourFor(ink, 2, 0)).toBe(ink.land[2]);
  });

  test("a dependent territory's colour is its land colour washed 55% towards the paper: different and lighter", () => {
    const washed = colourFor(ink, 2, 1);
    expect(washed).not.toBe(ink.land[2]);
    expect(luminance(washed)).toBeGreaterThan(luminance(ink.land[2]));
    expect(washed).toBe(mix(ink.land[2], ink.paper, 0.55));
  });

  test("unclaimed land (8) and anything past the eight colours is the neutral", () => {
    expect(colourFor(ink, 8, 0)).toBe(ink.neutral);
    expect(colourFor(ink, 8, 1)).toBe(ink.neutral);
    expect(colourFor(ink, 9, 0)).toBe(ink.neutral);
  });

  test("mix goes from one colour to the other", () => {
    expect(mix("#000000", "#ffffff", 0)).toBe("#000000");
    expect(mix("#000000", "#ffffff", 1)).toBe("#ffffff");
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
  });
});

describe("the palettes", () => {
  test("are the prototype's two, value for value", () => {
    expect(PALETTES).toEqual({
      "ink-and-wash": {
        sea: "#c3d0d6", ink: "#2f3540", paper: "#ece7dc", neutral: "#d3cfc6",
        land: ["#a4553f", "#5f7f5c", "#b8923a", "#476a85", "#8d5f6b", "#6c6294", "#4f8c80", "#b0703c"],
      },
      "old-atlas": {
        sea: "#cfd8cf", ink: "#4a3f33", paper: "#efe6d0", neutral: "#d8d2c2",
        land: ["#b5654a", "#7d8f5a", "#c9a24b", "#5f7f8e", "#a0736b", "#8a7a9c", "#6f9a86", "#c08552"],
      },
    });
    expect(DEFAULT_PALETTE).toBe("ink-and-wash");
    expect(PALETTE_LABELS).toEqual({ "ink-and-wash": "Ink and wash", "old-atlas": "Old atlas" });
  });

  test.each(NAMES)("%s has eight land colours, all different", (name) => {
    const { land } = PALETTES[name];
    expect(land).toHaveLength(8);
    expect(new Set(land.map((c) => c.toLowerCase())).size).toBe(8);
  });

  // A record, not a rule: the prototype's land colours against the ink, which Peter keeps as they are. Ink on these
  // fills alone would be under 3 to 1 for five colours in each palette, so a name is not set on the bare fill: it has
  // a light halo (the next describe, which checks what is drawn).
  test("the measured contrast of each land colour against the ink, as the prototype has them", () => {
    const measured = Object.fromEntries(NAMES.map((name) => [name, PALETTES[name].land.map((c) => Number(contrast(c, PALETTES[name].ink).toFixed(2)))]));
    // Under 3 to 1: Ink and wash land 0, 1, 3, 4 and 5 (2.15 to 2.74); Old atlas land 0, 1, 3, 4 and 5 (2.40 to 2.90).
    expect(measured).toEqual({
      "ink-and-wash": [2.32, 2.74, 4.23, 2.15, 2.34, 2.24, 3.17, 3.07],
      "old-atlas": [2.4, 2.9, 4.27, 2.4, 2.52, 2.61, 3.24, 3.28],
    });
  });
});

// What a name is drawn in, as the canvas is asked to draw it: its letters' fill against its halo, the colour right
// round every letter. WCAG 2's 4.5 to 1 for ordinary text, asked of every name: most are small, and the big ones
// meet it too, though large text would need only 3 to 1.
describe("a name reads on every land colour", () => {
  const cases = NAMES.flatMap((name) => [{ name, d: 0 as const, kind: "a country" }, { name, d: 1 as const, kind: "a dependency, lighter and in italic" }]);
  test.each(cases)("$name, $kind: letters and halo at least 4.5 to 1 on all eight land colours", ({ name, d }) => {
    const palette = PALETTES[name];
    for (let c = 0; c < palette.land.length; c++) {
      const labels = labelsFor([shape([box(-5, -5, 5, 5)], c, d)], [{ name: "Landa", ruler: d ? "France" : null }], fixedMeasure);
      const rec = recordingContext(400);
      drawLabels(rec.ctx, labels, { lon: 0, lat: 0, zoom: 2, size: 400 }, palette);
      const where = `${name} land ${c} (${palette.land[c]})${d ? " washed" : ""}`;
      expect(drawnNames(rec.texts).map((n) => n.text), where).toEqual([d ? "Landa(Fr.)" : "LANDA"]);
      expect(rec.halos.length, where).toBeGreaterThan(0);
      for (const letter of rec.texts) for (const halo of rec.halos) {
        expect(contrast(letter.style as string, halo.style as string), `${where}: ${letter.style} on ${halo.style}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("the palette kept on the device", () => {
  /** A storage that holds what it is given, like localStorage. */
  function memory(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
  }
  /** A storage that throws on every use, as localStorage does when the browser blocks it. */
  const blocked = {
    getItem: (): string | null => { throw new Error("SecurityError"); },
    setItem: (): void => { throw new Error("QuotaExceededError"); },
  };

  test("is kept under gy_palette", () => {
    expect(PALETTE_KEY).toBe("gy_palette");
    const store = memory();
    expect(savePalette("old-atlas", store)).toBe(true);
    expect(store.data.get("gy_palette")).toBe("old-atlas");
    expect(loadPalette(store)).toBe("old-atlas");
  });

  test("is Ink and wash when unset, unknown or unreadable", () => {
    expect(loadPalette(memory())).toBe("ink-and-wash");
    expect(loadPalette(memory({ gy_palette: "neon" }))).toBe("ink-and-wash");
    expect(loadPalette(memory({ gy_palette: "constructor" }))).toBe("ink-and-wash");
    expect(loadPalette(blocked)).toBe("ink-and-wash");
    expect(loadPalette(null)).toBe("ink-and-wash");
  });

  test("saving to a blocked storage does not throw, and says it was not kept", () => {
    expect(savePalette("old-atlas", blocked)).toBe(false);
    expect(savePalette("old-atlas", null)).toBe(false);
  });
});
