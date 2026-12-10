// Fixes from Peter's phone test of the five-map daily (5 December 2026, an iPhone 17 Pro in Safari, a new player),
// against the second server playwright.config.ts starts (FIVE_MAP_FROM today, so today is five maps and random play is
// in sets of five). The day card's spacing and the spread's note are checked with the whole day in five-map.spec.ts, the
// set card's in random-set.spec.ts, and the starting views on land in the database tests.
//
// - How to play on a first visit: it opened before GET /api/day answered, so a new player read the one-map text ("A new
//   daily map comes at midnight"), which changed under them once the day came. It now opens once the round has loaded.
// - "Next map" while the next map is still on its way: the button gave no sign, and a quick tap where Guess would be
//   met nothing. It now reads "Loading the next map…" and looks busy. Taps there never become a guess: Guess takes no
//   tap for a moment after the next map shows (SETTLE_MS in Round.tsx), so a year the player did not aim is never sent.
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
  "Five maps a day. Guess the year of each from its borders, scored out of 100.",
  "A guess inside the answer’s span of years scores 100. Your day’s score is the average of the five.",
  "A new day comes at midnight. Random maps come in sets of five.",
];
const ONE_MAP = /One guess, scored|A new map comes at midnight/;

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
  for (const [page_, path] of [["the daily", "/era/modern"], ["a random set", "/era/modern/random"]] as const) {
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
      await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    });
  }
});

test("How to play stays shut over a round that failed to load, and opens once Try again loads it", async ({ page }) => {
  await page.route(/\/api\/day\?/, (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' }));
  await page.goto("/era/modern");
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await expect(tryAgain).toBeVisible();
  const dialog = page.getByRole("dialog", { name: "How to play" });
  await page.waitForTimeout(300);
  await expect(dialog).toBeHidden();
  await page.unroute(/\/api\/day\?/);
  await tryAgain.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(FIVE_MAP_LINES[0], { exact: true })).toBeVisible();
});

test.describe("Next map while the next map loads", () => {
  for (const [page_, path] of [["the daily", "/era/modern"], ["a random set", "/era/modern/random"]] as const) {
    test(`on ${page_}: the button says it is loading, taps there send nothing, even as the map comes in, and a tap on Guess once it shows does`, async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem("gy_seen_howto", "1"));
      // the page's clock, faked but running as usual until it is paused below, so the test, not a timer, says when
      // Guess takes taps again
      await page.clock.install();
      // map 1 comes at once; map 2, fetched while map 1's reveal is read, is held back
      const maps = await holdMaps(page, 1);
      const guesses: string[] = [];
      page.on("request", (r) => {
        if (isGuess(r)) guesses.push(r.postDataJSON().puzzleId);
      });
      const day = path === "/era/modern" ? page.waitForResponse(isDay) : null;
      await page.goto(path);
      if (day) expect((await (await day).json()).maps).toBe(5);
      const guess = page.getByRole("button", { name: "Guess", exact: true });
      await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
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
      // a quick tap where Guess sits meets the loading button, and sends nothing (checked at the end: a guess it sent
      // would go before map 2's)
      expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.textContent, at)).toBe(LOADING_NEXT);
      await page.touchscreen.tap(at.x, at.y);

      // A player who keeps tapping the loading button: the map comes, Guess appears under the finger, and the taps go on
      // while it settles. None of them sends a year: the player never aimed one at map 2. The clock stands still
      // meanwhile, so Guess cannot begin to take taps between a look at it and the next tap (with a running clock it
      // sometimes did, and that tap sent map 2's guess: about one run in twelve).
      await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
      maps.release();
      let onGuess = 0;
      while (onGuess < 5) {
        if ((await guess.count()) > 0) {
          await expect(guess).toBeDisabled();
          onGuess += 1;
        }
        await page.touchscreen.tap(at.x, at.y);
      }
      await expect(reveal).toHaveCount(0);
      await expect(page.getByTestId("day-progress")).toHaveText("Map 2 of 5");
      await expect(guess).toBeDisabled();
      // Map 2 starts with no year (Peter's phone test, 9 December 2026), so those taps had none to send anyway. A player
      // quick to type one still meets a Guess that takes no tap while it settles: the clock still stands still.
      await page.getByRole("textbox", { name: "Year" }).fill("1990");
      await expect(guess).toHaveAttribute("disabled", "");
      for (let k = 0; k < 3; k++) await page.touchscreen.tap(at.x, at.y);

      // time goes on, and a tap once Guess takes taps sends map 2's guess, the first since map 1's: none of the taps
      // above sent one, or it would be in `guesses` before it
      await page.clock.resume();
      await expect(guess).toBeEnabled();
      const second = page.waitForResponse(isGuess);
      await page.touchscreen.tap(at.x, at.y);
      expect((await second).status()).toBe(200);
      expect(guesses).toEqual([guesses[0], answer.next.puzzleId]);
      await expect(page.getByRole("region", { name: "Your result" })).toBeVisible();
    });
  }
});
