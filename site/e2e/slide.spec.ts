// The reveal's line (src/game/slide.ts, Peter's "Animated slide", 5 December 2026): the era's years from end to end,
// the answer span a band, and a dot that slides from the guess to the span while the label counts the years off; under
// prefers-reduced-motion the end shows at once. Against the first server (one map a day, single random rounds); the
// five-map day and random sets are in e2e/slide-five-map.spec.ts. Each test is a new browser context, so a new player.
//
// Some tests answer the guess with a result of their own (the stored one stays as the server made it), so the line's
// places are known whatever map the random round drew.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { devices } from "@playwright/test";
import type { Locator, Page, Response } from "@playwright/test";
import { expect, modernRange, test } from "./fixtures";
import { endLabels, lineText, slideGeometry, yearsLabel } from "../src/game/slide";
import type { SlideGeometry } from "../src/game/slide";

type RoundResult = { guess: number; distance: number; score: number; span: { startYear: number; endYear: number }; clues: string[] };
type PuzzleView = { puzzleId: string; range: { min: number; max: number }; result: unknown };

const phone = { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent };
const narrow = { ...phone, viewport: { width: 320, height: 568 } };
/** Peter's iPhone 17 Pro in Safari. */
const large = { ...phone, viewport: { width: 402, height: 874 } };
const desktop = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, userAgent: devices["Desktop Chrome"].userAgent };

const HAS_ERAS = existsSync(join(process.cwd(), "data", "eras", "classical-ancient", "index.json"));
/** The modern era's years in the data: 1945 to 2025 today, from 1880 after the 1880 release. */
const MODERN = modernRange();
const isPuzzle = (r: Response) => /\/api\/(daily|random)(\?|$)/.test(r.url());
const isGuess = (r: Response) => r.url().endsWith("/api/guess");

/** Opens a random round with How to play already seen; returns the puzzle the page got. */
async function openRandom(page: Page, path = "/random"): Promise<PuzzleView> {
  await page.addInitScript(() => localStorage.setItem("gy_seen_howto", "1"));
  const puzzle = page.waitForResponse(isPuzzle);
  expect((await page.goto(path))?.status()).toBe(200);
  const view: PuzzleView = await (await puzzle).json();
  await expect(page.getByRole("button", { name: "Guess", exact: true })).toBeEnabled();
  return view;
}

/** Guesses `year`; returns the result the page was given. */
async function guess(page: Page, year: string): Promise<RoundResult> {
  await page.getByRole("textbox", { name: "Year" }).fill(year);
  const answer = page.waitForResponse(isGuess);
  await page.getByRole("button", { name: "Guess", exact: true }).click();
  const response = await answer;
  expect(response.status()).toBe(200);
  return response.json();
}

/** The page is given `result`'s guess, span and distance in place of the stored ones. */
async function answerWith(page: Page, result: Pick<RoundResult, "guess" | "span" | "distance">): Promise<void> {
  await page.route("**/api/guess", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, ...result, score: result.distance === 0 ? 100 : body.score } });
  });
}

/** Records every text the line's count label shows, and whether the line was done, from the moment it is drawn. */
async function watchCount(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen: Array<{ text: string; done: string; at: number }> = ((window as unknown as { counts: typeof seen }).counts = []);
    const look = () => {
      const label = document.querySelector("[data-testid='slide-count']");
      const line = document.querySelector("[data-testid='slide']");
      if (!label || !line) return;
      const text = label.textContent ?? "";
      const done = line.getAttribute("data-done") ?? "";
      const last = seen.at(-1);
      if (!last || last.text !== text || last.done !== done) seen.push({ text, done, at: performance.now() });
    };
    new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  });
}

const counts = (page: Page) => page.evaluate(() => (window as unknown as { counts: Array<{ text: string; done: string; at: number }> }).counts);

/** Two places on screen within a pixel and a half: what sub-pixel layout leaves. */
const near = (actual: number, expected: number) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1.5);

/**
 * Checks the line at its end against the geometry, in pixels: the band over the span's years and 3 px past them each
 * side; the guess's tick on the guess; the dot just touching the band's edge on the guess's side (or, a year or two
 * off, still on the guess, never back past it); and, for a guess inside the span, the ring on the band.
 */
async function expectSettled(line: Locator, g: SlideGeometry): Promise<void> {
  const box = async (id: string) => (await line.getByTestId(id).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, middle: r.left + r.width / 2 };
  }));
  const track = await line.getByTestId("slide-band").evaluate((el) => {
    const r = el.parentElement!.getBoundingClientRect();
    return { left: r.left, width: r.width };
  });
  const x = (share: number) => track.left + share * track.width;
  const band = await box("slide-band");
  const dot = await box("slide-dot");
  near(band.left, x(g.start) - 3);
  near(band.right, x(g.end) + 3);
  if (g.inside) {
    expect(dot.middle).toBeGreaterThanOrEqual(band.left);
    expect(dot.middle).toBeLessThanOrEqual(band.right);
    await expect(line.getByTestId("slide-guess")).toHaveCount(0);
    return;
  }
  near((await box("slide-guess")).middle, x(g.from));
  if (Math.abs(g.to - g.from) * track.width >= 9) {
    if (g.dir === 1) near(dot.right, band.left);
    else near(dot.left, band.right);
  } else {
    near(dot.middle, x(g.from));
  }
}

