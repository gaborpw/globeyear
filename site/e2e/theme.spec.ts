// The light and dark themes in a real browser (Peter, 10 December 2026: "get rid of the color change, we should just
// add a dark mode theme"; then: the site follows the device, and a round button where the palette menu was overrides
// it). Chromium's colour scheme is set per test with emulateMedia, as a phone's dark setting would be.
//
// What is checked: the site follows the device's setting and changes with it while open; the button picks the other
// theme, kept after a reload and put on the page before any of the site's script files run (so no flash of the wrong
// theme); pressing back to the device's own theme, or the device coming round to the one chosen, keeps nothing; the
// palette menu and Old atlas are gone, an Old atlas kept by an earlier visit included; the pages round the game take
// the theme too; and the header holds the title and its four tools on a 320 or 375 px phone in either theme, against
// the server with sign-in on (playwright.config.ts), the one that draws the account button.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { signInURL } from "../playwright.config";
import { PALETTES } from "../src/game/palette";

type Box = { x: number; y: number; width: number; height: number };

/** A #rrggbb colour as getComputedStyle writes it. */
const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
const LIGHT = rgb(PALETTES.light.paper);
const DARK = rgb(PALETTES.dark.paper);

/** The page's ground colour, as drawn. */
const ground = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const kept = (page: Page) => page.evaluate(() => ({ choice: localStorage.getItem("gy_theme"), attribute: document.documentElement.dataset.theme ?? null }));
/** The browser's bar colour each theme-color tag asks for, in the page's order, with the device setting it is for. */
const bar = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map((m) => `${m.media} ${m.content}`));
const DEVICE_BAR = [`(prefers-color-scheme: light) ${PALETTES.light.paper}`, `(prefers-color-scheme: dark) ${PALETTES.dark.paper}`];
const themeButton = (page: Page) => page.locator("header").getByRole("button", { name: "Dark theme", exact: true });

async function openRound(page: Page, path = "/") {
  await page.addInitScript(() => (localStorage.setItem("gy_seen_howto", "1"), localStorage.setItem("gy_seen_howto_all", "1")));
  await page.goto(path);
  await expect(page.getByRole("textbox", { name: "Year" })).toBeVisible();
}

test("the site follows the device's setting, and changes with it while the page is open", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openRound(page);
  expect(await ground(page)).toBe(DARK);
  await expect(themeButton(page)).toHaveAttribute("aria-pressed", "true");
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => ground(page)).toBe(LIGHT);
  await expect(themeButton(page)).toHaveAttribute("aria-pressed", "false");
  expect(await kept(page)).toEqual({ choice: null, attribute: null });
});

test("the button picks the other theme; it is kept after a reload and on the page before any script file runs", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openRound(page);
  const button = themeButton(page);
  // a round 44 px button where the palette menu was: first of the header's tools
  const own = (await button.boundingBox())!;
  expect(own.width).toBeGreaterThanOrEqual(44);
  expect(own.height).toBeGreaterThanOrEqual(44);
  expect(own.x + own.width).toBeLessThanOrEqual((await page.getByRole("button", { name: "Stats", exact: true }).boundingBox())!.x);
  await expect(button).toHaveAttribute("aria-pressed", "false");

  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => ground(page)).toBe(DARK);
  expect(await kept(page)).toEqual({ choice: "dark", attribute: "dark" });

  await page.reload();
  await expect(page.getByRole("textbox", { name: "Year" })).toBeVisible();
  expect(await ground(page)).toBe(DARK);
  await expect(themeButton(page)).toHaveAttribute("aria-pressed", "true");

  // No flash of the light theme: with every one of the site's script files refused, only the fixed script in the
  // page's head can have put the choice on the page, and it is there, so it is there before the page is first drawn.
  // The browser's bar too: both theme-color tags ask for the dark paper, though the device is light.
  await page.route("**/_next/static/**/*.js", (route) => route.abort());
  await page.goto("/credits");
  expect(await kept(page)).toEqual({ choice: "dark", attribute: "dark" });
  expect(await ground(page)).toBe(DARK);
  expect(await bar(page)).toEqual([`(prefers-color-scheme: light) ${PALETTES.dark.paper}`, `(prefers-color-scheme: dark) ${PALETTES.dark.paper}`]);
});

test("with no choice kept, the browser's bar follows the device: each theme-color tag keeps its own theme's paper", async ({ page }) => {
  await page.route("**/_next/static/**/*.js", (route) => route.abort());
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto("/credits");
    expect(await bar(page), colorScheme).toEqual(DEVICE_BAR);
  }
});

test("a dark choice on a light device works the other way round too, from the device's dark", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openRound(page);
  await themeButton(page).click();
  await expect.poll(() => ground(page)).toBe(LIGHT);
  expect(await kept(page)).toEqual({ choice: "light", attribute: "light" });
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Year" })).toBeVisible();
  expect(await ground(page)).toBe(LIGHT);
});

