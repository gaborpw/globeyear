// A random year one tap away (Peter, 4 December 2026): a button under the title starts a random round of the page's
// era, on the daily and on a random round, before the guess and after it (src/game/nextRound.ts). On the daily it is
// "Play random" and opens the era's random page; on a random round it is "Skip map" before a guess and "Play again"
// after one, and loads a new puzzle in place. Played through the real API with the real maps; each test is a new
// browser context, so a new player with today's daily unplayed.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { devices } from "@playwright/test";
import type { Locator, Page, Request, Response } from "@playwright/test";
import { expect, test } from "./fixtures";

const pixel7 = (({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch }) => ({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch }))(devices["Pixel 7"]);
const desktop = { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, userAgent: devices["Desktop Chrome"].userAgent };

const TOO_MANY = "Too many requests. Wait a minute and try again.";
const HAS_ERAS = existsSync(join(process.cwd(), "data", "eras", "medieval", "index.json"));

type PuzzleView = { puzzleId: string; kind: "daily" | "random"; number: number | null; result: unknown };
type Stats = { daily: { played: number; current: number; best: number }; random: { played: number } };

const isPuzzle = (r: Response) => /\/api\/(daily|random)(\?|$)/.test(r.url());
const isRandom = (r: Response) => r.url().endsWith("/api/random");
const isGuessRequest = (r: Request) => r.url().endsWith("/api/guess");

/** Today's date in UTC as YYYY-MM-DD: the server takes it whatever the test machine's zone. */
const today = () => new Date().toISOString().slice(0, 10);

/**
 * Opens a round. On the context's first visit How to play shows and is closed; it shows once per device, so a later
 * visit (`first` false) finds none. Returns the puzzle the page asked for.
 */
async function openRound(page: Page, path: string, first = true): Promise<PuzzleView> {
  const puzzle = page.waitForResponse(isPuzzle);
  expect((await page.goto(path))?.status()).toBe(200);
  const help = page.getByRole("dialog", { name: "How to play" });
  if (first) await help.getByRole("button", { name: "Close" }).click();
  await expect(help).toBeHidden();
  const view: PuzzleView = await (await puzzle).json();
  await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
  return view;
}

