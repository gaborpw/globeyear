// The five-map daily in a real browser (docs/five-map-daily.md, section 6), against the second server that
// playwright.config.ts starts for it: the same build on the same database, with FIVE_MAP_FROM set to today's UTC date.
// So today is a five-map day there and yesterday a one-map day. Every other spec runs against the first server, whose
// FIVE_MAP_FROM is off, and keeps checking that the page plays exactly as before without it.
//
// The browser's clock zone is UTC here, so the page's own date is the server's today, the switch's date. Each test is
// a new browser context, so a new player whose day is unplayed whatever the database holds.
import { devices } from "@playwright/test";
import type { Page, Response } from "@playwright/test";
import { expect, forwardedFor, test } from "./fixtures";
import { daySummary } from "../src/game/day";
import { dayShareText, forShareSheet } from "../src/game/share";

type RoundResult = { guess: number; distance: number; score: number; span: { startYear: number; endYear: number }; clues: string[] };
type DayRound = { round: number; puzzleId: string; view: { lon: number; lat: number } };
type DayView = {
  era: string;
  number: number;
  maps: 1 | 5;
  range: { min: number; max: number };
  played: Array<DayRound & { result: RoundResult }>;
  next: DayRound | null;
  score: number | null;
  common: number[] | null;
};

/** The day as the server has it for this browser's player, read with the page's own cookie. */
async function dayOf(page: Page, date: string): Promise<DayView> {
  const answer = await page.request.get(`/api/day?date=${date}`);
  expect(answer.status()).toBe(200);
  return answer.json();
}

const phone = { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent };
const narrow = { ...phone, viewport: { width: 320, height: 568 } };
/** Peter's iPhone 17 Pro in Safari. */
const large = { ...phone, viewport: { width: 402, height: 874 } };
const desktop = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, userAgent: devices["Desktop Chrome"].userAgent };

const YEARS = ["1990", "1975", "2005", "1960", "2015"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const isDay = (r: Response) => /\/api\/day\?/.test(r.url());
const isGuess = (r: Response) => r.url().endsWith("/api/guess");

const today = () => new Date().toISOString().slice(0, 10);
/** The date before a YYYY-MM-DD date. */
const dayBefore = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const sum = (scores: number[]) => scores.reduce((a, b) => a + b, 0);
const mean = (scores: number[]) => Math.round(sum(scores) / scores.length);

test.use({ timezoneId: "UTC" });

/** No share sheet, so Share copies the whole text, which the test reads back from the clipboard. */
async function noShareSheet(page: Page): Promise<void> {
  await page.addInitScript(() => {
    delete (Navigator.prototype as { share?: unknown }).share;
  });
}

/** A share sheet that takes what it is given, recorded in `shared`; clipboard writes are recorded in `copied`, not made. */
async function recordingShareSheet(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { shared: unknown[]; copied: string[] };
    w.shared = [];
    w.copied = [];
    Object.defineProperty(Navigator.prototype, "share", { configurable: true, value: async (data: unknown) => void w.shared.push(data) });
    Object.defineProperty(Clipboard.prototype, "writeText", { configurable: true, value: async (text: string) => void w.copied.push(text) });
  });
}

/** What the recording share sheet and clipboard were given. */
const recorded = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { shared: unknown[]; copied: string[] };
    return { shared: w.shared, copied: w.copied };
  });

/**
 * The day's share text as Peter picked it (10 December 2026), worked out here on its own, apart from
 * src/game/share.ts: the date in English as Intl writes it, the streak and average line when given, a square per map in
 * the day's common order coloured by its score, the total, a blank line, the address and #globeyear.
 */
