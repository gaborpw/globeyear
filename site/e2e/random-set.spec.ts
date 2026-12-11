// Random sets in a real browser (docs/five-map-daily.md, sections 5 and 6, "Random sets"), against the second server
// that playwright.config.ts starts for the five-map daily: the same build on the same database, with FIVE_MAP_FROM set
// to today's UTC date, so random play there is in sets of five. Every other spec runs against the first server, where
// /random still plays one map at a time (e2e/random.spec.ts).
//
// Each test is a new browser context, so a new player with no set open.
import { devices } from "@playwright/test";
import type { Page, Response } from "@playwright/test";
import { expect, test } from "./fixtures";
import { daySummary } from "../src/game/day";
import { setShareText } from "../src/game/share";

type RoundResult = { guess: number; distance: number; score: number; span: { startYear: number; endYear: number }; clues: string[] };
type SetRound = { round: number; puzzleId: string; view: { lon: number; lat: number } };
type SetView = { era: string; range: { min: number; max: number }; played: Array<SetRound & { result: RoundResult }>; next: SetRound };
type SetState = { maps: 1 | 5; set: SetView | null };

const phone = { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent };
const narrow = { ...phone, viewport: { width: 320, height: 568 } };
/** Peter's iPhone 17 Pro in Safari. */
const large = { ...phone, viewport: { width: 402, height: 874 } };
const desktop = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, userAgent: devices["Desktop Chrome"].userAgent };

const YEARS = ["1990", "1975", "2005", "1960", "2015"];

const isSetGet = (r: Response) => r.request().method() === "GET" && /\/api\/random\/set(\?|$)/.test(r.url());
const isSetPost = (r: Response) => r.request().method() === "POST" && r.url().endsWith("/api/random/set");
const isGuess = (r: Response) => r.url().endsWith("/api/guess");

test.use({ timezoneId: "UTC" });

/** No share sheet, so Share copies the whole text, which the test reads back from the clipboard. */
async function noShareSheet(page: Page): Promise<void> {
  await page.addInitScript(() => {
    delete (Navigator.prototype as { share?: unknown }).share;
  });
}

const progress = (page: Page) => page.getByTestId("day-progress");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** Nothing on the page scrolls. */
const fits = (page: Page) => page.evaluate(() => document.scrollingElement!.scrollHeight <= window.innerHeight && window.scrollY === 0);

/** True when the button is wholly inside the window. */
async function onScreen(page: Page, name: string, within: ReturnType<Page["getByRole"]>): Promise<boolean> {
  const box = (await within.getByRole("button", { name, exact: true }).boundingBox())!;
  const { width, height } = page.viewportSize()!;
  return box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height;
}

/** Opens /random on a first visit (How to play closed): with no set open, the page starts one. Returns it. */
async function openNewSet(page: Page): Promise<SetView> {
  const state = page.waitForResponse(isSetGet);
  const made = page.waitForResponse(isSetPost);
  await page.goto("/era/modern/random");
  const dialog = page.getByRole("dialog", { name: "How to play" });
  await dialog.getByRole("button", { name: "Close" }).click();
  expect((await (await state).json()) as SetState).toEqual({ maps: 5, set: null });
  const set: SetView = await (await made).json();
  expect(set.played).toEqual([]);
  expect(set.next.round).toBe(1);
  await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
  return set;
}

/** Guesses `year` on the map on screen; returns the stored result with the next round the server answered. */
async function guess(page: Page, year: string): Promise<RoundResult & { next?: SetRound | null }> {
  await page.getByRole("textbox", { name: "Year" }).fill(year);
  const answer = page.waitForResponse(isGuess);
  await button(page, "Guess").click();
  const response = await answer;
  expect(response.status()).toBe(200);
  return response.json();
}

const withoutNext = ({ guess, distance, score, span, clues }: RoundResult): RoundResult => ({ guess, distance, score, span, clues });