async function guess(page: Page, year: string): Promise<void> {
  await page.getByRole("textbox", { name: "Year" }).fill(year);
  const answer = page.waitForResponse((r) => r.url().endsWith("/api/guess"));
  await page.getByRole("button", { name: "Guess" }).click();
  expect((await answer).status()).toBe(200);
  await expect(page.getByRole("region", { name: "Your result" })).toBeVisible();
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** The player's own stats, as the page's cookie gives them. */
async function stats(page: Page): Promise<Stats> {
  const answer = await page.request.get(`/api/stats?date=${today()}`);
  expect(answer.status()).toBe(200);
  return answer.json();
}

test.describe("on a phone", () => {
  test.use(pixel7);

  test("the daily offers Play random before the guess and after it, and it opens a random round", async ({ page }) => {
    await openRound(page, "/");
    await expect(button(page, "Play random")).toBeVisible();
    await guess(page, "1990");
    await expect(button(page, "Play random")).toBeVisible();
    const next = page.waitForResponse(isRandom);
    await button(page, "Play random").click();
    await expect(page).toHaveURL(/\/random$/);
    expect((await next).status()).toBe(200);
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    await expect(button(page, "Skip map")).toBeVisible();
  });

  test("a random round's Skip map loads a new puzzle with no guess sent, and Play again follows a guess", async ({ page }) => {
    const guesses: Request[] = [];
    page.on("request", (r) => { if (isGuessRequest(r)) guesses.push(r); });
    const first = await openRound(page, "/random");
    expect(first.kind).toBe("random");

    const skipped = page.waitForResponse(isRandom);
    await button(page, "Skip map").click();
    const second: PuzzleView = await (await skipped).json();
    expect(second.kind).toBe("random");
    expect(second.puzzleId).not.toBe(first.puzzleId);
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    expect(guesses).toHaveLength(0);
    // a skipped map is no game played
    expect((await stats(page)).random.played).toBe(0);

    await guess(page, "1975");
    await expect(button(page, "Skip map")).toHaveCount(0);
    const again = page.waitForResponse(isRandom);
    await button(page, "Play again").click();
    const third: PuzzleView = await (await again).json();
    expect(third.puzzleId).not.toBe(second.puzzleId);
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    await expect(button(page, "Skip map")).toBeVisible();
    // the reveal's own button still plays a random year after a guess
    await guess(page, "1980");
    const fourth = page.waitForResponse(isRandom);
    await page.getByRole("region", { name: "Your result" }).getByRole("button", { name: "Play a random year" }).click();
    expect((await fourth).status()).toBe(200);
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    expect((await stats(page)).random.played).toBe(2);
  });

  test("leaving the daily for a random round before guessing leaves the daily unanswered and the streak untouched", async ({ page }) => {
    const guesses: Request[] = [];
    page.on("request", (r) => { if (isGuessRequest(r)) guesses.push(r); });
    const daily = await openRound(page, "/");
    expect(daily.kind).toBe("daily");
    expect(daily.result).toBeNull();

    await button(page, "Play random").click();
    await expect(page).toHaveURL(/\/random$/);
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    await button(page, "Skip map").click();
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    expect(guesses).toHaveLength(0);
    expect(await stats(page)).toMatchObject({ daily: { played: 0, current: 0, best: 0 }, random: { played: 0 } });

    // back to the daily by the title: the same puzzle, still to be guessed
    const back = page.waitForResponse(isPuzzle);
    await page.getByRole("link", { name: "Globeyear" }).click();
    await expect(page).toHaveURL(/\/$/);
    const again: PuzzleView = await (await back).json();
    expect([again.kind, again.puzzleId, again.number, again.result]).toEqual(["daily", daily.puzzleId, daily.number, null]);
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    await expect(page.getByRole("region", { name: "Your result" })).toHaveCount(0);

    // and it still plays, and counts
    await guess(page, "1990");
    expect(await stats(page)).toMatchObject({ daily: { played: 1, current: 1 }, random: { played: 0 } });
  });

  test("a new puzzle refused for too many requests shows the API's sentence, and Try again loads one", async ({ page }) => {
    await openRound(page, "/random");
    let refuse = true;
    await page.route("**/api/random", (route) => refuse
      ? route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({ error: TOO_MANY, code: "too_many", requestId: "00000000-0000-4000-8000-000000000000" }),
      })
      : route.continue());
    await button(page, "Skip map").click();
    await expect(page.getByText(TOO_MANY, { exact: true })).toBeVisible();
    await expect(page.getByText("Can't reach Globeyear", { exact: false })).toHaveCount(0);
    refuse = false;
    const next = page.waitForResponse(isRandom);
    await button(page, "Try again").click();
    expect((await next).status()).toBe(200);
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
  });

  test("while a guess is being sent Skip map waits, so the guess's result never lands on the next puzzle", async ({ page }) => {
    await openRound(page, "/random");
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/api/guess", async (route) => {
      await held;
      await route.continue();
    });
    await page.getByRole("textbox", { name: "Year" }).fill("1990");
    await button(page, "Guess").click();
    await expect(button(page, "Skip map")).toBeDisabled();
    release();
    await expect(page.getByRole("region", { name: "Your result" })).toBeVisible();
    await expect(button(page, "Play again")).toBeEnabled();
  });

  test("the random page opened from the daily says so too when refused", async ({ page }) => {
    await openRound(page, "/");
    await page.route("**/api/random", (route) => route.fulfill({
      status: 429,
      contentType: "application/json",
      body: JSON.stringify({ error: TOO_MANY, code: "too_many", requestId: "00000000-0000-4000-8000-000000000000" }),
    }));
    await button(page, "Play random").click();
    await expect(page).toHaveURL(/\/random$/);
    await expect(page.getByText(TOO_MANY, { exact: true })).toBeVisible();
  });
});

/** True when the two boxes share no area. */
const apart = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

async function checkLayout(page: Page, width: number, name: string) {
  const box = async (l: Locator) => (await l.boundingBox())!;
  const random = await box(button(page, name));
  expect(random.height).toBeGreaterThanOrEqual(44);
  expect(random.width).toBeGreaterThanOrEqual(44);
  expect(random.x).toBeGreaterThanOrEqual(0);
  expect(random.x + random.width).toBeLessThanOrEqual(width);
  const palette = await box(page.getByRole("combobox", { name: "Colours" }));
  // the header's row is as it was (on a phone the palette menu is a 44 px round button showing dots of colour, beside
  // the account button: Round.module.css), and on a phone the button is in a row under it; on a wide window the header
  // is one line above the globe (Peter, 5 December 2026), the button between the title and the tools
  expect(palette.width).toBeGreaterThanOrEqual(width >= 420 ? 100 : 44);
  if (width < 800) expect(random.y).toBeGreaterThanOrEqual(palette.y + palette.height);
  else expect(random.x + random.width).toBeLessThanOrEqual(palette.x);
  const others = [page.getByRole("link", { name: "Globeyear" }), page.getByRole("combobox", { name: "Colours" }), button(page, "Stats"), button(page, "How to play"), button(page, "Zoom in"), button(page, "Zoom out")];
  if (HAS_ERAS) others.push(button(page, "Change era"));
  for (const other of others) expect(apart(random, await box(other)), await other.textContent() ?? "").toBe(true);
  // the line beside it fits on the screen and keeps clear of the zoom buttons
  const line = await box(page.getByTestId("era-line"));
  expect(line.x + line.width).toBeLessThanOrEqual(width);
  expect(apart(line, await box(button(page, "Zoom in")))).toBe(true);
  // within the row's 44 px, so it never reaches down to the zoom buttons
  if (width < 360) expect(line.height).toBeLessThanOrEqual(44);
}

