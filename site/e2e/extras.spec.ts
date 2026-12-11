// Task 10b in a real browser, on a phone (Pixel 7) and a desktop window: after a daily guess, the countdown, the
// streak and today's spread; Share through the device's share sheet or, without one, the clipboard; and the Stats
// sheet's best score, calendar, badges, streak rule and Share stats. Played through the real API and maps
// (playwright.config.ts starts the production build on the database in DATABASE_URL). Each test is a new browser
// context, so a new player: today's daily is unplayed for it, and its streak starts at 1.
//
// Today's spread counts the counted players of today's daily in that database (src/server/spread-count.ts), other test
// runs included, so a test accepts either the spread or "Not enough players yet today"; the one that needs the spread
// stores four counted results of other players first. One test stores a result of its own player's directly in the
// database, on a day of the month before, so the calendar has a month to move back to.
import { randomBytes } from "node:crypto";
import { devices } from "@playwright/test";
import type { Page, Response } from "@playwright/test";
import postgres from "postgres";
import { expect, test } from "./fixtures";
import { localTarget } from "../test/db/target";
import { forShareSheet, shareText, statsShareText } from "../src/game/share";

const pixel7 = (({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch }) => ({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch }))(devices["Pixel 7"]);
const desktop = { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, userAgent: devices["Desktop Chrome"].userAgent };

/** The database the server uses, checked as playwright.config.ts checks it: a Postgres on this machine only. */
const database = localTarget(process.env, "the browser tests");

const RULE = "Play the daily before your midnight to keep your streak. Random rounds don't count.";
const COUNTDOWN = /^Next puzzle in ((\d+h )?\d+m|less than a minute)$/;
const SPREAD = /^(You scored higher than \d{1,3}% of today's players|Everyone’s scores show once a few more have played\.)$/;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

type PuzzleView = { puzzleId: string; number: number | null };
type RoundResult = { guess: number; distance: number; score: number };

const isPuzzle = (r: Response) => /\/api\/(daily|random)(\?|$)/.test(r.url());
const isSpread = (url: string) => /\/api\/puzzle\/[^/]+\/spread$/.test(url);

/** Opens a round on its first visit, closes How to play, and returns the puzzle the page was given. */
async function openRound(page: Page, path: "/era/modern" | "/era/modern/random"): Promise<PuzzleView> {
  const puzzle = page.waitForResponse(isPuzzle);
  await page.goto(path);
  const help = page.getByRole("dialog", { name: "How to play" });
  await expect(help).toBeVisible();
  await help.getByRole("button", { name: "Close" }).click();
  const view: PuzzleView = await (await puzzle).json();
  await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
  return view;
}

/** Types a year, presses Guess, and returns the stored result. */
async function guess(page: Page, year: string): Promise<RoundResult> {
  await page.getByRole("textbox", { name: "Year" }).fill(year);
  const answer = page.waitForResponse((r) => r.url().endsWith("/api/guess"));
  await page.getByRole("button", { name: "Guess" }).click();
  const response = await answer;
  expect(response.status()).toBe(200);
  await expect(page.getByRole("region", { name: "Your result" })).toBeVisible();
  return response.json();
}

/**
 * Replaces navigator.share and the clipboard for a test, recording what each is given:
 * - "share": a share sheet that takes the data (the text, and the address as url); nothing may be copied, so clipboard writes are recorded, not made.
 * - "refuse": a share sheet that refuses (NotAllowedError); the clipboard is the real one.
 * - "cancel": a share sheet that ends with an AbortError, as when the player closes it or there is nowhere to share
 *   to; clipboard writes are recorded and then made.
 * - "missing": no navigator.share; the clipboard is the real one.
 * - "missing, slow clipboard": no navigator.share, and a clipboard write that takes 400 ms, recorded, not made.
 * - "missing, no clipboard API": no navigator.share, and a Clipboard API that refuses every write, so the old way
 *   through a hidden text box is used: for each document.execCommand("copy"), whether that text box was inside an
 *   open dialog is recorded.
 */
type ShareStub = "share" | "refuse" | "cancel" | "missing" | "missing, slow clipboard" | "missing, no clipboard API";

async function stubShare(page: Page, behaviour: ShareStub): Promise<void> {
  await page.addInitScript((how) => {
    const w = window as unknown as { shared: unknown[]; copied: string[]; fallbackIn: string[] };
    w.shared = [];
    w.copied = [];
    w.fallbackIn = [];
    const writeText = Clipboard.prototype.writeText;
    if (how.startsWith("missing")) {
      delete (Navigator.prototype as { share?: unknown }).share;
    } else {
      Object.defineProperty(Navigator.prototype, "share", {
        configurable: true,
        value: async (data: unknown) => {
          w.shared.push(data);
          if (how === "refuse") throw new DOMException("refused for the test", "NotAllowedError");
          if (how === "cancel") throw new DOMException("closed for the test", "AbortError");
        },
      });
    }
    const replace = (value: (text: string) => Promise<void>) => Object.defineProperty(Clipboard.prototype, "writeText", { configurable: true, value });
    // with a share sheet, nothing may be copied: record any write instead of making one
    if (how === "share") replace(async (text) => void w.copied.push(text));
    if (how === "cancel") {
      replace(async function (this: Clipboard, text) {
        w.copied.push(text);
        return writeText.call(this, text);
      });
    }
    if (how === "missing, slow clipboard") {
      replace(async (text) => {
        w.copied.push(text);
        await new Promise((done) => setTimeout(done, 400));
      });
    }
    if (how === "missing, no clipboard API") {
      replace(async () => {
        throw new DOMException("refused for the test", "NotAllowedError");
      });
      const execCommand = Document.prototype.execCommand;
      Document.prototype.execCommand = function (this: Document, command: string, ...rest: unknown[]) {
        if (command === "copy") {
          const box = [...this.querySelectorAll("textarea")].find((t) => t.value !== "");
          w.fallbackIn.push(box === undefined ? "none" : box.closest("dialog[open]") ? "dialog" : "outside");
        }
        return (execCommand as (...a: unknown[]) => boolean).call(this, command, ...rest);
      };
    }
  }, behaviour);
}

/** What the stubs recorded: the data given to navigator.share, the text written to the clipboard, and where. */
const recorded = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { shared: unknown[]; copied: string[]; fallbackIn: string[] };
  return { shared: w.shared, copied: w.copied, fallbackIn: w.fallbackIn };
});