/** Plays maps from the one on screen to the fifth, checking each reveal; returns the five results in order. */
async function playOn(page: Page, from: number, before: RoundResult[] = []): Promise<RoundResult[]> {
  const results = [...before];
  const reveal = page.getByRole("region", { name: "Your result" });
  for (let k = from; k <= 5; k++) {
    await expect(progress(page)).toHaveText(`Map ${k} of 5`);
    // no skipping inside a set: the row's button starts a new set until the fifth map is guessed
    await expect(button(page, "New set")).toBeVisible();
    await expect(button(page, "Skip map")).toHaveCount(0);
    const answer = await guess(page, YEARS[k - 1]);
    results.push(withoutNext(answer));
    await expect(reveal.getByText(`${answer.score} / 100`, { exact: true })).toBeVisible();
    // each map's reveal has its one button, no Share
    await expect(reveal.getByRole("button", { name: "Share" })).toHaveCount(0);
    expect(await fits(page)).toBe(true);
    if (k < 5) {
      expect(answer.next?.round).toBe(k + 1);
      const next = reveal.getByRole("button", { name: `Next map (${k + 1} of 5)`, exact: true });
      expect(await onScreen(page, `Next map (${k + 1} of 5)`, reveal)).toBe(true);
      await next.click();
      await expect(reveal).toHaveCount(0);
      // the next map starts with no year either (Peter's phone test, 9 December 2026)
      await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
      await expect(button(page, "Guess")).toBeDisabled();
    } else {
      expect(answer.next).toBeNull();
      await expect(button(page, "Play again")).toBeVisible();
      await reveal.getByRole("button", { name: "See your set", exact: true }).click();
    }
  }
  return results;
}

/**
 * The room between the total ("412 / 500") and the average on the line under it, in CSS pixels: from the bottom of the
 * total's text to the top of the average's (Peter's phone test, 5 December 2026: the two nearly touched).
 */
async function roomUnderTotal(card: ReturnType<Page["getByRole"]>): Promise<number> {
  return card.evaluate((el) => {
    const boxes = (node: Element) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return [...range.getClientRects()].filter((r) => r.height > 0);
    };
    const total = el.querySelector("p[tabindex='-1'] > span[aria-hidden='true']")!;
    const average = [...el.querySelectorAll("p")].find((p) => p.textContent!.startsWith("Average"))!;
    return Math.min(...boxes(average).map((r) => r.top)) - Math.max(...boxes(total).map((r) => r.bottom));
  });
}

/** Checks the set card: the total out of 500, the average, the five scores in order, and its buttons on screen. */
async function checkSetCard(page: Page, results: RoundResult[]): Promise<void> {
  const card = page.getByRole("region", { name: "Your set" });
  await expect(card).toBeVisible();
  const scores = results.map((r) => r.score);
  const total = scores.reduce((a, b) => a + b, 0);
  await expect(card.getByText(`${total} / 500`, { exact: true })).toBeVisible();
  await expect(card.getByText(`Average ${Math.round(total / 5)} / 100`, { exact: true })).toBeVisible();
  await expect(card.getByText(`Total ${total} of 500, average ${Math.round(total / 5)}`, { exact: true })).toHaveCount(1);
  const maps = card.getByTestId("set-map");
  await expect(maps).toHaveCount(5);
  for (let i = 0; i < 5; i++) await expect(maps.nth(i)).toContainText(`Map ${i + 1}: ${scores[i]}`);
  // no year, span or clue, and none of a daily's countdown, streak or spread
  expect(await card.innerText()).not.toMatch(/It was|You guessed|Next puzzle in|streak/i);
  expect(await fits(page)).toBe(true);
  for (const name of ["Share", "Play again", "Hide"]) expect(await onScreen(page, name, card), name).toBe(true);
  expect(await roomUnderTotal(card)).toBeGreaterThanOrEqual(4);
}