test("the line shows only after the guess, with the era's ends, the band, the dot on the span and the words for it", async ({ page }) => {
  const view = await openRandom(page);
  // before the guess no span reaches the page: the puzzle holds no result, and there is no line
  expect(view.result).toBeNull();
  expect(JSON.stringify(view)).not.toMatch(/span|startYear|endYear/);
  await expect(page.getByTestId("slide")).toHaveCount(0);

  const result = await guess(page, "1961");
  const reveal = page.getByRole("region", { name: "Your result" });
  const line = reveal.getByTestId("slide");
  await expect(line).toBeVisible();
  await expect(line).toHaveAttribute("data-done", "true");
  const [first, last] = endLabels(view.range);
  await expect(line.getByText(first, { exact: true })).toBeVisible();
  await expect(line.getByText(last, { exact: true })).toBeVisible();
  await expect(line.getByTestId("slide-count")).toHaveText(result.distance === 0 ? "Spot on" : yearsLabel(result.distance));
  // a screen reader hears the guess, the span and the years off once, from the reveal's own lines, and from the line
  // only the era's years it runs across; the drawing is hidden from it
  await expect(reveal.getByText(`You guessed ${result.guess}.`)).toHaveCount(1);
  await expect(reveal.getByText(lineText(view.range), { exact: true })).toHaveCount(1);
  expect(lineText(view.range)).not.toContain(String(result.guess));
  await expect(line.locator("[aria-hidden='true']")).toHaveCount(1);
  expect(await line.locator("[aria-hidden='true']").evaluate((el) => el.contains(document.querySelector("[data-testid='slide-dot']")))).toBe(true);

  // the band and the dot where the geometry puts them
  await expectSettled(line, slideGeometry(view.range, result.span, result.guess));
});

test.describe("the slide", () => {
  test.use(phone);

  test("the dot slides from the guess to the span in under a second, the label counting up the years", async ({ page }) => {
    await watchCount(page);
    await openRandom(page);
    await answerWith(page, { guess: 1961, span: { startYear: 1968, endYear: 1969 }, distance: 7 });
    await guess(page, "1961");
    const line = page.getByTestId("slide");
    await expect(line).toHaveAttribute("data-done", "true");
    await expect(line.getByTestId("slide-count")).toHaveText("7 years");
    const seen = await counts(page);
    // it starts at no years, passes through some between, and ends on 7
    expect(seen[0]).toMatchObject({ text: "0 years", done: "false" });
    expect(seen.at(-1)).toMatchObject({ text: "7 years", done: "true" });
    expect(seen.some((s) => /^[1-6] years?$/.test(s.text))).toBe(true);
    // about 800 ms, eased: a slow machine may add frames, never two seconds more
    const took = seen.at(-1)!.at - seen[0].at;
    expect(took).toBeGreaterThan(500);
    expect(took).toBeLessThan(3000);
    // the guess keeps its tick; the dot ends against the band's left edge
    await expectSettled(line, slideGeometry(MODERN, { startYear: 1968, endYear: 1969 }, 1961));
    await expect(page.getByText("It was 1968 to 1969. You guessed 1961.", { exact: true })).toHaveCount(1);
    // and after the span, it comes back from the right to the band's right edge
    await page.getByRole("button", { name: "Play again", exact: true }).click();
    await page.unroute("**/api/guess");
    await answerWith(page, { guess: 2001, span: { startYear: 1968, endYear: 1969 }, distance: 32 });
    await guess(page, "2001");
    await expect(line).toHaveAttribute("data-done", "true");
    await expect(line.getByTestId("slide-count")).toHaveText("32 years");
    await expectSettled(line, slideGeometry(MODERN, { startYear: 1968, endYear: 1969 }, 2001));
    await expect(page.getByText("It was 1968 to 1969. You guessed 2001.", { exact: true })).toHaveCount(1);
  });

  test("a guess inside the span sits on the band, Spot on, and nothing moves", async ({ page }) => {
    await watchCount(page);
    await openRandom(page);
    await answerWith(page, { guess: 1990, span: { startYear: 1985, endYear: 1995 }, distance: 0 });
    await guess(page, "1990");
    const line = page.getByTestId("slide");
    await expect(line.getByTestId("slide-count")).toHaveText("Spot on");
    expect((await counts(page)).map((s) => s.text)).toEqual(["Spot on"]);
    await expectSettled(line, slideGeometry(MODERN, { startYear: 1985, endYear: 1995 }, 1990));
    await expect(page.getByText("It was 1985 to 1995. You guessed 1990.", { exact: true })).toHaveCount(1);
  });
});

