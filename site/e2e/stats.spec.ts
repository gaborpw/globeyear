// Personal stats in a real browser: the Stats sheet over the round, filled from GET /api/stats through the real API
// with the real maps (playwright.config.ts starts the production build on the database in DATABASE_URL). Each test is
// a new browser context, so a new player with no cookie and nothing played.
//
// Review Focus 5 of the site plan: with cookies cleared the stats start again, the game still plays, and the sheet
// says progress is kept on this browser.
import { devices } from "@playwright/test";
import type { Locator, Page, Response } from "@playwright/test";
import { expect, test } from "./fixtures";

const pixel7 = (({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch }) => ({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch }))(devices["Pixel 7"]);

const KEPT_HERE = "Your progress is kept on this browser.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type RoundResult = { guess: number; distance: number; score: number; span: { startYear: number; endYear: number }; clues: string[] };

const isPuzzle = (r: Response) => /\/api\/(daily|random)(\?|$)/.test(r.url());
const isGuess = (r: Response) => r.url().endsWith("/api/guess");
const isStats = (r: Response) => /\/api\/stats\?/.test(r.url());

/** Today's date in UTC as YYYY-MM-DD: the server takes it whatever the test machine's zone. */
const today = () => new Date().toISOString().slice(0, 10);

/** Opens a round on its first visit: How to play shows and is closed, and the round is ready for a guess. */
async function openRound(page: Page, path: "/era/modern" | "/era/modern/random"): Promise<void> {
  const puzzle = page.waitForResponse(isPuzzle);
  await page.goto(path);
  const help = page.getByRole("dialog", { name: "How to play" });
  await expect(help).toBeVisible();
  await help.getByRole("button", { name: "Close" }).click();
  await expect(help).toBeHidden();
  await puzzle;
  await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
}

/** Types a year, presses Guess, and returns the stored result the API answered with. */
async function guess(page: Page, year: string): Promise<RoundResult> {
  await page.getByRole("textbox", { name: "Year" }).fill(year);
  const answer = page.waitForResponse(isGuess);
  await page.getByRole("button", { name: "Guess" }).click();
  const response = await answer;
  expect(response.status()).toBe(200);
  await expect(page.getByRole("region", { name: "Your result" })).toBeVisible();
  return response.json();
}

/** Opens the Stats sheet from the header and waits for its numbers. */
async function openStats(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Stats" }).click();
  const sheet = page.getByRole("dialog", { name: "Your stats" });
  await expect(sheet).toBeVisible();
  await expect(stat(sheet, "Played")).toBeVisible();
  return sheet;
}

/** "1 game", "2 games". */
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The number under one of the sheet's labels: Played, Average, Current streak, Best streak. */
const stat = (sheet: Locator, label: string) => sheet.locator("dl > div").filter({ has: sheet.page().getByText(label, { exact: true }) }).locator("dd");

test.describe("stats on a phone", () => {
  test.use(pixel7);

  test("after the daily, Stats shows one played and says progress is kept on this browser; with cookies cleared the stats start again and the game still plays", async ({ page, context }) => {
    await openRound(page, "/era/modern");
    const first = await guess(page, "1990");

    const sheet = await openStats(page);
    await expect(stat(sheet, "Played")).toHaveText("1");
    await expect(stat(sheet, "Current streak")).toHaveText("1");
    await expect(stat(sheet, "Best streak")).toHaveText("1");
    await expect(stat(sheet, "Average")).toHaveText(String(first.score));
    await expect(sheet.getByText(KEPT_HERE, { exact: true })).toBeVisible();
    // one bar per bucket, 0 to 10 squares; the one game is in its score's bucket
    const bars = sheet.getByRole("list", { name: "Daily scores" }).getByRole("listitem");
    await expect(bars).toHaveCount(11);
    const squares = Math.round(first.score / 10);
    for (let i = 0; i <= 10; i++) {
      await expect(bars.nth(i)).toContainText(`${count(i, "square", "squares")}: ${count(i === squares ? 1 : 0, "game", "games")}`);
    }
    await expect(sheet.getByText("Random rounds: 0 played", { exact: true })).toBeVisible();
    expect(await sheet.innerText()).not.toContain("!");
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toBeHidden();

    // cookies cleared: a new player, so the daily is unplayed again and the stats start from nothing
    await context.clearCookies();
    const puzzle = page.waitForResponse(isPuzzle);
    await page.reload();
    await puzzle;
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    const fresh = await openStats(page);
    await expect(stat(fresh, "Played")).toHaveText("0");
    await expect(stat(fresh, "Current streak")).toHaveText("0");
    await expect(stat(fresh, "Best streak")).toHaveText("0");
    await expect(stat(fresh, "Average")).toHaveText(/^-\s*none yet$/i);
    await expect(fresh.getByText(KEPT_HERE, { exact: true })).toBeVisible();
    await fresh.getByRole("button", { name: "Close" }).click();

    // and the game still plays, for the new player
    const second = await guess(page, "1970");
    const after = await openStats(page);
    await expect(stat(after, "Played")).toHaveText("1");
    await expect(stat(after, "Average")).toHaveText(String(second.score));
  });

  test("Stats opens from a 44 px button in the header as a labelled dialog that keeps focus, and closes by Escape, a tap outside or Close", async ({ page }) => {
    await openRound(page, "/era/modern");
    const button = page.getByRole("button", { name: "Stats" });
    const box = (await button.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    // in the header, beside How to play
    const help = (await page.getByRole("button", { name: "How to play" }).boundingBox())!;
    expect(Math.abs(box.y - help.y)).toBeLessThan(1);

    const sheet = await openStats(page);
    const focusInside = () => page.evaluate(() => !!document.activeElement?.closest("dialog[open]"));
    expect(await focusInside()).toBe(true);
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press("Tab");
      expect(await focusInside()).toBe(true);
    }
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press("Shift+Tab");
      expect(await focusInside()).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();

    await openStats(page);
    await page.mouse.click(8, 8);
    await expect(sheet).toBeHidden();

    await openStats(page);
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toBeHidden();
    // the round is still there to play
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
  });

  test("the stats are fetched again after a guess, and random rounds are counted on their own line", async ({ page }) => {
    await openRound(page, "/era/modern/random");
    let sheet = await openStats(page);
    await expect(sheet.getByText("Random rounds: 0 played", { exact: true })).toBeVisible();
    await sheet.getByRole("button", { name: "Close" }).click();

    // the guess brings fresh stats without the sheet being opened
    const refreshed = page.waitForResponse(isStats);
    const one = await guess(page, "1980");
    expect((await refreshed).status()).toBe(200);
    sheet = await openStats(page);
    await expect(sheet.getByText(`Random rounds: 1 played, average ${one.score}`, { exact: true })).toBeVisible();
    await expect(stat(sheet, "Played")).toHaveText("0");
    await sheet.getByRole("button", { name: "Close" }).click();

    const next = page.waitForResponse(isPuzzle);
    await page.getByRole("button", { name: "Play a random year" }).click();
    await next;
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    const two = await guess(page, "2000");
    sheet = await openStats(page);
    await expect(sheet.getByText(`Random rounds: 2 played, average ${Math.round((one.score + two.score) / 2)}`, { exact: true })).toBeVisible();
    await expect(stat(sheet, "Played")).toHaveText("0");
  });
});