function expectedDayText(d: { date: string; scores: number[]; common: number[]; daily: { streak: number; average: number } | null; url: string }): string {
  const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${d.date}T12:00:00Z`));
  const square = (score: number) => (score >= 90 ? "🟩" : score >= 75 ? "🟨" : score >= 50 ? "🟧" : "🟥");
  return [
    `🌍 Modern · ${date} 🌍`,
    ...(d.daily ? [`🔥 ${d.daily.streak} | Avg. Score: ${d.daily.average}`] : []),
    `${d.common.map((k) => square(d.scores[k - 1])).join("")} = ${sum(d.scores)}`,
    "",
    d.url,
    "#globeyear",
  ].join("\n");
}

/** Waits until the day card shows the streak from the stats asked for after the fifth guess, which Share then uses. */
async function streakIn(page: Page, streak: number): Promise<void> {
  await expect(page.getByRole("region", { name: "Your day" }).getByText(`Come back tomorrow to keep your ${streak}-day streak`, { exact: true })).toBeVisible();
}

/**
 * Opens / on a first visit: How to play is closed, and the day answers with five maps. Returns the day and the date the
 * page asked for it with, which every guess of the day then carries, even one sent after the next UTC midnight.
 */
async function openDay(page: Page): Promise<{ view: DayView; date: string }> {
  const day = page.waitForResponse(isDay);
  await page.goto("/era/modern");
  const dialog = page.getByRole("dialog", { name: "How to play" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("A guess inside the answer’s span of years scores 100. Your day’s score is the average of the five.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  const answer = await day;
  const date = new URL(answer.url()).searchParams.get("date")!;
  const view: DayView = await answer.json();
  expect(view.maps).toBe(5);
  await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
  return { view, date };
}

/** Guesses `year` on the map on screen, and returns the stored result with the next round the server answered. */
async function guess(page: Page, year: string): Promise<RoundResult & { next?: DayRound | null }> {
  await page.getByRole("textbox", { name: "Year" }).fill(year);
  const answer = page.waitForResponse(isGuess);
  await page.getByRole("button", { name: "Guess" }).click();
  const response = await answer;
  expect(response.status()).toBe(200);
  return response.json();
}

/** A guess's answer as the day keeps it: the result without the next round. */
const withoutNext = ({ guess, distance, score, span, clues }: RoundResult): RoundResult => ({ guess, distance, score, span, clues });

const progress = (page: Page) => page.getByTestId("day-progress");

/** Nothing on the page scrolls. */
const fits = (page: Page) => page.evaluate(() => document.scrollingElement!.scrollHeight <= window.innerHeight && window.scrollY === 0);

/** True when the element is wholly inside the window. */
async function onScreen(page: Page, name: string, within: ReturnType<Page["getByRole"]>): Promise<boolean> {
  const box = (await within.getByRole("button", { name, exact: true }).boundingBox())!;
  const { width, height } = page.viewportSize()!;
  return box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height;
}

/** Plays maps from the one on screen to the fifth, checking each reveal; returns the five results in order. */
async function playOn(page: Page, date: string, from: number, before: RoundResult[] = []): Promise<RoundResult[]> {
  const results = [...before];
  const reveal = page.getByRole("region", { name: "Your result" });
  for (let k = from; k <= 5; k++) {
    await expect(progress(page)).toHaveText(`Map ${k} of 5`);
    const sent = page.waitForRequest((r) => r.url().endsWith("/api/guess"));
    const answer = await guess(page, YEARS[k - 1]);
    const { next } = answer;
    const result = withoutNext(answer);
    // every guess of the day carries the day's own date
    expect((await sent).postDataJSON().localDate).toBe(date);
    results.push(result);
    await expect(reveal.getByText(`${result.score} / 100`, { exact: true })).toBeVisible();
    // the reveal has no Share and no countdown: those come once, with the day
    await expect(reveal.getByRole("button", { name: "Share" })).toHaveCount(0);
    await expect(reveal.getByText(/^Next puzzle in/)).toHaveCount(0);
    expect(await fits(page)).toBe(true);
    if (k < 5) {
      expect(next?.round).toBe(k + 1);
      const button = reveal.getByRole("button", { name: `Next map (${k + 1} of 5)`, exact: true });
      await expect(button).toBeVisible();
      expect(await onScreen(page, `Next map (${k + 1} of 5)`, reveal)).toBe(true);
      await button.click();
      await expect(reveal).toHaveCount(0);
      // the next map starts with no year either (Peter's phone test, 9 December 2026)
      await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
      await expect(page.getByRole("slider", { name: "Year" })).toHaveAttribute("aria-valuetext", "No year picked");
      await expect(page.getByRole("button", { name: "Guess" })).toBeDisabled();
    } else {
      expect(next).toBeNull();
      await reveal.getByRole("button", { name: "See your day", exact: true }).click();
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

/** Checks the day card: the five scores in order, their total and average, the countdown and the buttons on screen. */
async function checkDayCard(page: Page, results: RoundResult[]): Promise<void> {
  const card = page.getByRole("region", { name: "Your day" });
  await expect(card).toBeVisible();
  const scores = results.map((r) => r.score);
  // the total large, out of 500, and the average, the day's score, under it; a screen reader hears both at once
  await expect(card.getByText(`${sum(scores)} / 500`, { exact: true })).toBeVisible();
  await expect(card.getByText(`Average ${mean(scores)} / 100`, { exact: true })).toBeVisible();
  await expect(card.getByText(`Total ${sum(scores)} of 500, average ${mean(scores)}`, { exact: true })).toHaveCount(1);
  const maps = card.getByTestId("day-map");
  await expect(maps).toHaveCount(5);
  for (let i = 0; i < 5; i++) await expect(maps.nth(i)).toContainText(`Map ${i + 1}: ${scores[i]}`);
  await expect(card.getByText(/^Next puzzle in/)).toBeVisible();
  // under five players who finished today, the count only, as a plain note in the soft ink, not bold
  await expect(card.getByText(/^Everyone’s scores show once a few more have played\.$|^You scored higher than/)).toBeVisible();
  const few = card.getByText(/^Everyone’s scores show once/);
  if ((await few.count()) > 0) {
    const look = await few.evaluate((el) => {
      const own = getComputedStyle(el), next = getComputedStyle(el.parentElement!.querySelector("p:not([class*='few'])")!);
      return { weight: own.fontWeight, muted: own.color !== next.color };
    });
    expect(look).toEqual({ weight: "400", muted: true });
  }
  expect(await roomUnderTotal(card)).toBeGreaterThanOrEqual(4);
  // no year, span or clue on the card
  expect(await card.innerText()).not.toMatch(/It was|You guessed/);
  expect(await fits(page)).toBe(true);
  expect(await card.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  for (const name of ["Share", "Hide"]) expect(await onScreen(page, name, card), name).toBe(true);
}

for (const [name, device] of [["phone, 375 by 667", phone], ["phone, 320 by 568", narrow], ["phone, 402 by 874", large], ["desktop, 1280 by 800", desktop]] as const) {
  test.describe(`a whole five-map day on a ${name}`, () => {
    test.use({ ...device, permissions: ["clipboard-read", "clipboard-write"] });

    test("five maps in order, each reveal, the day card with five scores, the total and the average, and Share", async ({ page, baseURL }) => {
      await noShareSheet(page);
      const { view, date } = await openDay(page);
      expect(view.played).toEqual([]);
      expect(view.next?.round).toBe(1);
      // with older eras in the data, the line starts with the era's name and years ("Modern (1945–2025) · ")
      await expect(page.getByTestId("era-line")).toHaveText(new RegExp(`(^|· )Daily #${view.number} · Map 1 of 5$`));
      // the header's row keeps its buttons
      for (const control of ["Dark theme", "Stats", "How to play", "Play random"]) await expect(page.getByRole("button", { name: control, exact: true })).toBeVisible();

      const results = await playOn(page, date, 1);
      await checkDayCard(page, results);

      // Share copies the day's text (Peter, 10 December 2026): the date, the streak and average of a first day (1, and
      // the day's own score), the squares and the total, the address and #globeyear
      const card = page.getByRole("region", { name: "Your day" });
      await streakIn(page, 1);
      await card.getByRole("button", { name: "Share", exact: true }).click();
      await expect(card.getByRole("button", { name: "Copied" })).toBeVisible();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      const scores = results.map((r) => r.score);
      // the squares go in the day's common order (the finished day's `common`), not this player's own
      const { common } = await dayOf(page, date);
      expect([...common!].sort()).toEqual([1, 2, 3, 4, 5]);
      // the modern daily's own page (docs/all-eras-daily.md, section 5)
      const address = `${new URL(baseURL!).origin}/era/modern`;
      expect(copied).toBe(expectedDayText({ date, scores, common: common!, daily: { streak: 1, average: mean(scores) }, url: address }));
      expect(copied).toBe(dayShareText({ ...daySummary(scores), date, common, daily: { streak: 1, average: mean(scores) } }, address));
      expect(copied.split("\n").slice(-3)).toEqual(["", address, "#globeyear"]);
      // no year guessed or answered: the date line holds the calendar's year, and the rest no four digits but the
      // address's port
      const rest = copied.split("\n").slice(1).filter((line) => line !== address).join("\n");
      expect(rest).not.toMatch(/[0-9]{4}/);
      for (const r of results) {
        expect(rest).not.toContain(String(r.span.startYear));
        expect(rest).not.toContain(String(r.guess));
      }
      expect(copied).not.toMatch(/off by|exact|span|clue|\byears?\b/i);

      // Hide folds the card to its score line, and Show brings it back
      await card.getByRole("button", { name: "Hide", exact: true }).click();
      await expect(card.getByTestId("day-map").first()).toBeHidden();
      await card.getByRole("button", { name: "Show", exact: true }).click();
      await expect(card.getByTestId("day-map").first()).toBeVisible();
    });
  });
}

