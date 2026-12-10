// The round in a real browser: the daily on / and random rounds on /random, played through the real API with the real
// maps (playwright.config.ts starts the production build on the database in DATABASE_URL). Each test is a new browser
// context, so a new player with no cookie: today's daily is unplayed for it whatever the database already holds.
//
// Phone tests use a Pixel 7 (412 by 839 CSS pixels, touch); the layout tests also use a 1920 by 1080 desktop window.
// Touch goes through Chrome's own input pipeline (the DevTools protocol), as a finger's would, so the browser's
// scrolling and page zoom get their chance to act on it.
import { devices } from "@playwright/test";
import type { Page, Request, Response } from "@playwright/test";
import { expect, test } from "./fixtures";
import { prepare } from "../src/components/globe/draw";
import type { PlayFile } from "../src/components/globe/draw";
import type { Names } from "../src/components/globe/labels";
import { pick } from "../src/components/globe/pick";
import type { View } from "../src/components/globe/view";
import { shareText } from "../src/game/share";

const pixel7 = (({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch }) => ({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch }))(devices["Pixel 7"]);
const desktop = { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, userAgent: devices["Desktop Chrome"].userAgent };

const MAP_ID = /m[0-9a-f]{12}/;
const WHOLE = "Enter a whole year, like 1975";
/** Guess pressed with no year picked (PICK_A_YEAR in Round.tsx). */
const PICK_A_YEAR = "Pick a year first: slide or type one.";
const CANT_REACH = "Can't reach Globeyear. Check your connection and try again.";

type PuzzleView = { puzzleId: string; kind: "daily" | "random"; number: number | null; range: { min: number; max: number }; view: { lon: number; lat: number }; result: RoundResult | null };
type RoundResult = { guess: number; distance: number; score: number; span: { startYear: number; endYear: number }; clues: string[] };

const isPuzzle = (r: Response) => /\/api\/(daily|random)(\?|$)/.test(r.url());
const isGuess = (r: Response) => r.url().endsWith("/api/guess");
const isGuessRequest = (r: Request) => r.url().endsWith("/api/guess");

/** The years from `min` to `max` written as numbers of their own in `text`. */
function yearsIn(text: string, min: number, max: number): number[] {
  return [...text.matchAll(/(?<![0-9])([0-9]{4})(?![0-9])/g)].map((m) => Number(m[1])).filter((y) => y >= min && y <= max);
}

/** The span as the reveal writes it: "1990" or "1990 to 1991". */
const spanText = ({ startYear, endYear }: RoundResult["span"]) => (startYear === endYear ? `${startYear}` : `${startYear} to ${endYear}`);

/** Waits until the globe's canvas has a picture: most of its pixels differ from the page's paper colour. */
async function globeDrawn(page: Page) {
  await expect.poll(() => page.evaluate(() => {
    const c = document.querySelector("canvas");
    if (!c || !c.width) return 0;
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4 * 13) if (d[i + 3] === 255) n++;
    return n / (d.length / (4 * 13));
  }), { timeout: 15_000 }).toBeGreaterThan(0.5);
}