/**
 * The header in a wide monospace font, wider than any system-ui: CI's Linux font is wider than the Mac's, and the row
 * must hold on both.
 */
const wideFont = (page: Page) => page.evaluate(() => {
  // through the CSSOM: the page's Content Security Policy refuses a <style> tag
  for (const el of document.querySelectorAll<HTMLElement>("header, header *")) {
    el.style.setProperty("font-family", "'Courier New', monospace", "important");
    el.style.setProperty("letter-spacing", "0.1em", "important");
  }
});

for (const width of [375, 320]) {
  test(`on a ${width} px phone the button is 44 px, in its own row under the title, beside nothing it covers`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openRound(page, "/");
    await checkLayout(page, width, "Play random");
    await openRound(page, "/random", false);
    await checkLayout(page, width, "Skip map");
    if (HAS_ERAS) {
      await openRound(page, "/era/classical-ancient", false);
      await checkLayout(page, width, "Play random");
    }
  });
}

test("on a 320 px phone with a wide font, the row still keeps clear of the zoom buttons, the era's years giving way", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openRound(page, "/");
  await wideFont(page);
  await checkLayout(page, 320, "Play random");
  if (HAS_ERAS) {
    await openRound(page, "/era/classical-ancient/random", false);
    await wideFont(page);
    await checkLayout(page, 320, "Skip map");
    await expect(page.getByTestId("era-line")).toHaveText(/^Ancient \(1000 BC–AD 499\) · Random year$/);
    await expect(page.getByTestId("era-line")).not.toContainText("1000", { useInnerText: true });
  }
});

for (const width of [375, 320]) {
  test(`on a ${width} px phone a long tapped name is cut short with an ellipsis, clear of the zoom buttons`, async ({ page }) => {
    const LONG = "United Kingdom of Great Britain and Northern Ireland";
    // every shape of the map gets the long name, so any tap on land shows it
    await page.route("**/api/puzzle/*/names", async (route) => {
      const answer = await route.fetch();
      const body: { names: Array<{ name: string | null }> } = await answer.json();
      await route.fulfill({ response: answer, json: { ...body, names: body.names.map((n) => ({ ...n, name: LONG })) } });
    });
    await page.setViewportSize({ width, height: 700 });
    await openRound(page, "/");
    const canvas = (await page.locator("canvas").boundingBox())!;
    const tapped = page.getByTestId("tapped");
    // tap across the middle of the globe until one tap lands on land
    for (let i = 0; i < 40 && !(await tapped.isVisible()); i++) {
      await page.mouse.click(canvas.x + canvas.width * (0.2 + 0.6 * ((i % 8) / 7)), canvas.y + canvas.height * (0.3 + 0.4 * (Math.floor(i / 8) / 4)));
    }
    await expect(tapped).toBeVisible();
    await expect(tapped).toContainText(LONG);
    const bubble = (await tapped.boundingBox())!;
    const zoom = (await button(page, "Zoom in").boundingBox())!;
    expect(bubble.x).toBeGreaterThanOrEqual(0);
    expect(bubble.x + bubble.width).toBeLessThanOrEqual(zoom.x);
    // the words are cut short (ellipsis), not spilled out of the bubble
    expect(await tapped.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  });
}

test.describe("on a desktop, 1920 by 1080", () => {
  test.use(desktop);

  test("the button sits in the header's line, clear of the title, the tools and the zoom buttons", async ({ page }) => {
    await openRound(page, "/");
    await checkLayout(page, 1920, "Play random");
    await guess(page, "1990");
    await checkLayout(page, 1920, "Play random");
  });
});