test.describe("a half-played day", () => {
  test.use(phone);

  test("a reload after map 2 opens map 3, and one after map 5 opens the day card", async ({ page }) => {
    const { date } = await openDay(page);
    const first: RoundResult[] = [];
    for (let k = 1; k <= 2; k++) {
      await expect(progress(page)).toHaveText(`Map ${k} of 5`);
      first.push(withoutNext(await guess(page, YEARS[k - 1])));
      if (k === 1) await page.getByRole("button", { name: "Next map (2 of 5)" }).click();
    }

    const day = page.waitForResponse(isDay);
    await page.reload();
    const view: DayView = await (await day).json();
    expect(view.played.map((p) => p.result)).toEqual(first);
    expect(view.next?.round).toBe(3);
    await expect(progress(page)).toHaveText("Map 3 of 5");
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    await expect(page.getByRole("region", { name: "Your result" })).toHaveCount(0);

    const results = await playOn(page, date, 3, first);
    await checkDayCard(page, results);

    await page.reload();
    await checkDayCard(page, results);
    await expect(page.getByRole("button", { name: "Guess" })).toHaveCount(0);
    await expect(progress(page)).toHaveText("Map 5 of 5");
  });
});

// The modern days from 10 December 2026 were drawn again once, played or not (migration 0009): a tab left open on the
// day held rounds the server no longer had. Played on, it asks for the day again rather than saying it cannot reach
// the server. Here the server still has the day, so the not_found is made up, once, by the test; asked again, the day
// opens as the server has it.
test.describe("a round the server no longer has", () => {
  test.use(phone);
  const NOT_FOUND = JSON.stringify({ error: "Not found.", code: "not_found", requestId: "00000000-0000-4000-8000-000000000000" });

  test("its guess opens the day again, as the server has it, and play goes on", async ({ page }) => {
    await openDay(page);
    await guess(page, YEARS[0]);
    await page.getByRole("button", { name: "Next map (2 of 5)" }).click();
    await expect(progress(page)).toHaveText("Map 2 of 5");

    await page.route("**/api/guess", (route) => route.fulfill({ status: 404, contentType: "application/json", body: NOT_FOUND }), { times: 1 });
    const again = page.waitForResponse(isDay);
    await page.getByRole("textbox", { name: "Year" }).fill(YEARS[1]);
    await page.getByRole("button", { name: "Guess" }).click();
    const view: DayView = await (await again).json();
    expect(view.next?.round).toBe(2);
    await expect(progress(page)).toHaveText("Map 2 of 5");
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    await expect(page.getByText("Can't reach Globeyear", { exact: false })).toHaveCount(0);
    expect((await guess(page, YEARS[1])).next?.round).toBe(3);
  });

  test("its next map opens the day again, as the server has it, rather than saying the era is not here", async ({ page }) => {
    await openDay(page);
    // the next map's file, fetched while the reveal is read and once more on Next map
    await page.route(/\/api\/puzzle\/[^/]+\/map$/, (route) => route.fulfill({ status: 404, contentType: "application/json", body: NOT_FOUND }), { times: 2 });
    await guess(page, YEARS[0]);
    const again = page.waitForResponse(isDay);
    await page.getByRole("button", { name: "Next map (2 of 5)" }).click();
    expect((await (await again).json()).next?.round).toBe(2);
    await expect(progress(page)).toHaveText("Map 2 of 5");
    await expect(page.getByText("This era is not here yet.")).toHaveCount(0);
    expect((await guess(page, YEARS[1])).next?.round).toBe(3);
  });
});