test("choosing the device's own theme keeps nothing, and so does the device coming round to the one chosen", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openRound(page);
  const button = themeButton(page);
  // pressed twice: back to the device's light, nothing kept
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  expect(await kept(page)).toEqual({ choice: null, attribute: null });
  expect(await ground(page)).toBe(LIGHT);

  // dark chosen, then the device turns dark too: the choice is dropped, and the site follows the device again
  await button.click();
  expect(await kept(page)).toEqual({ choice: "dark", attribute: "dark" });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => kept(page)).toEqual({ choice: null, attribute: null });
  expect(await ground(page)).toBe(DARK);
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => ground(page)).toBe(LIGHT);
  await expect(button).toHaveAttribute("aria-pressed", "false");
});

test("the palette menu and Old atlas are gone, and an Old atlas kept by an earlier visit gives the default light theme", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("gy_palette", "old-atlas"); } });
  await openRound(page);
  await expect(page.getByRole("combobox")).toHaveCount(0);
  await expect(page.getByLabel("Colours")).toHaveCount(0);
  await expect(page.getByText(/Old atlas|Ink and wash/)).toHaveCount(0);
  expect(await ground(page)).toBe(LIGHT);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("gy_palette"))).toBeNull();
  // the header's tools: the theme button, Stats and How to play (no account button with sign-in off)
  const names = await page.locator("header").getByRole("button").evaluateAll((buttons) => buttons.map((b) => b.getAttribute("aria-label") ?? b.textContent));
  expect(names.slice(0, 3)).toEqual(["Dark theme", "Stats", "How to play"]);
});

test("the pages round the game take the device's theme and the player's choice", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  for (const path of ["/credits", "/no-such-page"]) {
    await page.goto(path);
    expect(await ground(page), path).toBe(DARK);
    // the words are the dark theme's ink, not the light theme's
    expect(await page.evaluate(() => getComputedStyle(document.querySelector("h1")!).color), path).toBe(rgb(PALETTES.dark.ink));
  }
  // a light choice holds there too
  await page.evaluate(() => localStorage.setItem("gy_theme", "light"));
  await page.goto("/credits");
  expect(await ground(page)).toBe(LIGHT);
});

// The header on a phone with all four tools (Peter, 10 December 2026: the theme button in the palette menu's place, and
// "round sign in button works"): the title, the theme button, Stats, How to play and Sign in, left to right on one row,
// each inside the screen, none overlapping another, the buttons 44 px. Against the server with sign-in on.
test.describe("the header with sign-in on", () => {
  test.use({ baseURL: signInURL });
  const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  for (const width of [320, 375]) {
    for (const colorScheme of ["light", "dark"] as const) {
      test(`at ${width} px in the ${colorScheme} theme, the title and the four tools are on the screen and do not overlap`, async ({ page }) => {
        await page.setViewportSize({ width, height: 700 });
        await page.emulateMedia({ colorScheme });
        await openRound(page);
        expect(await ground(page)).toBe(colorScheme === "dark" ? DARK : LIGHT);
        const header = page.locator("header");
        const items = [
          header.getByRole("link", { name: "Globeyear", exact: true }),
          header.getByRole("button", { name: "Dark theme", exact: true }),
          header.getByRole("button", { name: "Stats", exact: true }),
          header.getByRole("button", { name: "How to play", exact: true }),
          header.getByRole("link", { name: "Sign in", exact: true }),
        ];
        await expect(items[4]).toBeVisible();
        const boxes: Box[] = [];
        for (const item of items) boxes.push((await item.boundingBox())!);
        const names = ["the title", "Dark theme", "Stats", "How to play", "Sign in"];
        for (const [i, b] of boxes.entries()) {
          expect(b.x, `${names[i]} starts on the screen`).toBeGreaterThanOrEqual(0);
          expect(b.x + b.width, `${names[i]} ends on the screen`).toBeLessThanOrEqual(width);
          expect(b.y, `${names[i]} is below the screen's top`).toBeGreaterThanOrEqual(0);
          if (i > 0) {
            expect(b.width, `${names[i]} is 44 px wide`).toBeGreaterThanOrEqual(44);
            expect(b.height, `${names[i]} is 44 px tall`).toBeGreaterThanOrEqual(44);
            // one row: every tool level with the first
            expect(Math.abs(b.y - boxes[1].y), `${names[i]} in the tools' row`).toBeLessThanOrEqual(1);
          }
          for (let j = 0; j < i; j++) expect(overlap(boxes[j], b), `${names[j]} and ${names[i]} overlap`).toBe(false);
        }
      });
    }
  }
});
