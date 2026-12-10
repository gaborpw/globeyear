// The page's colours in each theme (src/app/globals.css): the light theme's in :root, the dark theme's twice, once for a
// device set to dark with no choice made against it and once for a player who chose dark (src/game/theme.ts). These
// check that the two dark sets are the same, that both themes set every colour, that the page's paper and ink are the
// globe's (src/game/palette.ts: the globe's names are set on halos washed towards that paper), and that every text
// colour reaches WCAG 2's 4.5 to 1 on what it is set on.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { PALETTES, mix } from "../src/game/palette";
import { contrast } from "./globe-fixtures";

const css = readFileSync(fileURLToPath(new URL("../src/app/globals.css", import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The declarations of the first rule whose selector is exactly `selector`, as name to value. */
function block(selector: string): Map<string, string> {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no rule for ${selector} in globals.css`);
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  return new Map(body.split(";").map((d) => d.trim()).filter(Boolean).map((d) => {
    const colon = d.indexOf(":");
    return [d.slice(0, colon).trim(), d.slice(colon + 1).trim()];
  }));
}

const light = block(":root");
const chosenDark = block(':root[data-theme="dark"]');
const deviceDark = block(':root:not([data-theme="light"])');

const THEMES = { light, dark: chosenDark };
const colour = (theme: keyof typeof THEMES, name: string) => {
  const value = THEMES[theme].get(`--${name}`);
  expect(value, `--${name} in ${theme}`).toMatch(/^#[0-9a-f]{6}$/);
  return value!;
};

test("a device set to dark and a player who chose dark get the same colours", () => {
  // the device's set applies only under the device's dark setting
  expect(css).toMatch(/@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme="light"\]\) \{/);
  expect([...deviceDark]).toEqual([...chosenDark]);
});

test("both themes set the same colours, and the colour scheme of the browser's own parts", () => {
  expect([...chosenDark.keys()]).toEqual([...light.keys()]);
  expect(light.get("color-scheme")).toBe("light");
  expect(chosenDark.get("color-scheme")).toBe("dark");
});

test("the page's paper and ink are the globe's", () => {
  for (const theme of ["light", "dark"] as const) {
    expect(colour(theme, "paper")).toBe(PALETTES[theme].paper);
    expect(colour(theme, "ink")).toBe(PALETTES[theme].ink);
  }
});

test("the round's button shows the moon in the light theme and the sun in the dark one", () => {
  expect([light.get("--in-light"), light.get("--in-dark")]).toEqual(["block", "none"]);
  expect([chosenDark.get("--in-light"), chosenDark.get("--in-dark")]).toEqual(["none", "block"]);
});

describe.each(["light", "dark"] as const)("the %s theme's text", (theme) => {
  const c = (name: string) => colour(theme, name);

  test("the ink, the soft grey and the accent read on the page and on a card", () => {
    for (const fg of ["ink", "soft", "accent", "error"]) {
      for (const bg of ["paper", "card"]) expect(contrast(c(fg), c(bg)), `--${fg} on --${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    // the round's buttons over the globe: the card 70% over the page
    expect(contrast(c("soft"), mix(c("paper"), c("card"), 0.7)), "--soft on a button over the page").toBeGreaterThanOrEqual(4.5);
  });

  test("words on the accent (Guess, Share, the full calendar squares) read", () => {
    expect(contrast(c("on-accent"), c("accent"))).toBeGreaterThanOrEqual(4.5);
  });

  // Calendar.module.css: a day's square is the card with the accent mixed in by its score's squares, the ink on the
  // first eight shades and the accent's own text colour on the last three
  test("a day's score reads on every shade of the calendar", () => {
    for (const share of [5, 9, 14, 20, 27, 35, 45, 55]) {
      expect(contrast(c("ink"), mix(c("card"), c("accent"), share / 100)), `--ink on ${share}% accent`).toBeGreaterThanOrEqual(4.5);
    }
    for (const share of [88, 94, 100]) {
      expect(contrast(c("on-accent"), mix(c("card"), c("accent"), share / 100)), `--on-accent on ${share}% accent`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