// Peter, 5 December 2026: "Shuffle per player". Everyone plays the day's five maps, each in an order of their own, so
// two friends' "Map 3" are not the same map; the share text's rows go in the day's common order, so row 3 is.
test.describe("two players on the same day", () => {
  test.use({ ...desktop, permissions: ["clipboard-read", "clipboard-write"] });

  /** Plays the whole day in `page` guessing 1990 on every map, and answers the day, the share text and the card's scores. */
  async function playDay(page: Page) {
    await noShareSheet(page);
    const { date } = await openDay(page);
    const reveal = page.getByRole("region", { name: "Your result" });
    const scores: number[] = [];
    for (let k = 1; k <= 5; k++) {
      await expect(progress(page)).toHaveText(`Map ${k} of 5`);
      const answer = await guess(page, "1990");
      scores.push(answer.score);
      if (k < 5) {
        expect(answer.next?.round).toBe(k + 1);
        await reveal.getByRole("button", { name: `Next map (${k + 1} of 5)`, exact: true }).click();
        await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
      } else {
        expect(answer.next).toBeNull();
        await reveal.getByRole("button", { name: "See your day", exact: true }).click();
      }
    }
    const day = await dayOf(page, date);
    // the card shows the maps as this player played them
    const card = page.getByRole("region", { name: "Your day" });
    const maps = card.getByTestId("day-map");
    for (let i = 0; i < 5; i++) await expect(maps.nth(i)).toContainText(`Map ${i + 1}: ${scores[i]}`);
    // a first day for each: streak 1, and the same scores give the same average
    await streakIn(page, 1);
    await card.getByRole("button", { name: "Share", exact: true }).click();
    await expect(card.getByRole("button", { name: "Copied" })).toBeVisible();
    const shared = await page.evaluate(() => navigator.clipboard.readText());
    return { day, shared, ids: day.played.map((p) => p.puzzleId) };
  }

  test("the same five maps in different orders; the same year on every map gives both the same share text", async ({ page, browser, clientAddress, baseURL }) => {
    const first = await playDay(page);
    expect(first.day.played.map((p) => p.round)).toEqual([1, 2, 3, 4, 5]);
    // Each new player's order is drawn from a keyed hash of the player's id: two match 1 time in 120. Up to three more
    // players, each in a browser of its own, until one's order differs (all three matching: 1 in 1.7 million).
    let other: Awaited<ReturnType<typeof playDay>> | null = null;
    for (let i = 0; i < 3 && (other === null || other.ids.join() === first.ids.join()); i++) {
      const context = await browser.newContext({
        ...desktop,
        baseURL,
        timezoneId: "UTC",
        permissions: ["clipboard-read", "clipboard-write"],
        extraHTTPHeaders: { "X-Forwarded-For": forwardedFor(clientAddress) },
      });
      try {
        other = await playDay(await context.newPage());
      } finally {
        await context.close();
      }
    }
    // the same five maps of the day, each player's in their own order
    expect([...other!.ids].sort()).toEqual([...first.ids].sort());
    expect(new Set(first.ids).size).toBe(5);
    expect(other!.ids).not.toEqual(first.ids);
    expect(other!.day.number).toBe(first.day.number);
    // the same guess on every map: each map scores the same for both, so the rows in the day's common order match
    expect(other!.shared).toBe(first.shared);
    const inCommon = (d: DayView) => d.common!.map((k) => d.played[k - 1].puzzleId);
    expect(inCommon(other!.day)).toEqual(inCommon(first.day));
  });
});