for (const [name, device] of [["phone, 375 by 667", phone], ["phone, 320 by 568", narrow], ["phone, 402 by 874", large], ["desktop, 1280 by 800", desktop]] as const) {
  test.describe(`a whole random set on a ${name}`, () => {
    test.use({ ...device, permissions: ["clipboard-read", "clipboard-write"] });

    test("five maps in order, each reveal, the set card with the total and average, Share, then Play again", async ({ page, baseURL }) => {
      await noShareSheet(page);
      await openNewSet(page);
      // with older eras in the data, the line starts with the era's name and years ("Modern (1945–2025) · ")
      await expect(page.getByTestId("era-line")).toHaveText(/(^|· )Random set · Map 1 of 5$/);
      for (const control of ["Stats", "How to play", "New set"]) await expect(button(page, control)).toBeVisible();

      const results = await playOn(page, 1);
      await checkSetCard(page, results);

      const card = page.getByRole("region", { name: "Your set" });
      await card.getByRole("button", { name: "Share", exact: true }).click();
      await expect(card.getByRole("button", { name: "Copied" })).toBeVisible();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      const scores = results.map((r) => r.score);
      const address = `${new URL(baseURL!).origin}/era/modern/random`;
      expect(copied).toBe(setShareText(daySummary(scores), address));
      // the day's look (Peter, 10 December 2026) with "Random set" for the date and no streak line: a square per map,
      // coloured by its score, the total, the era's random address and #globeyear
      const square = (score: number) => (score >= 90 ? "🟩" : score >= 75 ? "🟨" : score >= 50 ? "🟧" : "🟥");
      const total = scores.reduce((a, b) => a + b, 0);
      expect(copied.split("\n")).toEqual(["🌍 Modern · Random set 🌍", `${scores.map(square).join("")} = ${total}`, "", address, "#globeyear"]);
      // no four digits but the address's port
      expect(copied.split("\n").filter((line) => line !== address).join("\n")).not.toMatch(/[0-9]{4}/);
      for (const r of results) {
        expect(copied).not.toContain(String(r.span.startYear));
        expect(copied).not.toContain(String(r.guess));
      }

      // Hide folds the card to its score line, and Show brings it back
      await card.getByRole("button", { name: "Hide", exact: true }).click();
      await expect(card.getByTestId("set-map").first()).toBeHidden();
      await card.getByRole("button", { name: "Show", exact: true }).click();
      await expect(card.getByTestId("set-map").first()).toBeVisible();

      // Play again starts a fresh set, never the one just finished
      const made = page.waitForResponse(isSetPost);
      await card.getByRole("button", { name: "Play again", exact: true }).click();
      const fresh: SetView = await (await made).json();
      expect(fresh.next.round).toBe(1);
      await expect(progress(page)).toHaveText("Map 1 of 5");
      await expect(page.getByRole("region", { name: "Your set" })).toHaveCount(0);
      await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    });
  });
}

test.describe("a half-played set", () => {
  test.use(phone);

  test("a reload after map 2 resumes on map 3; New set starts a fresh one in its place", async ({ page }) => {
    const set = await openNewSet(page);
    const first: RoundResult[] = [];
    for (let k = 1; k <= 2; k++) {
      first.push(withoutNext(await guess(page, YEARS[k - 1])));
      if (k === 1) await page.getByRole("button", { name: "Next map (2 of 5)" }).click();
    }

    const state = page.waitForResponse(isSetGet);
    await page.reload();
    const resumed = ((await (await state).json()) as SetState).set!;
    expect(resumed.played.map((p) => p.result)).toEqual(first);
    expect(resumed.played[0].puzzleId).toBe(set.next.puzzleId);
    expect(resumed.next.round).toBe(3);
    await expect(progress(page)).toHaveText("Map 3 of 5");
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");

    const made = page.waitForResponse(isSetPost);
    await button(page, "New set").click();
    const fresh: SetView = await (await made).json();
    expect(fresh.next.round).toBe(1);
    expect(fresh.next.puzzleId).not.toBe(set.next.puzzleId);
    await expect(progress(page)).toHaveText("Map 1 of 5");
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");

    // the fresh set is the one a reload now resumes
    const again = page.waitForResponse(isSetGet);
    await page.reload();
    expect(((await (await again).json()) as SetState).set?.next.puzzleId).toBe(fresh.next.puzzleId);
  });
});

test.describe("a set replaced in another tab", () => {
  test.use(phone);

  test("a guess on the dropped set opens the new one on its first map, and nothing is stored", async ({ page, baseURL }) => {
    await openNewSet(page);
    await page.getByRole("textbox", { name: "Year" }).fill(YEARS[0]);
    // another tab of the same browser starts a new set
    const made = await page.request.post("/api/random/set", { headers: { Origin: new URL(baseURL!).origin }, data: {} });
    expect(made.status()).toBe(200);
    const fresh: SetView = await made.json();

    const refused = page.waitForResponse(isGuess);
    const resumed = page.waitForResponse(isSetGet);
    await button(page, "Guess").click();
    expect((await refused).status()).toBe(404);
    expect(((await (await resumed).json()) as SetState).set?.next.puzzleId).toBe(fresh.next.puzzleId);
    await expect(progress(page)).toHaveText("Map 1 of 5");
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    await expect(page.getByRole("region", { name: "Your result" })).toHaveCount(0);
  });
});

test.describe("the stats after a set", () => {
  test.use(desktop);

  test("the random line counts finished sets, by their average", async ({ page }) => {
    await openNewSet(page);
    const results = await playOn(page, 1);
    const total = results.reduce((a, r) => a + r.score, 0);
    await button(page, "Stats").click();
    const sheet = page.getByRole("dialog", { name: "Your stats" });
    await expect(sheet.getByText(`Random sets: 1 played, average ${Math.round(total / 5)}`, { exact: true })).toBeVisible();
  });
});
