// Fixes from Peter's phone test of the five-map daily (5 December 2026, an iPhone 17 Pro in Safari, a new player),
// against the second server playwright.config.ts starts (FIVE_MAP_FROM today, so today is five maps and random play is
// in sets of five). The day card's spacing and the spread's note are checked with the whole day in five-map.spec.ts, the
// set card's in random-set.spec.ts, and the starting views on land in the database tests.
//
// - How to play on a first visit: it opened before GET /api/day answered, so a new player read the one-map text ("A new
//   daily map comes at midnight"), which changed under them once the day came. It now opens once the round has loaded.
// - "Next map" while the next map is still on its way: the button gave no sign, and a quick tap where Guess would be
//   met nothing. It now reads "Loading the next map…", looks busy, and the first tap on Guess once the map is in sends.
import { devices } from "@playwright/test";
import type { Page, Response } from "@playwright/test";
import { expect, test } from "./fixtures";

const isDay = (r: Response) => /\/api\/day\?/.test(r.url());
const isGuess = (r: { url(): string }) => r.url().endsWith("/api/guess");
const LOADING_NEXT = "Loading the next map…";

/** Peter's iPhone 17 Pro in Safari. */
const large = { viewport: { width: 402, height: 874 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent };

test.use({ timezoneId: "UTC", ...large });

/** The five-map text, line by line, and the one-map lines a five-map player must never see. */
const FIVE_MAP_LINES = [
  "Five maps a day. Guess the year of each: one guess per map, scored out of 100.",
  "The answer is a span of years: the borders stayed the same all through it. A guess inside the span scores 100.",
  "After the fifth map you get your total out of 500, and your average, which is your day’s score.",
  "A new day of five comes at midnight. Random maps come in sets of five, any time.",
];
const ONE_MAP = /A new daily map comes at midnight|You get one guess, scored|Random years are there any time/;

/** Holds every request for a map file until `release` is called, once `from` of them have gone through. */
async function holdMaps(page: Page, from: number): Promise<{ release: () => void; held: () => number }> {
  let seen = 0, held = 0;
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/puzzle\/[^/]+\/map$/, async (route) => {
    seen += 1;
    if (seen > from) {
      held += 1;
      await gate;
    }
    await route.continue();
  });
  return { release, held: () => held };
}

test.describe("How to play on a first visit", () => {
  for (const [page_, path] of [["the daily", "/"], ["a random set", "/random"]] as const) {
    test(`on ${page_}, with a slow answer, it opens with the five-map text and never the one-map text`, async ({ page }) => {
      // the day (or the set) answers late, as on a phone's network
      await page.route(/\/api\/(day\?|random\/set)/, async (route) => {
        await new Promise((r) => setTimeout(r, 1500));
        await route.continue();
      });
      // every text the sheet shows, from the moment it is in the page
      await page.addInitScript(() => {
        const seen: string[] = ((window as unknown as { howto: string[] }).howto = []);
        new MutationObserver(() => {
          const dialog = document.querySelector("dialog[open]");
          if (dialog) seen.push(dialog.textContent ?? "");
        }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
      });
      await page.goto(path);
      const dialog = page.getByRole("dialog", { name: "How to play" });
      await expect(dialog).toBeVisible({ timeout: 15_000 });
      for (const line of FIVE_MAP_LINES) await expect(dialog.getByText(line, { exact: true })).toBeVisible();
      await expect(dialog).not.toContainText(ONE_MAP);
      const shown = await page.evaluate(() => (window as unknown as { howto: string[] }).howto);
      expect(shown.length).toBeGreaterThan(0);
      for (const text of shown) expect(text).not.toMatch(ONE_MAP);
      // the round is there behind it, ready
      await dialog.getByRole("button", { name: "Close" }).click();
      await expect(page.getByRole("button", { name: "Guess", exact: true })).toBeEnabled();
    });
  }
});

test.describe("Next map while the next map loads", () => {
  for (const [page_, path] of [["the daily", "/"], ["a random set", "/random"]] as const) {
    test(`on ${page_}: the button says it is loading, a tap there sends nothing, and the first tap on Guess once the map is in sends`, async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem("gy_seen_howto", "1"));
      // map 1 comes at once; map 2, fetched while map 1's reveal is read, is held back
      const maps = await holdMaps(page, 1);
      const guesses: string[] = [];
      page.on("request", (r) => {
        if (isGuess(r)) guesses.push(r.postDataJSON().puzzleId);
      });
      const day = path === "/" ? page.waitForResponse(isDay) : null;
      await page.goto(path);
      if (day) expect((await (await day).json()).maps).toBe(5);
      const guess = page.getByRole("button", { name: "Guess", exact: true });
      await expect(guess).toBeEnabled();
      const spot = (await guess.boundingBox())!;
      const at = { x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 };

      await page.getByRole("textbox", { name: "Year" }).fill("1990");
      const first = page.waitForResponse(isGuess);
      await guess.click();
      const answer = await (await first).json();
      expect(answer.next.round).toBe(2);
      const reveal = page.getByRole("region", { name: "Your result" });
      await reveal.getByRole("button", { name: "Next map (2 of 5)", exact: true }).click();

      // still loading: the button says so and looks it, and it sits where Guess will be
      const loading = reveal.getByRole("button", { name: LOADING_NEXT, exact: true });
      await expect(loading).toBeVisible();
      await expect(loading).toBeDisabled();
      await expect(loading).toHaveAttribute("aria-busy", "true");
      expect(Number(await loading.evaluate((el) => getComputedStyle(el).opacity))).toBeLessThan(1);
      expect(maps.held()).toBe(1);
      // a quick tap where Guess sits meets the loading button, and sends nothing
      expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.textContent, at)).toBe(LOADING_NEXT);
      await page.touchscreen.tap(at.x, at.y);
      await page.waitForTimeout(300);
      expect(guesses).toHaveLength(1);

      // the map comes: map 2's bar, and one tap on Guess sends its guess
      maps.release();
      await expect(reveal).toHaveCount(0);
      await expect(page.getByTestId("day-progress")).toHaveText("Map 2 of 5");
      const second = page.waitForResponse(isGuess);
      await page.touchscreen.tap(at.x, at.y);
      expect((await second).status()).toBe(200);
      expect(guesses).toEqual([guesses[0], answer.next.puzzleId]);
      await expect(page.getByRole("region", { name: "Your result" })).toBeVisible();
    });
  }
});
