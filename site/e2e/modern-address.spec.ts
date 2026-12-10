// The modern daily's own address (docs/all-eras-daily.md, section 5): /era/modern and /era/modern/random, the era pages'
// route taking the modern era too, since the All eras daily took the home page; /random redirects to the Modern random
// page (e2e/all-eras-five-map.spec.ts). Checked at 320, 375 and 1280 px wide: the page loads, names its era, never
// scrolls, and its era picker, Play random, Stats sheet and share text point at the modern daily's own pages.
import { devices } from "@playwright/test";
import type { Page, Response } from "@playwright/test";
import { expect, test } from "./fixtures";

type PuzzleView = { puzzleId: string; kind: string; era: string; number: number | null; range: { min: number; max: number }; eras: Array<{ era: string }> };

const isPuzzle = (r: Response) => /\/api\/(daily|random)(\?|$)/.test(r.url());

/** Nothing on the page scrolls. */
const fits = (page: Page) => page.evaluate(() => document.scrollingElement!.scrollHeight <= window.innerHeight && window.scrollY === 0);

/**
 * Opens `path` and returns the puzzle the page asked for. On a first visit How to play opens once the round is in, and
 * is closed; on a later one (`first` false) it stays closed.
 */
async function open(page: Page, path: string, first = true): Promise<PuzzleView> {
  const puzzle = page.waitForResponse(isPuzzle);
  expect((await page.goto(path))?.status(), path).toBe(200);
  const view: PuzzleView = await (await puzzle).json();
  const dialog = page.getByRole("dialog", { name: "How to play" });
  if (first) {
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
  } else await expect(dialog).toBeHidden();
  await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
  return view;
}

const SIZES = [
  { name: "a phone, 320 by 568", use: { viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent } },
  { name: "a phone, 375 by 667", use: { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent } },
  { name: "a desktop, 1280 by 800", use: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, userAgent: devices["Desktop Chrome"].userAgent } },
];

for (const size of SIZES) {
  test.describe(`the modern daily's own pages on ${size.name}`, () => {
    test.use({ ...size.use, permissions: ["clipboard-read", "clipboard-write"] });

    test("/era/modern plays the modern daily, and never scrolls; the home page is the All eras daily", async ({ page }) => {
      const here = await open(page, "/era/modern");
      expect([here.era, here.kind]).toEqual(["modern", "daily"]);
      const line = page.getByTestId("era-line");
      const held = here.eras.length > 1;
      await expect(line).toContainText(held ? `Modern (${here.range.min}–${here.range.max})` : `Daily #${here.number}`);
      await expect(line).toContainText(`Daily #${here.number}`);
      expect(await fits(page)).toBe(true);
      // the home page is the All eras daily's now (with the modern era alone in the data, the Modern daily plays there)
      await page.goto("/");
      if (held) await expect(page.getByTestId("era-line")).toContainText("All eras");
      else await expect(page.getByTestId("era-line")).toContainText(`Daily #${here.number}`);
    });

    test("/era/modern/random plays a random round of the modern era, where /random now leads, and never scrolls", async ({ page }) => {
      const view = await open(page, "/era/modern/random");
      expect([view.era, view.kind, view.number]).toEqual(["modern", "random", null]);
      await expect(page.getByTestId("era-line")).toContainText("Random year");
      expect(await fits(page)).toBe(true);
      const old = await open(page, "/random", false);
      expect([old.era, old.kind]).toEqual(["modern", "random"]);
    });

    test("the era picker, Play random, the Stats sheet and the share text point at the modern daily's own pages", async ({ page, baseURL }) => {
      const view = await open(page, "/era/modern");
      if (view.eras.length > 1) {
        await page.getByRole("button", { name: "Change era", exact: true }).click();
        const sheet = page.getByRole("dialog", { name: "Eras" });
        const daily = sheet.getByRole("link", { name: "Daily, Modern" });
        await expect(daily).toHaveAttribute("href", "/era/modern");
        await expect(daily).toHaveAttribute("aria-current", "page");
        await expect(sheet.getByRole("link", { name: "Random, Modern" })).toHaveAttribute("href", "/era/modern/random");
        await page.keyboard.press("Escape");
        await expect(sheet).toBeHidden();
      }
      // a guess, then the share text names the modern era and links its own page
      const box = page.getByRole("textbox", { name: "Year" });
      await box.fill(String(view.range.min));
      await page.getByRole("button", { name: "Guess" }).click();
      const reveal = page.getByRole("region", { name: "Your result" });
      await expect(reveal).toBeVisible();
      await reveal.getByRole("button", { name: "Share" }).click();
      await expect(reveal.getByRole("button", { name: "Copied" })).toBeVisible();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied.split("\n")[0]).toBe(`Globeyear Modern #${view.number}`);
      expect(copied.split("\n").at(-1)).toBe(`${new URL(baseURL!).origin}/era/modern`);
      expect(await fits(page)).toBe(true);
      // the Stats sheet names the modern era, as every era's does
      await page.getByRole("button", { name: "Stats" }).click();
      const stats = page.getByRole("dialog", { name: `Your stats: Modern (${view.range.min}–${view.range.max})` });
      await expect(stats).toBeVisible();
      await expect(stats.getByRole("heading", { name: "Modern daily" })).toBeVisible();
      await page.keyboard.press("Escape");
      // Play random (the row under the title) goes to the modern era's own random page
      await page.locator("header").getByRole("button", { name: "Play random" }).click();
      await expect(page).toHaveURL(/\/era\/modern\/random$/);
    });
  });
}

test("an era page with a name that is no era is still not found, /era/all included", async ({ page }) => {
  for (const path of ["/era/all", "/era/all/random", "/era/Modern"]) expect((await page.goto(path))?.status(), path).toBe(404);
});