// The day's text through a share sheet (src/lib/share.ts): the address is no longer its last line, as #globeyear follows
// it (Peter, 10 December 2026), so the sheet's url is found by its own line, and #globeyear stays in the text.
test.describe("the day's Share through a share sheet", () => {
  test.use({ ...desktop, permissions: ["clipboard-read", "clipboard-write"] });

  test("off an iPhone: the address as the sheet's url, the other lines as its text with #globeyear, nothing copied", async ({ page, baseURL }) => {
    await recordingShareSheet(page);
    const { date } = await openDay(page);
    const results = await playOn(page, date, 1);
    await streakIn(page, 1);
    await page.getByRole("region", { name: "Your day" }).getByRole("button", { name: "Share", exact: true }).click();
    await expect.poll(async () => (await recorded(page)).shared).toHaveLength(1);
    const { common } = await dayOf(page, date);
    const scores = results.map((r) => r.score);
    const address = `${new URL(baseURL!).origin}/era/modern`;
    const whole = expectedDayText({ date, scores, common: common!, daily: { streak: 1, average: mean(scores) }, url: address });
    const { shared, copied } = await recorded(page);
    expect(shared).toEqual([{ text: whole.split("\n").filter((line) => line !== address).join("\n"), url: address }]);
    expect(shared).toEqual([forShareSheet(whole)]);
    const [data] = shared as { text: string; url: string }[];
    expect(data.text.split("\n").slice(-2)).toEqual(["", "#globeyear"]);
    expect(data.text).not.toContain(address);
    expect(copied).toEqual([]);
  });
});