/** Collects what the Content Security Policy refuses, and any error the page logs (as e2e/headers.spec.ts does). */
async function watchForTrouble(page: Page): Promise<() => string[]> {
  const trouble: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") trouble.push(`console: ${m.text()}`); });
  page.on("pageerror", (e) => trouble.push(`page error: ${e.message}`));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      console.error(`CSP violation: ${e.violatedDirective} blocked ${e.blockedURI || "(inline)"} at ${e.sourceFile}:${e.lineNumber}`);
    });
  });
  return () => trouble.slice();
}

const noScroll = (page: Page) => page.evaluate(() => ({
  fits: document.scrollingElement!.scrollHeight <= window.innerHeight,
  scrollY: window.scrollY,
}));

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The player's own date as the page counts it (localDate in src/lib/api.ts), in the browser. */
const pageDate = (page: Page) => page.evaluate(() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
});

/** "3 December: 86, off by 6 years": how the calendar labels a played day. */
function dayLabel(date: string, r: RoundResult): string {
  const off = r.distance === 0 ? "exact" : r.distance === 1 ? "off by 1 year" : `off by ${r.distance} years`;
  return `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}: ${r.score}, ${off}`;
}

/** The smallest iPhone's screen, 320 by 568: the one-map reveal must still fit, Share in view. */
const narrow = { ...pixel7, viewport: { width: 320, height: 568 } };