/** Opens a round on its first visit: How to play shows, is closed, and the round is ready for a guess. */
async function openRound(page: Page, path: "/era/modern" | "/era/modern/random"): Promise<{ view: PuzzleView; html: string }> {
  const puzzle = page.waitForResponse(isPuzzle);
  const response = await page.goto(path);
  expect(response?.status()).toBe(200);
  const html = await response!.text();
  const dialog = page.getByRole("dialog", { name: "How to play" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  const view: PuzzleView = await (await puzzle).json();
  await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
  await globeDrawn(page);
  return { view, html };
}

/** Types a year, presses Guess, and returns the stored result the API answered with. */
async function guess(page: Page, year: string): Promise<RoundResult> {
  await page.getByRole("textbox", { name: "Year" }).fill(year);
  const answer = page.waitForResponse(isGuess);
  await page.getByRole("button", { name: "Guess" }).click();
  const response = await answer;
  expect(response.status()).toBe(200);
  return response.json();
}

/** The share of the globe's disc that `region` covers, by sampling a grid over the canvas. */
async function discCovered(page: Page, region: { x: number; y: number; width: number; height: number }): Promise<number> {
  const c = await page.locator("canvas").boundingBox();
  if (!c) throw new Error("no canvas");
  const r = c.width * 0.475, cx = c.x + c.width / 2, cy = c.y + c.height / 2;
  let disc = 0, covered = 0;
  for (let i = 0; i < 200; i++) {
    for (let j = 0; j < 200; j++) {
      const x = c.x + ((i + 0.5) / 200) * c.width, y = c.y + ((j + 0.5) / 200) * c.height;
      if (Math.hypot(x - cx, y - cy) > r) continue;
      disc++;
      if (x >= region.x && x <= region.x + region.width && y >= region.y && y <= region.y + region.height) covered++;
    }
  }
  return covered / disc;
}

/** The canvas's pixels as a short fingerprint (a sum over a grid), to tell two pictures apart. */
const picture = (page: Page) => page.evaluate(() => {
  const c = document.querySelector("canvas")!, d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4 * 7) sum = (sum * 31 + d[i] + 3 * d[i + 1] + 7 * d[i + 2]) % 1_000_000_007;
  return sum;
});

const noScroll = (page: Page) => page.evaluate(() => ({
  fits: document.scrollingElement!.scrollHeight <= window.innerHeight,
  scrollY: window.scrollY,
  scale: window.visualViewport?.scale ?? 1,
}));

/** A point of the canvas, in CSS pixels from its top left, over one of the map's shapes, and what a tap there shows. */
type LandSpot = { x: number; y: number; shows: string };

/**
 * Points of the globe that are land, worked out with the globe's own code (prepare and pick, src/components/globe)
 * from the round's map, names and starting view, at zoom 1 on a canvas `size` CSS pixels wide: the globe as the round
 * opens. A grid over the whole disc, keeping only points whose shape is also under the points 3 px away on each side,
 * so a tap a pixel off still lands on it. Shapes with a ruler come first, so "ruled by" is checked whenever one is in
 * view, then named shapes, then unclaimed land.
 */
function landSpots(play: PlayFile, names: Names, start: { lon: number; lat: number }, size: number): LandSpot[] {
  const map = prepare(play), view: View = { lon: start.lon, lat: start.lat, zoom: 1, size };
  const found: Array<LandSpot & { rank: number }> = [];
  for (let x = 6; x < size; x += 12) {
    for (let y = 6; y < size; y += 12) {
      const i = pick(map, view, x, y);
      if (i === null || ![[-3, 0], [3, 0], [0, -3], [0, 3]].every(([dx, dy]) => pick(map, view, x + dx, y + dy) === i)) continue;
      const { name, ruler, occupied } = names[i];
      found.push({ x, y, shows: `${name ?? "Unclaimed land"}${ruler ? ` ${occupied ? "occupied by" : "ruled by"} ${ruler}` : ""}`, rank: ruler ? 0 : name ? 1 : 2 });
    }
  }
  return found.sort((a, b) => a.rank - b.rank).map(({ x, y, shows }) => ({ x, y, shows }));
}

/**
 * Taps the first of the spots that nothing on the page covers, and checks that the name shown is that spot's shape's
 * (with its ruler, when it has one). Returns the text shown.
 */
async function tapLand(page: Page, spots: LandSpot[]): Promise<string> {
  const canvas = (await page.locator("canvas").boundingBox())!;
  const free = await page.evaluate(({ spots, left, top }) => {
    const globe = document.querySelector("canvas");
    return spots.findIndex(({ x, y }) => document.elementFromPoint(left + x, top + y) === globe);
  }, { spots, left: canvas.x, top: canvas.y });
  expect(free, `land the page leaves uncovered, among ${spots.length} spots of land`).toBeGreaterThanOrEqual(0);
  const spot = spots[free];
  await page.mouse.click(canvas.x + spot.x, canvas.y + spot.y);
  await expect(page.getByTestId("tapped")).toHaveText(spot.shows);
  return spot.shows;
}

test.describe("a round on a phone", () => {
  test.use(pixel7);

  test("plays the daily: a guess shows the score and the span, and a reload opens on the same reveal", async ({ page }) => {
    const { view } = await openRound(page, "/era/modern");
    expect(view).toMatchObject({ kind: "daily", result: null });
    const result = await guess(page, "1990");
    expect(result.guess).toBe(1990);
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);

    const reveal = page.getByRole("region", { name: "Your result" });
    await expect(reveal).toBeVisible();
    await expect(reveal.getByText(`${result.score} / 100`, { exact: true })).toBeVisible();
    await expect(reveal.getByText(`It was ${spanText(result.span)}.`)).toBeVisible();
    await expect(reveal.getByText(result.distance === 0 ? "Exact" : result.distance === 1 ? "Off by 1 year" : `Off by ${result.distance} years`, { exact: true })).toBeVisible();
    for (const clue of result.clues) await expect(reveal.getByText(clue, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Guess" })).toHaveCount(0);

    // the same player comes back: straight onto the reveal, with no Guess, and How to play stays shut
    const again = page.waitForResponse(isPuzzle);
    await page.reload();
    expect(((await (await again).json()) as PuzzleView).result).toEqual(result);
    await expect(reveal.getByText(`${result.score} / 100`, { exact: true })).toBeVisible();
    await expect(reveal.getByText(`It was ${spanText(result.span)}.`)).toBeVisible();
    await expect(page.getByRole("button", { name: "Guess" })).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "How to play" })).toBeHidden();
  });

  test.describe("across the player's midnight", () => {
    test.use({ timezoneId: "UTC" });

    test("a daily opened before midnight and guessed after it is stored under the date it is the daily of", async ({ page }) => {
      // The server takes a player's date a day either side of its own UTC date, so the browser's clock is put a minute
      // before the end of today (UTC), and then just past it: both dates are ones the server takes.
      const today = new Date().toISOString().slice(0, 10);
      await page.clock.setFixedTime(new Date(`${today}T23:59:00Z`));
      const dailyAsked = page.waitForRequest((r) => r.url().includes("/api/daily?"));
      const { view } = await openRound(page, "/era/modern");
      expect(new URL((await dailyAsked).url()).searchParams.get("date")).toBe(today);
      await page.clock.setFixedTime(new Date(Date.parse(`${today}T00:00:30Z`) + 86_400_000));
      const sent = page.waitForRequest(isGuessRequest);
      const result = await guess(page, "1990");
      // The guess names the daily's own date, not the new day's, so the server takes it for this daily.
      expect(((await sent).postDataJSON() as { localDate: string; puzzleId: string })).toMatchObject({ localDate: today, puzzleId: view.puzzleId });
      await expect(page.getByRole("region", { name: "Your result" }).getByText(`${result.score} / 100`, { exact: true })).toBeVisible();
    });
  });

  test("a year that is not a whole number in range is explained and nothing is sent", async ({ page }) => {
    const sent: string[] = [];
    page.on("request", (r) => { if (r.url().includes("/api/guess")) sent.push(r.url()); });
    const { view } = await openRound(page, "/era/modern/random");
    expect(view).toMatchObject({ kind: "random", number: null, result: null });
    const box = page.getByRole("textbox", { name: "Year" });
    await expect(box).toHaveAttribute("inputmode", "numeric");

    await box.fill("19.5");
    await page.getByRole("button", { name: "Guess" }).click();
    await expect(page.getByText(WHOLE, { exact: true })).toBeVisible();
    // the other refusals, by Enter as well as by the button; an empty box is no year picked
    for (const [text, message] of [["1e3", WHOLE], ["", PICK_A_YEAR], [`${view.range.min - 1}`, `Pick a year from ${view.range.min} to ${view.range.max}`]]) {
      await box.fill(text);
      await box.press("Enter");
      await expect(page.locator("#year-message")).toHaveText(message);
    }
    await page.waitForTimeout(500);
    expect(sent).toEqual([]);
    await expect(page.getByRole("region", { name: "Your result" })).toHaveCount(0);
  });

  // Peter's phone test, 9 December 2026: the slider and the box started on the middle of the era, and Guess pressed
  // without looking averaged 61 out of 100, once 100. A round now starts with no year, and Guess sends nothing until
  // the player picks one, by the slider, the box or the keys.
  test("a round starts with no year: Guess says why it is unavailable and sends nothing until a year is picked", async ({ page }) => {
    const sent: string[] = [];
    page.on("request", (r) => { if (isGuessRequest(r)) sent.push(r.url()); });
    const { view } = await openRound(page, "/era/modern");
    const slider = page.getByRole("slider", { name: "Year" });
    const box = page.getByRole("textbox", { name: "Year" });
    const guessButton = page.getByRole("button", { name: "Guess" });
    const message = page.locator("#year-message");

    // nothing picked: an empty box showing "Year", a slider that says so, and Guess unavailable, saying why
    await expect(box).toHaveValue("");
    await expect(box).toHaveAttribute("placeholder", "Year");
    await expect(slider).toHaveAttribute("aria-valuetext", "No year picked");
    await expect(guessButton).toBeDisabled();
    await expect(guessButton).toHaveAccessibleDescription(PICK_A_YEAR);
    // it stays in the tab order, and a press says the same over the bar; so does Enter in the empty box
    await guessButton.focus();
    await expect(guessButton).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(message).toHaveText(PICK_A_YEAR);
    await box.press("Enter");
    await expect(message).toHaveText(PICK_A_YEAR);

    // the keys pick one: a step of the slider from where it rests, the middle of the era
    const middle = Math.round((view.range.min + view.range.max) / 2);
    await slider.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(box).toHaveValue(String(middle - 1));
    await expect(slider).not.toHaveAttribute("aria-valuetext", "No year picked");
    await expect(guessButton).toBeEnabled();
    await expect(guessButton).not.toHaveAttribute("aria-describedby");
    await expect(message).toHaveCount(0);

    // emptying the box takes the year away again; typing one picks it
    await box.fill("");
    await expect(guessButton).toBeDisabled();
    await expect(slider).toHaveAttribute("aria-valuetext", "No year picked");
    await box.fill("1960");
    await expect(guessButton).toBeEnabled();
    await expect(slider).toHaveValue("1960");


    await page.waitForTimeout(300);
    expect(sent).toEqual([]);
    await expect(page.getByRole("region", { name: "Your result" })).toHaveCount(0);
  });

  test("a random round starts with no year too, and a tap on the slider's thumb where it rests picks one", async ({ page }) => {
    await openRound(page, "/era/modern/random");
    const slider = page.getByRole("slider", { name: "Year" });
    const box = page.getByRole("textbox", { name: "Year" });
    await expect(slider).toHaveAttribute("aria-valuetext", "No year picked");
    await expect(page.getByRole("button", { name: "Guess" })).toBeDisabled();
    // and the next one after Skip map
    const skipped = page.waitForResponse(isPuzzle);
    await page.getByRole("button", { name: "Skip map", exact: true }).click();
    const { range }: PuzzleView = await (await skipped).json();
    await expect(box).toHaveValue("");
    await expect(page.getByRole("button", { name: "Guess" })).toBeDisabled();
    // The thumb rests in the middle of the slider. A tap on it that leaves the slider's value as it was reports no
    // change, so the slider takes the tap itself (YearPicker.tsx): it picks the year there, give or take the pixel.
    const track = (await slider.boundingBox())!;
    await page.touchscreen.tap(track.x + track.width / 2, track.y + track.height / 2);
    await expect(box).toHaveValue(/^[0-9]{4}$/);
    expect(Math.abs(Number(await box.inputValue()) - Math.round((range.min + range.max) / 2))).toBeLessThanOrEqual(1);
    await expect(page.getByRole("button", { name: "Guess" })).toBeEnabled();
  });

  test("before the guess, no map id is in the page or any address, and no year of the span is in the page's text", async ({ page }) => {
    const urls: string[] = [];
    page.on("request", (r) => urls.push(r.url()));
    const { view, html } = await openRound(page, "/era/modern");
    // the server's HTML is the same for everyone: it holds no puzzle at all, not even its random id
    expect(html).not.toMatch(MAP_ID);
    expect(html).not.toContain(view.puzzleId);
    const before = { dom: await page.content(), text: await page.evaluate(() => document.body.innerText), urls: [...urls] };
    expect(before.urls.some((u) => u.includes(`/api/puzzle/${view.puzzleId}/map`))).toBe(true);

    const result = await guess(page, "1990");
    const { startYear, endYear } = result.span;
    await expect(page.getByRole("region", { name: "Your result" })).toBeVisible();
    expect(before.dom).not.toMatch(MAP_ID);
    for (const url of urls) expect(url).not.toMatch(MAP_ID);
    // the era's first and last years are on the page for every puzzle, so they say nothing when the answer's span reaches one
    expect(yearsIn(before.text, startYear, endYear).filter((y) => y !== view.range.min && y !== view.range.max)).toEqual([]);
    // likewise a one-year span at the era's first or last year ("1945"), which the era line writes ("Modern (1945–2025)")
    if (![String(view.range.min), String(view.range.max)].includes(spanText(result.span))) expect(before.text).not.toContain(spanText(result.span));
    for (const clue of result.clues) expect(before.text).not.toContain(clue);
  });

  test("the bar's controls are at least 44 px, dragging the globe never scrolls the page, and a shorter window redraws the globe", async ({ page }) => {
    await openRound(page, "/era/modern");
    const bar = page.getByRole("form", { name: "Your guess" });
    const controls = [bar.getByRole("slider", { name: "Year" }), bar.getByRole("textbox", { name: "Year" }), bar.getByRole("button", { name: "Guess" })];
    const others = [page.getByRole("button", { name: "How to play" }), page.getByRole("button", { name: "Dark theme" }), page.getByRole("link", { name: "Globeyear" }), page.getByRole("link", { name: "Credits" })];
    for (const control of [...controls, ...others]) {
      const box = await control.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.width).toBeGreaterThanOrEqual(44);
    }
    // the Credits link's tap area stops short of the bar's controls
    const credits = (await page.getByRole("link", { name: "Credits" }).boundingBox())!;
    for (const control of controls) {
      const box = (await control.boundingBox())!;
      expect(credits.y).toBeGreaterThanOrEqual(box.y + box.height - 0.5);
    }
    // the whole bar is on the screen, under the globe
    const barBox = (await bar.boundingBox())!, canvas = (await page.locator("canvas").boundingBox())!;
    expect(barBox.y + barBox.height).toBeLessThanOrEqual(839);
    expect(barBox.y).toBeGreaterThanOrEqual(canvas.y + canvas.height - 1);

    // a finger dragging up the globe: a page that let it through would scroll down
    const cdp = await page.context().newCDPSession(page);
    const cx = canvas.x + canvas.width / 2, cy = canvas.y + canvas.height / 2;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: cx, y: cy + 60 }] });
    for (let i = 1; i <= 12; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: cx + 3 * i, y: cy + 60 - 10 * i }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.send("Input.synthesizePinchGesture", { x: cx, y: cy, scaleFactor: 2, relativeSpeed: 600, gestureSourceType: "touch" });
    expect(await noScroll(page)).toEqual({ fits: true, scrollY: 0, scale: 1 });

    // An on-screen keyboard makes the window shorter (interactive-widget=resizes-content): the bar stays on the screen
    // and the globe is drawn again, smaller.
    await page.setViewportSize({ width: 412, height: 480 });
    await expect.poll(async () => (await page.locator("canvas").boundingBox())!.height).toBeLessThan(canvas.height);
    const shortBar = (await bar.boundingBox())!;
    expect(shortBar.y + shortBar.height).toBeLessThanOrEqual(480);
    await expect(bar.getByRole("button", { name: "Guess" })).toBeInViewport();
    expect(await noScroll(page)).toEqual({ fits: true, scrollY: 0, scale: 1 });
  });

  test.describe("with the clipboard allowed", () => {
    test.use({ permissions: ["clipboard-read", "clipboard-write"] });

    test("Share copies the result with no spoilers, then says Copied", async ({ page, baseURL }) => {
      const { view } = await openRound(page, "/era/modern");
      const result = await guess(page, "1990");
      await page.getByRole("button", { name: "Share" }).click();
      await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      // the modern daily's own page (docs/all-eras-daily.md, section 5)
      const address = `${new URL(baseURL!).origin}/era/modern`;
      expect(copied).toBe(shareText({ number: view.number, distance: result.distance, score: result.score }, address));
      const lines = copied.split("\n");
      expect(lines[0]).toBe(`Globeyear Modern #${view.number}`);
      // the score-band emoji (Task 10b) follows the score from 75 up
      expect(lines[2]).toMatch(new RegExp(`^[🟩⬜]{10} ${result.score}/100( (👑|🏆|🎯))?$`, "u"));
      expect(lines[3]).toBe(address);
      expect(yearsIn(copied, result.span.startYear, result.span.endYear)).toEqual([]);
    });
  });

  test("How to play opens once, is a labelled dialog that keeps focus, and closes by Escape, a tap outside or Close", async ({ page }) => {
    await page.goto("/era/modern");
    const dialog = page.getByRole("dialog", { name: "How to play" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("One guess");
    // focus starts inside and stays inside however far Tab goes, both ways
    const focusInside = () => page.evaluate(() => !!document.activeElement?.closest("dialog"));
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
    await expect(dialog).toBeHidden();
    // the dialog's close event comes a moment after Escape hides it
    await expect.poll(() => page.evaluate(() => localStorage.getItem("gy_seen_howto"))).not.toBeNull();

    // not again after a reload
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    await globeDrawn(page);
    await page.waitForTimeout(300);
    await expect(dialog).toBeHidden();

    // the How to play button opens it again; a tap outside it closes it, and so does Close
    await page.getByRole("button", { name: "How to play" }).click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(8, 8);
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: "How to play" }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
  });

  test("a double tap on Guess sends one guess", async ({ page }) => {
    const sent: string[] = [];
    page.on("request", (r) => { if (r.url().includes("/api/guess")) sent.push(r.method()); });
    await openRound(page, "/era/modern/random");
    await page.getByRole("textbox", { name: "Year" }).fill("1970");
    const answer = page.waitForResponse(isGuess);
    await page.getByRole("button", { name: "Guess" }).dblclick();
    await answer;
    await expect(page.getByRole("region", { name: "Your result" })).toBeVisible();
    await page.waitForTimeout(300);
    expect(sent).toEqual(["POST"]);
  });

  // The round starts wherever the day's schedule or a random pick turned the globe, often over open sea (CI's run once
  // started over the Pacific, with no land under any fixed point), so where to tap is worked out from the round's own
  // map and starting view with the globe's own code, and the name shown must be that shape's.
  test("tapping a country names it, before the guess and after", async ({ page }) => {
    const mapAnswer = page.waitForResponse((r) => /^\/api\/puzzle\/[^/]+\/map$/.test(new URL(r.url()).pathname));
    const namesAnswer = page.waitForResponse((r) => /^\/api\/puzzle\/[^/]+\/names$/.test(new URL(r.url()).pathname));
    const { view } = await openRound(page, "/era/modern");
    const play: PlayFile = await (await mapAnswer).json();
    const { names }: { names: Names } = await (await namesAnswer).json();
    const canvas = (await page.locator("canvas").boundingBox())!;
    const spots = landSpots(play, names, view.view, canvas.width);
    const tapped = page.getByTestId("tapped");

    const first = await tapLand(page, spots);
    test.info().annotations.push({ type: "tapped", description: `"${first}", from the starting view ${view.view.lon}, ${view.view.lat}` });
    // a tap off the globe takes the name away
    await page.mouse.click(canvas.x + 3, canvas.y + 3);
    await expect(tapped).toBeHidden();
    await guess(page, "2000");
    await expect(page.getByRole("region", { name: "Your result" })).toBeVisible();
    // after the guess, on land the reveal leaves uncovered
    await tapLand(page, spots);
  });

  test("a retired puzzle says so and offers a random year", async ({ page }) => {
    await page.route("**/api/daily?**", (route) => route.fulfill({
      status: 410,
      contentType: "application/json",
      body: JSON.stringify({ error: "This puzzle was retired.", code: "puzzle_retired", requestId: "00000000-0000-4000-8000-000000000000" }),
    }));
    await page.goto("/era/modern");
    await expect(page.getByText("This puzzle was retired.", { exact: true })).toBeVisible();
    // How to play waits for a round that loads (Round.tsx), so it is not over the note
    await expect(page.getByRole("dialog", { name: "How to play" })).toBeHidden();
    await page.getByRole("button", { name: "Play a random year" }).click();
    await expect(page).toHaveURL(/\/random$/);
    await page.getByRole("dialog", { name: "How to play" }).getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
  });

  test("a daily whose date the server no longer takes says the daily has ended and loads today's", async ({ page }) => {
    // A tab left open for days: the guess carries the daily's own date, which the server then refuses as bad_date.
    await page.route("**/api/guess", (route) => route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ error: "That date is not today's.", code: "bad_date", requestId: "00000000-0000-4000-8000-000000000000" }),
    }));
    await openRound(page, "/era/modern");
    await page.getByRole("textbox", { name: "Year" }).fill("1990");
    await page.getByRole("button", { name: "Guess" }).click();
    await expect(page.getByText("This daily has ended.", { exact: true })).toBeVisible();
    await expect(page.getByText(CANT_REACH, { exact: true })).toHaveCount(0);
    const again = page.waitForResponse(isPuzzle);
    await page.getByRole("button", { name: "Play today's daily" }).click();
    expect((await again).url()).toContain("/api/daily?date=");
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
  });

  test("any other failure says the site can't be reached", async ({ page }) => {
    await page.route("**/api/daily?**", (route) => route.abort("internetdisconnected"));
    await page.goto("/era/modern");
    await expect(page.getByText(CANT_REACH, { exact: true })).toBeVisible();
    // How to play waits for a round that loads (Round.tsx): not over the note, and once Try again has loaded one
    const help = page.getByRole("dialog", { name: "How to play" });
    await expect(help).toBeHidden();
    // and a failed guess says the same, and leaves the round to try again
    await page.unroute("**/api/daily?**");
    await page.getByRole("button", { name: "Try again" }).click();
    await help.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    await page.route("**/api/guess", (route) => route.fulfill({ status: 500, contentType: "text/html", body: "<h1>Bad gateway</h1>" }));
    await page.getByRole("textbox", { name: "Year" }).fill("1980");
    await page.getByRole("button", { name: "Guess" }).click();
    await expect(page.getByText(CANT_REACH, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Guess" })).toBeEnabled();
  });
});