test.describe("the day's Share on an iPhone", () => {
  // the iPhone's user agent on the phone size the other tests use: the page reads it as an iPhone
  test.use({ ...phone, userAgent: devices["iPhone 15"].userAgent, permissions: ["clipboard-read", "clipboard-write"] });

  test("the share sheet gets the whole text alone, the address and #globeyear in it, and no url", async ({ page, baseURL }) => {
    await recordingShareSheet(page);
    const { date } = await openDay(page);
    const results = await playOn(page, date, 1);
    await streakIn(page, 1);
    await page.getByRole("region", { name: "Your day" }).getByRole("button", { name: "Share", exact: true }).click();
    await expect.poll(async () => (await recorded(page)).shared).toHaveLength(1);
    const { common } = await dayOf(page, date);
    const scores = results.map((r) => r.score);
    const text = expectedDayText({ date, scores, common: common!, daily: { streak: 1, average: mean(scores) }, url: `${new URL(baseURL!).origin}/era/modern` });
    expect((await recorded(page)).shared).toEqual([{ text }]);
  });
});

// The streak and the average come from the stats the round asks for after the fifth guess. Should those fail, the text
// leaves their line out rather than guess it.
test.describe("the day's Share when the stats cannot be loaded", () => {
  test.use({ ...desktop, permissions: ["clipboard-read", "clipboard-write"] });

  test("the streak line is left out; the date, the squares, the total, the address and #globeyear are there", async ({ page, baseURL }) => {
    await noShareSheet(page);
    await page.route(/\/api\/stats\?/, (route) => route.abort());
    const { date } = await openDay(page);
    const results = await playOn(page, date, 1);
    const card = page.getByRole("region", { name: "Your day" });
    await expect(card).toBeVisible();
    await expect(card.getByText(/^Come back tomorrow/)).toHaveCount(0);
    await card.getByRole("button", { name: "Share", exact: true }).click();
    await expect(card.getByRole("button", { name: "Copied" })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const { common } = await dayOf(page, date);
    const scores = results.map((r) => r.score);
    expect(copied).toBe(expectedDayText({ date, scores, common: common!, daily: null, url: `${new URL(baseURL!).origin}/era/modern` }));
    expect(copied).not.toContain("🔥");
  });
});

test.describe("the stats after a five-map day", () => {
  test.use({ ...desktop, permissions: ["clipboard-read", "clipboard-write"] });

  test("a one-map day before the switch and a five-map day: played 2, their average, the streak, the five-map rule and both calendar days", async ({ page, baseURL }) => {
    // Yesterday was before the switch: a one-map day, played through the API with this browser's own cookie. Its date
    // is taken once, so a run that crosses UTC midnight still plays and looks for the same two days.
    const yesterday = dayBefore(today());
    const before = await page.request.get(`/api/day?date=${yesterday}`);
    expect(before.status()).toBe(200);
    const oneMap: DayView = await before.json();
    expect(oneMap.maps).toBe(1);
    const stored = await page.request.post("/api/guess", {
      headers: { Origin: new URL(baseURL!).origin },
      data: { puzzleId: oneMap.next!.puzzleId, year: 2000, tookMs: 5000, localDate: yesterday },
    });
    expect(stored.status()).toBe(200);
    const old: RoundResult = await stored.json();

    await noShareSheet(page);
    const { date } = await openDay(page);
    expect(dayBefore(date)).toBe(yesterday);
    const results = await playOn(page, date, 1);
    const average = mean(results.map((r) => r.score));
    await checkDayCard(page, results);

    // Share gives the streak of two days and the average of both, the numbers the Stats sheet shows below
    await streakIn(page, 2);
    const card = page.getByRole("region", { name: "Your day" });
    await card.getByRole("button", { name: "Share", exact: true }).click();
    await expect(card.getByRole("button", { name: "Copied" })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied.split("\n")[1]).toBe(`🔥 2 | Avg. Score: ${Math.round((average + old.score) / 2)}`);

    await page.getByRole("button", { name: "Stats", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Your stats" });
    await expect(sheet.getByText("Current streak", { exact: true })).toBeVisible();
    const tile = (label: string) => sheet.locator("dl > div").filter({ has: page.locator("dt", { hasText: new RegExp(`^${label}$`) }) }).locator("dd");
    await expect(tile("Played")).toHaveText("2");
    await expect(tile("Average")).toHaveText(String(Math.round((average + old.score) / 2)));
    await expect(tile("Current streak")).toHaveText("2");
    await expect(sheet.getByText(/^Finish all five maps of each day's daily to keep your streak\./)).toBeVisible();

    // the calendar: today's five-map day by its average, yesterday's one-map day as before
    const label = (date: string) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
    await expect(sheet.getByRole("cell", { name: `${label(date)}: average ${average} of 5 maps`, exact: true })).toBeVisible();
    if (yesterday.slice(0, 7) !== date.slice(0, 7)) await sheet.getByRole("button", { name: "Previous month" }).click();
    const off = old.distance === 0 ? "exact" : old.distance === 1 ? "off by 1 year" : `off by ${old.distance} years`;
    await expect(sheet.getByRole("cell", { name: `${label(yesterday)}: ${old.score}, ${off}`, exact: true })).toBeVisible();

    // Random play after the day (a random set here, e2e/random-set.spec.ts): the daily's rule is still the five-map one
    await sheet.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("region", { name: "Your day" }).getByRole("button", { name: "Play random", exact: true }).click();
    await expect(page).toHaveURL(/\/random$/);
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    await page.getByRole("button", { name: "Stats", exact: true }).click();
    await expect(sheet.getByText(/^Finish all five maps of each day's daily to keep your streak\./)).toBeVisible();
  });
});

// Peter's report, 5 December 2026: in a maximised desktop window the round's line, "Modern (1945–2025) · Daily #3 ·
// Map 1 of 5", ran on under the globe's disc, "of 5" hidden behind it. On a wide window the header now has a band of
// its own above the globe, and on a phone the globe keeps below the header when there is room. Every line of the
// round's text is on the screen, clear of the disc, and nothing is laid over it.
// From his phone test the same day: "Map 1 of 5" was easy to miss in the small grey line. It is now in the ink's colour
// and bold, and on a phone (ownLine) on a line of its own under the era and the daily's number.
async function lineClearOfGlobe(page: Page, ownLine: boolean | null) {
  const line = page.getByTestId("era-line");
  await expect(line).toContainText("Map 1 of 5");
  const check = await line.evaluate((el) => {
    // the header takes no taps but its buttons' (pointer-events), and elementFromPoint passes over what takes none
    (el as HTMLElement).style.pointerEvents = "auto";
    const canvas = document.querySelector("canvas")!.getBoundingClientRect();
    const cx = canvas.x + canvas.width / 2, cy = canvas.y + canvas.height / 2, r = canvas.width * 0.475;
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter((t) => t.width > 0 && t.height > 0);
    return {
      lines: rects.length,
      over: rects.filter((t) => Math.hypot(Math.max(t.left, Math.min(cx, t.right)) - cx, Math.max(t.top, Math.min(cy, t.bottom)) - cy) < r).length,
      off: rects.filter((t) => t.left < 0 || t.top < 0 || t.right > innerWidth || t.bottom > innerHeight).length,
      covered: rects.filter((t) => !el.contains(document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2))).length,
    };
  });
  expect(check.lines).toBeGreaterThan(0);
  expect(check).toEqual({ lines: check.lines, over: 0, off: 0, covered: 0 });

  const count = await progress(page).evaluate((el) => {
    const line = el.closest("p")!, style = getComputedStyle(el), lineStyle = getComputedStyle(line);
    const box = el.getBoundingClientRect(), lineBox = line.getBoundingClientRect();
    return {
      weight: Number(style.fontWeight),
      inInk: style.color !== lineStyle.color,
      bigger: parseFloat(style.fontSize) >= parseFloat(lineStyle.fontSize),
      startsLine: Math.abs(box.left - lineBox.left) < 1 && box.top > lineBox.top + 1,
    };
  });
  expect(count).toEqual({ weight: 700, inInk: true, bigger: true, startsLine: ownLine ?? count.startsLine });
}

test.describe("the round's line on a wide window", () => {
  test.use(desktop);
  for (const [width, height] of [[1920, 1080], [1512, 860], [1280, 720], [1024, 768], [800, 560]]) {
    test(`at ${width} by ${height} it is readable above the globe, clear of the disc`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openDay(page);
      // at 800 px the line wraps under the buttons, so "Map 1 of 5" may start a line there; elsewhere it follows a dot
      await lineClearOfGlobe(page, width > 800 ? false : null);
      // the globe's box starts under the header's band, so the disc's top never meets the page's top
      const header = (await page.locator("header").first().boundingBox())!, canvas = (await page.locator("canvas").boundingBox())!;
      expect(canvas.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
    });
  }
});

for (const [name, device] of [["375 px phone", phone], ["320 px phone", narrow], ["402 px phone", { ...phone, viewport: { width: 402, height: 874 } }]] as const) {
  test.describe(`the round's line on a ${name}`, () => {
    test.use(device);
    test("is readable above the globe, clear of the disc, with the map count on a line of its own", async ({ page }) => {
      await openDay(page);
      await lineClearOfGlobe(page, true);
      // and in a wide font, wider than the Mac's system font, as CI's Linux one is: there "Map 1 of 5" once ran past
      // the screen's edge on a 320 px phone (pull request 53). Through the CSSOM: the page's Content Security Policy
      // refuses a <style> tag.
      await page.evaluate(() => {
        for (const el of document.querySelectorAll<HTMLElement>("header, header *")) el.style.setProperty("font-family", 'Verdana, "DejaVu Sans", sans-serif', "important");
      });
      await lineClearOfGlobe(page, true);
    });
  });
}
