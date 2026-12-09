// The reveal's line (src/game/slide.ts) on every map of a five-map day and of a random set, against the second server
// playwright.config.ts starts (FIVE_MAP_FROM today, so today is five maps and random play is in sets of five). The
// slide itself, reduced motion and the single rounds are in e2e/slide.spec.ts.
//
// Each test is a new browser context, so a new player whose day is unplayed and who has no set open.
import { devices } from "@playwright/test";
import type { Page, Response } from "@playwright/test";
import { expect, modernRange, test } from "./fixtures";
import { SPOT_ON, endLabels, lineText, yearsLabel } from "../src/game/slide";

type RoundResult = { guess: number; distance: number; score: number; span: { startYear: number; endYear: number } };

const phone = { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent };
const narrow = { ...phone, viewport: { width: 320, height: 568 } };
const desktop = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, userAgent: devices["Desktop Chrome"].userAgent };

const YEARS = ["1990", "1975", "2005", "1960", "2015"];
/** The modern era's years in the data: 1945 to 2025 today, from 1880 after the 1880 release. */
const MODERN = modernRange();

const isGuess = (r: Response) => r.url().endsWith("/api/guess");

test.use({ timezoneId: "UTC" });

/** Plays the five maps on screen, checking the line on each reveal and that its main button is wholly on screen. */
async function playFive(page: Page, last: string): Promise<void> {
  const reveal = page.getByRole("region", { name: "Your result" });
  for (let k = 1; k <= 5; k++) {
    await expect(page.getByRole("button", { name: "Guess", exact: true })).toBeEnabled();
    // no line before the guess
    await expect(page.getByTestId("slide")).toHaveCount(0);
    await page.getByRole("textbox", { name: "Year" }).fill(YEARS[k - 1]);
    const answer = page.waitForResponse(isGuess);
    await page.getByRole("button", { name: "Guess", exact: true }).click();
    const result: RoundResult = await (await answer).json();

    const line = reveal.getByTestId("slide");
    await expect(line).toHaveAttribute("data-done", "true");
    await expect(line.getByTestId("slide-count")).toHaveText(result.distance === 0 ? SPOT_ON : yearsLabel(result.distance));
    for (const end of endLabels(MODERN)) await expect(line.getByText(end, { exact: true })).toBeVisible();
    await expect(reveal.getByText(lineText(MODERN), { exact: true })).toHaveCount(1);

    const name = k < 5 ? `Next map (${k + 1} of 5)` : last;
    const button = reveal.getByRole("button", { name, exact: true });
    const box = (await button.boundingBox())!;
    const { width, height } = page.viewportSize()!;
    expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height, name).toBe(true);
    expect(await page.evaluate(() => document.scrollingElement!.scrollHeight <= window.innerHeight && window.scrollY === 0)).toBe(true);
    await button.click();
    if (k < 5) await expect(reveal).toHaveCount(0);
  }
}

for (const [name, device] of [["phone, 320 by 568", narrow], ["desktop, 1280 by 800", desktop]] as const) {
  test.describe(`on a ${name}`, () => {
    test.use(device);

    test("every map of the five-map day has the line on its reveal, Next map in view", async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem("gy_seen_howto", "1"));
      const day = page.waitForResponse((r) => /\/api\/day\?/.test(r.url()));
      await page.goto("/");
      expect((await (await day).json()).maps).toBe(5);
      await playFive(page, "See your day");
      // the day card is a summary: no line on it
      const card = page.getByRole("region", { name: "Your day" });
      await expect(card).toBeVisible();
      await expect(card.getByTestId("slide")).toHaveCount(0);
    });

    test("every round of a random set has the line on its reveal", async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem("gy_seen_howto", "1"));
      await page.goto("/random");
      await expect(page.getByTestId("day-progress")).toHaveText("Map 1 of 5");
      await playFive(page, "See your set");
    });
  });
}

test.describe("Next map pressed while the dot still slides", () => {
  test.use(narrow);

  test("the next map loads, its own line slides after its guess, and nothing errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await page.addInitScript(() => {
      localStorage.setItem("gy_seen_howto", "1");
      // the slide at an eighth of its speed (about 6.4 s), so the tap surely comes while it moves
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => raf((ts) => cb(ts / 8));
    });
    await page.goto("/");
    const reveal = page.getByRole("region", { name: "Your result" });
    for (const [k, year] of [[1, "1945"], [2, "2025"]] as const) {
      await expect(page.getByTestId("day-progress")).toHaveText(`Map ${k} of 5`);
      await expect(page.getByRole("button", { name: "Guess", exact: true })).toBeEnabled();
      await page.getByRole("textbox", { name: "Year" }).fill(year);
      const answer = page.waitForResponse(isGuess);
      await page.getByRole("button", { name: "Guess", exact: true }).click();
      const result: RoundResult = await (await answer).json();
      const line = reveal.getByTestId("slide");
      await expect(line).toBeVisible();
      if (result.distance > 0) await expect(line).toHaveAttribute("data-done", "false");
      await reveal.getByRole("button", { name: `Next map (${k + 1} of 5)`, exact: true }).click();
      await expect(reveal).toHaveCount(0);
    }
    await expect(page.getByTestId("day-progress")).toHaveText("Map 3 of 5");
    await expect(page.getByRole("button", { name: "Guess", exact: true })).toBeEnabled();
    expect(errors).toEqual([]);
  });
});