for (const width of [360, 320]) {
  test(`on a phone ${width} px wide, every control in the header is on the screen, and the round buttons stay 44 px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openRound(page, "/era/modern");
    const controls = [page.getByRole("link", { name: "Globeyear" }), page.getByRole("button", { name: "Dark theme" }), page.getByRole("button", { name: "Stats" }), page.getByRole("button", { name: "How to play" })];
    let right = 0;
    for (const control of controls) {
      const box = (await control.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(right);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.height).toBeGreaterThanOrEqual(44);
      right = box.x + box.width;
    }
    for (const button of controls.slice(1)) expect((await button.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  });
}

test.describe("the player cookie in the browser", () => {
  for (const legacy of ["__Host-gy_player", "gy_player"]) {
    test(`Chromium keeps __Host-gy_anon, partitioned, on this http://127.0.0.1 server, and a browser holding the old ${legacy} keeps its player`, async ({ page, context, baseURL }) => {
      // A player with one random round played, made with Node's fetch, which keeps no cookies.
      const made = await fetch(`${baseURL}/api/random`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const set = made.headers.getSetCookie().find((c) => c.startsWith("__Host-gy_anon="));
      expect(set, "a __Host-gy_anon cookie").toBeDefined();
      const value = set!.split(";")[0].slice("__Host-gy_anon=".length);
      const { puzzleId, range } = await made.json();
      const guessed = await fetch(`${baseURL}/api/guess`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: `__Host-gy_anon=${value}` },
        body: JSON.stringify({ puzzleId, year: range.min, tookMs: 1000, localDate: today() }),
      });
      expect(guessed.status).toBe(200);

      // The browser holds that player's cookie under an old name: SameSite=Lax, not partitioned. Planted from the
      // page, since Playwright's addCookies gives a cookie a Domain, which a __Host- cookie may not have; the server
      // expires it by name, host and path, as it would the HttpOnly one it set then.
      await page.goto("/credits");
      await page.evaluate(([name, v]) => { document.cookie = `${name}=${v}; Secure; Path=/; SameSite=Lax; Max-Age=600`; }, [legacy, value]);
      expect((await context.cookies()).map((c) => c.name)).toContain(legacy);
      const stats = () => page.evaluate(async (date) => (await fetch(`/api/stats?date=${date}`)).json(), today());
      expect((await stats()).random.played).toBe(1);
      // Chromium took the new name (Secure, Path=/, no Domain, partitioned, from http://127.0.0.1) and dropped the old.
      const cookies = await context.cookies();
      expect(cookies.map((c) => c.name)).toEqual(["__Host-gy_anon"]);
      expect(cookies[0]).toMatchObject({ value, path: "/", secure: true, httpOnly: true, sameSite: "None" });
      expect(cookies[0].partitionKey, "partitioned under this top-level site").toBeTruthy();
      // and the player stays the same on the next request, under the new name alone
      expect((await stats()).random.played).toBe(1);
      expect((await context.cookies()).map((c) => c.name)).toEqual(["__Host-gy_anon"]);
    });
  }
});

test.describe("GET /api/stats", () => {
  test("answers private, no-store, with a new player's zeros and a cookie; a bad date is bad_date", async ({ baseURL }) => {
    const fresh = await fetch(`${baseURL}/api/stats?date=${today()}`);
    expect(fresh.status).toBe(200);
    expect(fresh.headers.get("cache-control")).toBe("private, no-store");
    expect(fresh.headers.getSetCookie().some((c) => c.startsWith("__Host-gy_anon="))).toBe(true);
    expect(await fresh.json()).toEqual({
      daily: { played: 0, current: 0, best: 0, average: null, bestScore: null, buckets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], days: [] },
      random: { played: 0, average: null },
    });

    const far = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    for (const query of [`?date=${far}`, "", "?date=nope"]) {
      const refused = await fetch(`${baseURL}/api/stats${query}`);
      expect(refused.status).toBe(400);
      expect(refused.headers.get("cache-control")).toBe("private, no-store");
      expect(await refused.json()).toEqual({ error: expect.any(String), code: "bad_date", requestId: expect.stringMatching(UUID) });
    }
  });
});