test.describe("with reduced motion", () => {
  test.use({ ...phone, reducedMotion: "reduce" });

  test("the end shows at once: no slide and no count", async ({ page }) => {
    await watchCount(page);
    await openRandom(page);
    await answerWith(page, { guess: 1961, span: { startYear: 1968, endYear: 1969 }, distance: 7 });
    await guess(page, "1961");
    const line = page.getByTestId("slide");
    await expect(line).toHaveAttribute("data-done", "true");
    // the very first label drawn is the last
    expect(await counts(page)).toEqual([expect.objectContaining({ text: "7 years", done: "true" })]);
    await expectSettled(line, slideGeometry(MODERN, { startYear: 1968, endYear: 1969 }, 1961));
  });
});

test("in the Ancient era the ends are written with BC and AD, and a three-year span still shows beside the dot", async ({ page }) => {
  test.skip(!HAS_ERAS, "the data has no older eras");
  const view = await openRandom(page, "/era/classical-ancient/random");
  expect(view.range.min).toBeLessThan(0);
  // 318 BC to 316 BC is a few pixels of a 1,500-year line
  const span = { startYear: -318, endYear: -316 };
  await answerWith(page, { guess: -900, span, distance: 582 });
  await guess(page, "900 BC");
  const line = page.getByTestId("slide");
  await expect(line).toHaveAttribute("data-done", "true");
  await expect(line.getByTestId("slide-count")).toHaveText("582 years");
  const [first, last] = endLabels(view.range);
  expect(first).toMatch(/ BC$/);
  expect(last).toMatch(/^AD /);
  await expect(line.getByText(first, { exact: true })).toBeVisible();
  await expect(line.getByText(last, { exact: true })).toBeVisible();
  await expect(page.getByText(lineText(view.range), { exact: true })).toHaveCount(1);
  await expectSettled(line, slideGeometry(view.range, span, -900));
  // the band, at least its 6 px of padding wide, is not under the dot
  const band = (await line.getByTestId("slide-band").boundingBox())!;
  const dot = (await line.getByTestId("slide-dot").boundingBox())!;
  expect(band.width).toBeGreaterThanOrEqual(6);
  expect(dot.x + dot.width).toBeLessThanOrEqual(band.x + 1.5);
});

test("a played daily opened again shows the line's end at once, with no slide", async ({ page }) => {
  await watchCount(page);
  await page.addInitScript(() => localStorage.setItem("gy_seen_howto", "1"));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Guess", exact: true })).toBeEnabled();
  const result = await guess(page, "1950");
  const line = page.getByTestId("slide");
  await expect(line).toHaveAttribute("data-done", "true");
  const final = result.distance === 0 ? "Spot on" : yearsLabel(result.distance);

  await page.reload();
  await expect(line).toHaveAttribute("data-done", "true");
  await expect(line.getByTestId("slide-count")).toHaveText(final);
  // after the reload, the first label drawn is the last
  expect(await counts(page)).toEqual([expect.objectContaining({ text: final, done: "true" })]);
});

for (const [name, device] of [["phone, 320 by 568", narrow], ["phone, 375 by 667", phone], ["phone, 402 by 874", large], ["desktop, 1280 by 800", desktop]] as const) {
  test.describe(`on a ${name}`, () => {
    test.use(device);

    test("the line fits in the reveal, nothing cut off, and Share and Play a random year stay on screen", async ({ page }) => {
      await openRandom(page);
      // the line at its widest labels: a guess at one end of the era, the span at the other
      await answerWith(page, { guess: MODERN.min, span: { startYear: MODERN.max - 1, endYear: MODERN.max }, distance: MODERN.max - 1 - MODERN.min });
      await guess(page, String(MODERN.min));
      const reveal = page.getByRole("region", { name: "Your result" });
      const line = reveal.getByTestId("slide");
      await expect(line).toHaveAttribute("data-done", "true");
      const panel = (await reveal.boundingBox())!;
      const { width, height } = page.viewportSize()!;
      // the line, its labels and its dot inside the panel's sides, and not taller than about three lines of text
      await line.scrollIntoViewIfNeeded();
      for (const item of [line, line.getByTestId("slide-count"), line.getByTestId("slide-dot"), line.getByText(String(MODERN.min), { exact: true }), line.getByText(String(MODERN.max), { exact: true })]) {
        const box = (await item.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(panel.x);
        expect(box.x + box.width).toBeLessThanOrEqual(panel.x + panel.width);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
      expect((await line.boundingBox())!.height).toBeLessThanOrEqual(52);
      // the page never scrolls, and both buttons are wholly on screen with nothing over them
      expect(await page.evaluate(() => document.scrollingElement!.scrollHeight <= window.innerHeight && window.scrollY === 0)).toBe(true);
      for (const label of ["Share", "Play a random year"]) {
        const button = reveal.getByRole("button", { name: label, exact: true });
        const box = (await button.boundingBox())!;
        expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height, label).toBe(true);
        expect(await button.evaluate((el) => {
          const b = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
        }), label).toBe(true);
      }
    });
  });
}