// Peter, 2 December 2026: on a laptop the globe fills nearly the whole window height, and the reveal sits over it
// without hiding most of it.
test.describe("a round on a desktop, 1920 by 1080", () => {
  test.use(desktop);

  test("the globe fills the window's height, the reveal covers less than half of it, and the page never scrolls", async ({ page }) => {
    await openRound(page, "/era/modern");
    const canvas = (await page.locator("canvas").boundingBox())!;
    expect(canvas.height).toBeGreaterThanOrEqual(0.85 * 1080);
    expect(await noScroll(page)).toEqual({ fits: true, scrollY: 0, scale: 1 });

    await guess(page, "1990");
    const reveal = page.getByRole("region", { name: "Your result" });
    await expect(reveal).toBeVisible();
    // the globe stays where it was
    expect(await page.locator("canvas").boundingBox()).toEqual(canvas);
    const covered = await discCovered(page, (await reveal.boundingBox())!);
    test.info().annotations.push({ type: "reveal covers", description: `${(covered * 100).toFixed(1)}% of the globe at 1920 by 1080` });
    expect(covered).toBeLessThan(0.5);
    expect(await noScroll(page)).toEqual({ fits: true, scrollY: 0, scale: 1 });
  });
});

test.describe("the reveal on a phone", () => {
  test.use(pixel7);

  test("covers less than half the globe, the globe stays put and still turns, and Hide gives the globe back", async ({ page }) => {
    await openRound(page, "/era/modern/random");
    const canvas = (await page.locator("canvas").boundingBox())!;
    const result = await guess(page, "1960");
    const reveal = page.getByRole("region", { name: "Your result" });
    await expect(reveal).toBeVisible();
    expect(await page.locator("canvas").boundingBox()).toEqual(canvas);
    const covered = await discCovered(page, (await reveal.boundingBox())!);
    test.info().annotations.push({ type: "reveal covers", description: `${(covered * 100).toFixed(1)}% of the globe on a Pixel 7` });
    expect(covered).toBeLessThan(0.5);

    // the globe still turns after the guess: a drag across its upper half, clear of the panel
    const before = await picture(page);
    await page.mouse.move(canvas.x + canvas.width * 0.3, canvas.y + canvas.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(canvas.x + canvas.width * 0.7, canvas.y + canvas.height * 0.35, { steps: 10 });
    await page.mouse.up();
    await expect.poll(() => picture(page)).not.toBe(before);

    // the reveal's body, which Hide folds away; each part is shown visible first, so "hidden" below cannot mean "never there"
    const body = [
      reveal.getByText(`It was ${spanText(result.span)}.`),
      ...result.clues.map((clue) => reveal.getByText(clue, { exact: true })),
      reveal.getByRole("button", { name: "Share" }),
      reveal.getByRole("button", { name: "Play a random year" }),
    ];
    for (const part of body) await expect(part).toBeVisible();

    // Hide folds the panel down to its score line. The open panel barely touches the globe on a phone (0 to 1% of the
    // disc), so its cover of the globe cannot show that Hide did anything: the panel itself must take less of the
    // screen, lower down, its body gone and its score kept, and never cover more of the globe than before.
    const open = (await reveal.boundingBox())!;
    await reveal.getByRole("button", { name: "Hide" }).click();
    await expect(reveal.getByRole("button", { name: "Show" })).toBeVisible();
    const folded = (await reveal.boundingBox())!;
    expect(folded.height).toBeLessThan(open.height);
    expect(folded.y).toBeGreaterThan(open.y);
    for (const part of body) await expect(part).toBeHidden();
    await expect(reveal.getByText(`${result.score} / 100`, { exact: true })).toBeVisible();
    expect(await discCovered(page, folded)).toBeLessThanOrEqual(covered);
    await reveal.getByRole("button", { name: "Show" }).click();
    for (const part of body) await expect(part).toBeVisible();
  });
});

// Peter's phone test, 9 December 2026: on a 402 px iPhone 17 Pro "Off by 22 years" broke onto two lines beside the
// score. The score line keeps to one line at 375 and 402 px, Hide or Show at its end; on a 320 px phone how far off may
// take two lines, breaking after "by", never between the number and "years", and nothing runs off the screen. The
// guess's answer is given the distance and score to show (the server still stores the real guess).
test.describe("the reveal's score line on a phone", () => {
  for (const [width, distance, score, lines] of [[375, 22, 59, 1], [402, 22, 59, 1], [402, 145, 14, 1], [320, 22, 59, 2]] as const) {
    test(`at ${width} px, "Off by ${distance} years" beside ${score} / 100 takes ${lines === 1 ? "one line" : "at most two lines"}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.route("**/api/guess", async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), distance, score } });
      });
      await openRound(page, "/era/modern/random");
      await guess(page, "1960");
      const reveal = page.getByRole("region", { name: "Your result" });
      const off = reveal.getByText(`Off by ${distance} years`, { exact: true });
      await expect(off).toBeVisible();
      await expect(reveal.getByText(`${score} / 100`, { exact: true })).toBeVisible();
      for (const fold of ["Hide", "Show"]) {
        const measured = await off.evaluate((el) => {
          const range = document.createRange();
          const text = el.firstChild!;
          const at = text.textContent!.search(/[0-9]/);
          range.setStart(text, at);
          range.setEnd(text, text.textContent!.length);
          return {
            lines: Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)),
            // the number and "years" on one line together
            together: new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size === 1,
            overflows: el.scrollWidth > el.clientWidth,
          };
        });
        expect(measured.lines, fold).toBeLessThanOrEqual(lines);
        expect(measured.together, fold).toBe(true);
        expect(measured.overflows, fold).toBe(false);
        const button = (await reveal.getByRole("button", { name: fold, exact: true }).boundingBox())!;
        expect(button.x + button.width, fold).toBeLessThanOrEqual(width);
        if (fold === "Hide") await reveal.getByRole("button", { name: "Hide", exact: true }).click();
      }
    });
  }
});