for (const [name, device] of [["a phone", pixel7], ["a 320 px phone", narrow], ["a desktop", desktop]] as const) {
  test.describe(`after a daily guess on ${name}`, () => {
    test.use(device);

    test("the countdown, the streak, the spread (only once the guess is stored) and Share show, with nothing overlapping and no scrolling", async ({ page }) => {
      const spreadAsked: string[] = [];
      page.on("request", (r) => { if (isSpread(r.url())) spreadAsked.push(r.url()); });
      // On the 320 px phone the reveal is checked at its tallest, whatever today's map: three clues of 50 letters
      const longest = name === "a 320 px phone";
      if (longest) {
        await page.route("**/api/guess", async (route) => {
          const response = await route.fetch();
          const body = await response.json();
          await route.fulfill({ response, json: { ...body, clues: ["Abcdefghij klmnopqrs tuvwxyz abcdefghij (1900 to 1990)".slice(0, 50), "Bbcdefghij klmnopqrs tuvwxyz abcdefghij (until 1990)".slice(0, 50), "Cbcdefghij klmnopqrs tuvwxyz abcdefghij (from 1990)".slice(0, 50)] } });
        });
      }
      const view = await openRound(page, "/era/modern");
      const reveal = page.getByRole("region", { name: "Your result" });
      // before the guess: no spread asked for, and none of it on the page
      expect(spreadAsked).toEqual([]);
      await expect(page.getByText(SPREAD)).toHaveCount(0);

      const spread = page.waitForResponse((r) => isSpread(r.url()));
      const result = await guess(page, "1990");
      expect((await spread).status()).toBe(200);
      expect(spreadAsked).toEqual([expect.stringContaining(`/api/puzzle/${view.puzzleId}/spread`)]);

      await expect(reveal.getByText(COUNTDOWN)).toBeVisible();
      await expect(reveal.getByText("Come back tomorrow to keep your 1-day streak", { exact: true })).toBeVisible();
      await expect(reveal.getByText(SPREAD)).toBeVisible();
      await expect(reveal.getByRole("button", { name: "Share" })).toBeVisible();
      // a first day is no milestone
      await expect(reveal.getByText(/^New streak/)).toHaveCount(0);
      if (await reveal.getByText(/^You scored higher/).count()) {
        const show = reveal.getByRole("button", { name: "Show how everyone did", exact: true });
        await expect(show).toHaveAttribute("aria-expanded", "false");
        await show.click();
        await expect(reveal.getByText(/^Today's average: \d{1,3}$/)).toBeVisible();
        const bars = reveal.getByRole("list", { name: /^Today's scores/ }).getByRole("listitem");
        await expect(bars).toHaveCount(11);
        await expect(bars.nth(Math.round(result.score / 10))).toContainText("yours");
        await reveal.getByRole("button", { name: "Hide how everyone did", exact: true }).click();
      }
      expect(await reveal.innerText()).not.toContain("!");

      // the page never scrolls
      expect(await noScroll(page)).toEqual({ fits: true, scrollY: 0 });
      // Share is wholly on screen and nothing covers it, and the spread's line keeps to two lines at most
      const shareButton = reveal.getByRole("button", { name: "Share", exact: true });
      const share = (await shareButton.boundingBox())!;
      const { width, height } = page.viewportSize()!;
      expect(share.x >= 0 && share.y >= 0 && share.x + share.width <= width && share.y + share.height <= height).toBe(true);
      expect(await shareButton.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      })).toBe(true);
      const lines = await reveal.getByText(SPREAD).evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
      expect(lines).toBeLessThanOrEqual(2);
      // On a 375 px phone and up the panel holds all of it within its cap. On a 320 px one, with three long clues
      // (longest), it is taller than the room above the zoom buttons: its text scrolls under Share, which stays at its foot.
      if (!longest) expect(await reveal.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
      else expect(await reveal.evaluate((el) => getComputedStyle(el).overflowY)).toBe("auto");
      // and nothing overlaps it: the header's buttons and the globe's zoom buttons stay clear of the panel
      const panel = (await reveal.boundingBox())!;
      for (const control of ["Stats", "How to play", "Zoom in", "Zoom out"]) {
        const box = (await page.getByRole("button", { name: control, exact: true }).boundingBox())!;
        expect(overlaps(box, panel), control).toBe(false);
      }
      // every line of the reveal is inside the panel's box, so none is cut off (on a 320 px phone, once scrolled to)
      for (const line of await reveal.locator("p, button").all()) {
        if (!(await line.isVisible())) continue;
        if (longest) await line.scrollIntoViewIfNeeded();
        const box = (await line.boundingBox())!;
        expect(box.y).toBeGreaterThanOrEqual(panel.y - 1);
        expect(box.y + box.height).toBeLessThanOrEqual(panel.y + panel.height + 1);
      }
    });

    test("Share uses the device's share sheet when there is one: the address as its url, the rest as text, and nothing copied", async ({ page, baseURL }) => {
      await stubShare(page, "share");
      const view = await openRound(page, "/era/modern");
      const result = await guess(page, "1990");
      await page.getByRole("region", { name: "Your result" }).getByRole("button", { name: "Share" }).click();
      await expect.poll(async () => (await recorded(page)).shared).toHaveLength(1);
      const address = `${new URL(baseURL!).origin}/era/modern`;
      const { shared, copied } = await recorded(page);
      expect(shared).toEqual([forShareSheet(shareText({ number: view.number, distance: result.distance, score: result.score }, address))]);
      // the address goes to the sheet as its url, once: not also inside the text
      const [data] = shared as { text: string; url: string }[];
      expect(data.url).toBe(address);
      expect(data.text).not.toContain(address);
      expect(data.text.split("\n")).toHaveLength(3);
      expect(copied).toEqual([]);
      // it keeps its label: the sheet showed what happened
      await expect(page.getByRole("button", { name: "Share", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Copied" })).toHaveCount(0);
    });
  });
}

test.describe("Share on an iPhone", () => {
  // the iPhone's own user agent on Chromium: the page reads it as an iPhone, whose share sheet's Copy keeps only the text
  test.use((({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch }) => ({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch }))(devices["iPhone 15"]));

  test("the share sheet gets the whole text alone, the address on its last line, and no url", async ({ page, baseURL }) => {
    await stubShare(page, "share");
    const view = await openRound(page, "/era/modern");
    const result = await guess(page, "1990");
    await page.getByRole("region", { name: "Your result" }).getByRole("button", { name: "Share" }).click();
    await expect.poll(async () => (await recorded(page)).shared).toHaveLength(1);
    const address = `${new URL(baseURL!).origin}/era/modern`;
    expect((await recorded(page)).shared).toEqual([{ text: shareText({ number: view.number, distance: result.distance, score: result.score }, address) }]);
  });
});

test.describe("Share without a share sheet", () => {
  test.use({ ...pixel7, permissions: ["clipboard-read", "clipboard-write"] });

  test("with navigator.share missing, Share copies the text and says Copied", async ({ page, baseURL }) => {
    await stubShare(page, "missing");
    const view = await openRound(page, "/era/modern");
    expect(await page.evaluate(() => "share" in navigator)).toBe(false);
    const result = await guess(page, "1990");
    await page.getByRole("button", { name: "Share" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    const address = `${new URL(baseURL!).origin}/era/modern`;
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(shareText({ number: view.number, distance: result.distance, score: result.score }, address));
  });

  test("when the share sheet refuses (anything but the player closing it), Share copies instead", async ({ page, baseURL }) => {
    await stubShare(page, "refuse");
    await openRound(page, "/era/modern/random");
    await guess(page, "1990");
    await page.getByRole("button", { name: "Share" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    // the modern era's own random page (docs/all-eras-daily.md, section 5)
    const address = `${new URL(baseURL!).origin}/era/modern/random`;
    expect((await recorded(page)).shared).toMatchObject([{ url: address }]);
    // the copy is the whole text, the address on its last line
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(/^Globeyear Modern, random year\n/);
    expect(copied.split("\n").at(-1)).toBe(address);
  });
});

test.describe("Share, pressed again or closed", () => {
  test.use({ ...pixel7, permissions: ["clipboard-read", "clipboard-write"] });

  test("a second press while the first copy is still going does nothing: one write, and Copied", async ({ page }) => {
    await stubShare(page, "missing, slow clipboard");
    await openRound(page, "/era/modern/random");
    await guess(page, "1990");
    const share = page.getByRole("region", { name: "Your result" }).getByRole("button", { name: "Share", exact: true });
    await share.click();
    await share.click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    expect((await recorded(page)).copied).toHaveLength(1);
  });

  test("when the share sheet ends with an AbortError, nothing is copied by itself, and a Copy button copies the text", async ({ page, baseURL }) => {
    await stubShare(page, "cancel");
    const view = await openRound(page, "/era/modern");
    const result = await guess(page, "1990");
    const reveal = page.getByRole("region", { name: "Your result" });
    await reveal.getByRole("button", { name: "Share", exact: true }).click();
    const copy = reveal.getByRole("button", { name: "Copy", exact: true });
    await expect(copy).toBeVisible();
    expect(await recorded(page)).toMatchObject({ shared: [expect.anything()], copied: [] });
    await expect(reveal.getByRole("button", { name: "Share", exact: true })).toBeVisible();
    await copy.click();
    await expect(reveal.getByRole("button", { name: "Copied" })).toBeVisible();
    const text = shareText({ number: view.number, distance: result.distance, score: result.score }, `${new URL(baseURL!).origin}/era/modern`);
    expect((await recorded(page)).copied).toEqual([text]);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  });

  test("in the Stats sheet, the old way of copying works inside the open dialog", async ({ page, baseURL }) => {
    await stubShare(page, "missing, no clipboard API");
    await openRound(page, "/era/modern");
    const result = await guess(page, "1990");
    await page.getByRole("button", { name: "Stats" }).click();
    const sheet = page.getByRole("dialog", { name: "Your stats" });
    await expect(sheet.locator("dl > div").filter({ has: page.getByText("Played", { exact: true }) }).locator("dd")).toHaveText("1");
    await sheet.getByRole("button", { name: "Share stats" }).click();
    await expect(sheet.getByRole("button", { name: "Copied" })).toBeVisible();
    expect((await recorded(page)).fallbackIn).toEqual(["dialog"]);
    const text = statsShareText({ current: 1, best: 1, played: 1, average: result.score }, `${new URL(baseURL!).origin}/era/modern`);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
    // the hidden text box is gone, and the focus is back in the sheet
    await expect(page.locator("textarea")).toHaveCount(0);
    expect(await sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  });
});

test.describe("today's spread, open", () => {
  test.use(pixel7);

  test("its button says what it does: Show how everyone did, then Hide how everyone did", async ({ page }) => {
    const view = await openRound(page, "/era/modern");
    const today = await pageDate(page);
    // four other players of today's daily, counted, so the spread is open whatever else the database holds
    const sql = postgres(database.url, { max: 1, onnotice: () => {} });
    try {
      for (const score of [20, 40, 60, 80]) {
        const [p] = await sql`insert into player default values returning id`;
        await sql`insert into result (player_id, puzzle_id, guess_year, distance, score, local_date, took_ms, spread_key)
          values (${p.id}, ${view.puzzleId}, 1990, 10, ${score}, ${today}, 1000, ${randomBytes(32).toString("base64url")})`;
      }
    } finally {
      await sql.end();
    }
    await guess(page, "1990");
    const reveal = page.getByRole("region", { name: "Your result" });
    await expect(reveal.getByText(/^You scored higher than \d{1,3}% of today's players$/)).toBeVisible();
    const show = reveal.getByRole("button", { name: "Show how everyone did", exact: true });
    await expect(show).toHaveAttribute("aria-expanded", "false");
    await expect(reveal.getByText(/^Today's average/)).toBeHidden();
    await show.click();
    const hide = reveal.getByRole("button", { name: "Hide how everyone did", exact: true });
    await expect(hide).toHaveAttribute("aria-expanded", "true");
    await expect(reveal.getByText(/^Today's average: \d{1,3}$/)).toBeVisible();
    await hide.click();
    await expect(show).toHaveAttribute("aria-expanded", "false");
    await expect(reveal.getByText(/^Today's average/)).toBeHidden();
  });
});

test.describe("the countdown across midnight", () => {
  test.use(pixel7);

  test("a daily opened just before midnight and guessed just after it says the next puzzle is ready", async ({ page }) => {
    // the browser's clock, fixed (its timers still run): 23:59:30 on today's date as the daily is picked, then 00:00:30
    // on the next day as the guess is made and the reveal opens
    const now = new Date();
    await page.clock.setFixedTime(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 30));
    await openRound(page, "/era/modern");
    await page.clock.setFixedTime(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 30));
    await guess(page, "1990");
    const reveal = page.getByRole("region", { name: "Your result" });
    await expect(reveal.getByText("The next puzzle is ready. Reload to play it.", { exact: true })).toBeVisible();
    await expect(reveal.getByText(COUNTDOWN)).toHaveCount(0);
  });
});

for (const [name, device] of [["a phone", pixel7], ["a desktop", desktop]] as const) {
  test.describe(`the Stats sheet on ${name}`, () => {
    test.use(device);

    test("shows the best score, today's score in the calendar, the badges, the streak rule and Share stats, with no policy violation", async ({ page, baseURL }) => {
      const troubles = await watchForTrouble(page);
      await stubShare(page, "share");
      await openRound(page, "/era/modern");
      const result = await guess(page, "1990");
      const today = await pageDate(page);

      await page.getByRole("button", { name: "Stats" }).click();
      const sheet = page.getByRole("dialog", { name: "Your stats" });
      await expect(sheet).toBeVisible();
      const stat = (label: string) => sheet.locator("dl > div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd");
      await expect(stat("Best score")).toHaveText(String(result.score));
      // the sheet opens at its top, with the numbers in view, though Close at its foot has the focus
      await expect(stat("Best score")).toBeInViewport();
      await expect(sheet.getByRole("button", { name: "Close" })).toBeFocused();
      await expect(stat("Played")).toHaveText("1");
      await expect(sheet.getByText(RULE, { exact: true })).toBeVisible();

      // the calendar opens on this month, with today's score in today's cell
      const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
      await expect(sheet.getByText(`${MONTHS[month - 1]} ${year}`, { exact: true })).toBeVisible();
      const cell = sheet.getByRole("cell", { name: dayLabel(today, result), exact: true });
      await expect(cell).toBeVisible();
      await expect(cell).toContainText(String(result.score));
      // one month only: both arrows are at their end
      await expect(sheet.getByRole("button", { name: "Previous month" })).toBeDisabled();
      await expect(sheet.getByRole("button", { name: "Next month" })).toBeDisabled();

      // a 1-day best streak: no badge yet, the 5-day one next with 4 days to go, the rest not yet
      const badges = sheet.getByRole("list", { name: "Streak badges" }).getByRole("listitem");
      await expect(badges).toHaveCount(4);
      await expect(badges.nth(0)).toContainText("4 days to go");
      for (let i = 0; i < 4; i++) await expect(badges.nth(i)).not.toHaveAttribute("data-earned");

      await sheet.getByRole("button", { name: "Share stats" }).click();
      await expect.poll(async () => (await recorded(page)).shared).toHaveLength(1);
      expect((await recorded(page)).shared).toEqual([
        forShareSheet(statsShareText({ current: 1, best: 1, played: 1, average: result.score }, `${new URL(baseURL!).origin}/era/modern`)),
      ]);
      expect((await recorded(page)).shared).toMatchObject([{ url: `${new URL(baseURL!).origin}/era/modern` }]);
      expect(await sheet.innerText()).not.toContain("!");
      expect(troubles()).toEqual([]);
    });
  });
}

test.describe("the calendar's months", () => {
  test.use(pixel7);

  test("a keyboard moves back to the first month played and forward again; each played day is labelled", async ({ page, context }) => {
    const view = await openRound(page, "/era/modern");
    const result = await guess(page, "1990");
    const today = await pageDate(page);
    // the player is the cookie's: its id is the part before the dot
    const cookie = (await context.cookies()).find((c) => c.name === "__Host-gy_anon")!;
    const playerId = cookie.value.split(".")[0];

    // a result on the day before today's daily, stored as played on the 3rd of the month before
    const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
    const before = month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
    const earlier = `${before.year}-${String(before.month).padStart(2, "0")}-03`;
    const sql = postgres(database.url, { max: 1, onnotice: () => {} });
    try {
      const n = view.number! - 1;
      await sql`insert into puzzle (kind, map_id, year, view_lon, view_lat, daily_number)
        select 'daily', map_id, year, view_lon, view_lat, number from daily where number = ${n}
        on conflict (daily_number) where kind = 'daily' do nothing`;
      const [day] = await sql`select id from puzzle where kind = 'daily' and daily_number = ${n}`;
      await sql`insert into result (player_id, puzzle_id, guess_year, distance, score, local_date, took_ms)
        values (${playerId}, ${day.id}, 1990, 6, 86, ${earlier}, 1000)`;
    } finally {
      await sql.end();
    }

    await page.getByRole("button", { name: "Stats" }).click();
    const sheet = page.getByRole("dialog", { name: "Your stats" });
    const previous = sheet.getByRole("button", { name: "Previous month" });
    const next = sheet.getByRole("button", { name: "Next month" });
    // the sheet asks for fresh stats as it opens: the two days in a row make a 2-day streak once they are in
    await expect(sheet.locator("dl > div").filter({ has: page.getByText("Current streak", { exact: true }) }).locator("dd")).toHaveText("2");
    await expect(sheet.getByRole("cell", { name: dayLabel(today, result), exact: true })).toBeVisible();
    await expect(next).toBeDisabled();
    await expect(previous).toBeEnabled();

    await previous.focus();
    await page.keyboard.press("Enter");
    await expect(sheet.getByText(`${MONTHS[before.month - 1]} ${before.year}`, { exact: true })).toBeVisible();
    await expect(sheet.getByRole("cell", { name: `3 ${MONTHS[before.month - 1]}: 86, off by 6 years`, exact: true })).toBeVisible();
    // the first month played: no further back
    await expect(previous).toBeDisabled();
    await next.focus();
    await page.keyboard.press("Enter");
    await expect(sheet.getByText(`${MONTHS[month - 1]} ${year}`, { exact: true })).toBeVisible();
    await expect(next).toBeDisabled();
    await expect(sheet.getByRole("cell", { name: dayLabel(today, result), exact: true })).toBeVisible();
  });
});
