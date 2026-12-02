// The two palettes, the colour of a shape, and the palette kept on the device (src/game/palette.ts).
import { describe, expect, test } from "vitest";
import { DEFAULT_PALETTE, PALETTES, PALETTE_KEY, PALETTE_LABELS, colourFor, loadPalette, mix, savePalette } from "../src/game/palette";
import type { PaletteName } from "../src/game/palette";

/** WCAG 2 relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}
/** WCAG 2 contrast ratio of two colours, 1 to 21. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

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

  // The rule the plan asks for. The prototype's colours do not all meet it, and the task says not to change them but to
  // report it, so this is marked as failing on purpose: it passes while at least one colour is under 3 to 1, and turns
  // red (asking for `test.fails` to be dropped) once every colour meets the rule. The measured values are pinned in
  // the next test.
  test.fails("every land colour has a contrast of at least 3 to 1 against the ink (fails today: see the next test)", () => {
    for (const name of NAMES) {
      const { land, ink } = PALETTES[name];
      for (const c of land) expect(contrast(c, ink), `${name} ${c}`).toBeGreaterThanOrEqual(3);
    }
  });

  test("the measured contrast of each land colour against the ink, as the prototype has them", () => {
    const measured = Object.fromEntries(NAMES.map((name) => [name, PALETTES[name].land.map((c) => Number(contrast(c, PALETTES[name].ink).toFixed(2)))]));
    // Under 3 to 1: Ink and wash land 0, 1, 3, 4 and 5 (2.15 to 2.74); Old atlas land 0, 1, 3, 4 and 5 (2.40 to 2.90).
    expect(measured).toEqual({
      "ink-and-wash": [2.32, 2.74, 4.23, 2.15, 2.34, 2.24, 3.17, 3.07],
      "old-atlas": [2.4, 2.9, 4.27, 2.4, 2.52, 2.61, 3.24, 3.28],
    });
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
