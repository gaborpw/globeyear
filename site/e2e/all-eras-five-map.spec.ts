// The All eras daily at the home page (docs/all-eras-daily.md, sections 4 to 6; Peter, 10 December 2026: "All eras is
// home"), at 320, 375 and 1280 px wide: a whole day played through, each map naming its own era and years on the era
// line, the slider and the typed year kept to that era (an Ancient map's BC years among them: today's day holds one,
// e2e/all-eras.setup.ts), the reveal per map, the day card's era labels, the share text with its era marks, the All
// eras daily's own stats, How to play once more with where the Modern daily went, the era picker, Play random, and the
// redirects of /all and /random. Nothing on the page scrolls, and the era line keeps clear of the globe's buttons, the
// guess bar and the reveal.
//
// With ALL_ERAS_SCREENS set to a folder, the phone (375 px) and desktop (1280 px) runs also save pictures of a map, its
// reveal, an Ancient map and the day card there, for a person to look at; the runs in a wide font as well, their
// pictures named "-wide".
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { devices } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { daySummary } from "../src/game/day";
import { ERA_NAMES } from "../src/game/eras";
import type { Era } from "../src/game/eras";
import { ERA_MARKS, dayShareText, shareDate } from "../src/game/share";
import { rangeText, toSlider } from "../src/game/years";

const DATA = join(process.cwd(), "data");
const HAS_ERAS = existsSync(join(DATA, "eras", "classical-ancient", "index.json"));

type Round = { round: number; puzzleId: string; era: Era; range: { min: number; max: number }; result?: { score: number; guess: number } };
type AllErasDay = { era: "all"; number: number; maps: 5; played: Round[]; next: Round | null; score: number | null; common: number[] | null };

const SIZES = [
  { name: "phone-320", screens: false, use: { viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent } },
  { name: "phone-375", screens: true, use: { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent } },
  { name: "desktop-1280", screens: true, use: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, userAgent: devices["Desktop Chrome"].userAgent } },
];

/**
 * A wide font for the whole page, in place of the system's: Verdana where it is (a Mac, Windows), DejaVu Sans on Linux,
 * whose system font CI's Chromium uses and which is about as wide. The page's lines must hold in it as in Apple's
 * narrower one: in CI's font the era line once took a line more than on a Mac, and ran into the zoom buttons.
 */
const WIDE_FONT = `*, *::before, *::after { font-family: Verdana, "DejaVu Sans", sans-serif !important; }`;

/** Nothing on the page scrolls. */
const fits = (page: Page) => page.evaluate(() => document.scrollingElement!.scrollHeight <= window.innerHeight && window.scrollY === 0);

/** The browser's own date, as the page asks for its day. */
const today = (page: Page) => page.evaluate(() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
});

/** This browser's player's All eras day, as the API answers it (the page's own cookie). */
async function dayOf(page: Page, date: string): Promise<AllErasDay> {
  const answer = await page.request.get(`/api/day?date=${date}&era=all`);
  expect(answer.status()).toBe(200);
  return answer.json();
}

/** Whether two boxes overlap, by more than a pixel either way. */
const overlap = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
  a.x + 1 < b.x + b.width && b.x + 1 < a.x + a.width && a.y + 1 < b.y + b.height && b.y + 1 < a.y + a.height;

/**
 * The era line clear of `others` that are on screen, and its map's era and the era's years wholly inside it and the
 * screen: on a phone below 600 px the years on a line of their own under the era's name (Peter, 11 December 2026:
 * "Extra header line"), on a wide screen beside it.
 */
async function lineIsClear(page: Page, others: Locator[], what: string) {
  const line = (await page.getByTestId("era-line").boundingBox())!;
  const era = (await page.getByTestId("map-era").boundingBox())!;
  const years = (await page.getByTestId("map-era-years").boundingBox())!;
  const width = page.viewportSize()!.width;
  for (const [name, box] of [["era", era], ["years", years]] as const) {
    expect(box.y + box.height, `${what}: the map's ${name} is not cut off the line`).toBeLessThanOrEqual(line.y + line.height + 1);
    expect(box.x + box.width, `${what}: the map's ${name} is on the screen`).toBeLessThanOrEqual(width + 1);
  }
  if (width < 600) expect(years.y, `${what}: the years on a line of their own, under the era's name`).toBeGreaterThan(era.y + 4);
  else expect(Math.abs(years.y - era.y), `${what}: the years beside the era's name`).toBeLessThanOrEqual(4);
  expect(line.x + line.width, `${what}: the era line is on the screen`).toBeLessThanOrEqual(width + 1);
  // and the words fit their boxes: a line that cannot wrap runs past its box without the box growing
  for (const id of ["era-line", "map-era", "map-era-years", "day-progress"]) {
    const fitsBox = await page.getByTestId(id).evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    expect(fitsBox, `${what}: the words of ${id} fit their box`).toBe(true);
  }
  for (const other of others) {
    if (!(await other.isVisible())) continue;
    const box = (await other.boundingBox())!;
    expect(overlap(line, box), `${what}: the era line and ${await other.getAttribute("aria-label") ?? other.toString()}`).toBe(false);
  }
}

/** A year inside `range`: its first, written as the box takes it ("1000 BC" for a BC year). */
const firstYear = (range: { min: number; max: number }) => (range.min < 0 ? `${-range.min} BC` : String(range.min));

for (const size of SIZES) {
  test.describe(`the All eras daily on ${size.name}`, () => {
    test.use({ ...size.use, permissions: ["clipboard-read", "clipboard-write"] });
    test.skip(!HAS_ERAS, "the data has no older era: the home page plays the Modern daily");

    for (const wide of [false, true]) test(`a whole day${wide ? " in a wide font" : ""}: each map's era and years, its slider and box, its reveal; the day card, Share, the stats`, async ({ page, baseURL }) => {
      test.setTimeout(90_000);
      const screens = size.screens && process.env.ALL_ERAS_SCREENS ? process.env.ALL_ERAS_SCREENS : null;
      if (screens) mkdirSync(screens, { recursive: true });
      const shot = (name: string) => (screens ? page.screenshot({ path: join(screens, `${size.name}${wide ? "-wide" : ""}-${name}.png`) }) : Promise.resolve());

      await page.goto("/");
      // a constructed style sheet: the page's policy allows no inline style, and this needs none
      if (wide) {
        await page.evaluate((css) => {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(css);
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        }, WIDE_FONT);
      }
      // How to play, once more for everyone on the All eras daily: what it is, and where the Modern daily went
      const help = page.getByRole("dialog", { name: "How to play" });
      await expect(help).toContainText("each from one era");
      await expect(help).toContainText("globeyear.com/era/modern");
      await help.getByRole("button", { name: "Close" }).click();
      await expect(help).toBeHidden();
      const date = await today(page);
      const slider = page.getByRole("slider", { name: "Year" });
      const box = page.getByRole("textbox", { name: "Year" });
      const reveal = page.getByRole("region", { name: "Your result" });
      const zoom = [page.getByRole("button", { name: "Zoom in" }), page.getByRole("button", { name: "Zoom out" })];
      let ancient = false;
      // the stats the page asks for after the day's last guess, which the day card's share text reads
      let statsAfter: Promise<unknown> | null = null;

      for (let k = 1; k <= 5; k++) {
        const { next, number } = await dayOf(page, date);
        expect(next, `map ${k}`).not.toBeNull();
        const { era, range } = next!;
        // the era line: All eras, the day, the map's place in the player's order, and its era with its years
        await expect(page.getByTestId("era-line")).toContainText(`All eras · Daily #${number}`);
        await expect(page.getByTestId("day-progress")).toHaveText(`Map ${k} of 5`);
        await expect(page.getByTestId("map-era")).toHaveText(`${ERA_NAMES[era]} (${rangeText(range)})`);
        // the slider spans the map's own era, and the box starts empty
        await expect(slider).toHaveAttribute("min", String(toSlider(range.min, range)));
        await expect(slider).toHaveAttribute("max", String(toSlider(range.max, range)));
        await expect(box).toHaveValue("");
        expect(await fits(page), `map ${k}`).toBe(true);
        await lineIsClear(page, [...zoom, page.getByRole("form", { name: "Your guess" })], `map ${k}`);
        if (k === 1) await shot("map");

        if (k === 1) {
          // a year outside the map's era is refused by the box, with the era's own years
          await box.fill(String(range.max + 1));
          await page.getByRole("button", { name: "Guess" }).click();
          await expect(page.locator("#year-message")).toContainText("Pick a year from");
          await expect(reveal).toHaveCount(0);
        }
        if (range.min < 0) {
          // an Ancient map: BC years, typed as the page writes them
          ancient = true;
          await box.fill("200 BC");
          await expect(slider).toHaveAttribute("aria-valuetext", "200 BC");
          await shot("ancient-map");
        } else await box.fill(firstYear(range));
        if (k === 5) statsAfter = page.waitForResponse((r) => r.url().includes("/api/stats?") && r.url().includes("era=all"));
        await page.getByRole("button", { name: "Guess" }).click();
        await expect(reveal).toBeVisible();
        if (range.min < 0) await expect(reveal).toContainText("You guessed 200 BC");
        expect(await fits(page), `map ${k}'s reveal`).toBe(true);
        await lineIsClear(page, [...zoom, reveal], `map ${k}'s reveal`);
        if (k === 1) await shot("reveal");
        if (k < 5) {
          await reveal.getByRole("button", { name: `Next map (${k + 1} of 5)`, exact: true }).click();
          await expect(page.getByTestId("day-progress")).toHaveText(`Map ${k + 1} of 5`);
        }
      }
      expect(ancient, "today's day holds an Ancient map (e2e/all-eras.setup.ts)").toBe(true);

      // the day card: each map labelled with its era, in the player's order
      await statsAfter;
      await reveal.getByRole("button", { name: "See your day" }).click();
      const card = page.getByRole("region", { name: "Your day" });
      await expect(card).toBeVisible();
      const day = await dayOf(page, date);
      expect(day.next).toBeNull();
      const eras = day.played.map((r) => r.era);
      await expect(card.getByTestId("day-map")).toHaveCount(5);
      for (const [i, era] of eras.entries()) await expect(card.getByTestId("day-map").nth(i)).toContainText(ERA_NAMES[era]);
      expect(await fits(page), "the day card").toBe(true);
      await shot("day-card");

      // Share: the date with All eras before it, the streak and average, a mark and a square per map, the home page
      await card.getByRole("button", { name: "Share", exact: true }).click();
      await expect(card.getByRole("button", { name: "Copied" })).toBeVisible();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      const scores = day.played.map((r) => r.result!.score);
      const origin = new URL(baseURL!).origin;
      expect(copied).toBe(dayShareText({ ...daySummary(scores), date, era: "all", eras, common: day.common, daily: { streak: 1, average: day.score! } }, origin));
      const lines = copied.split("\n");
      expect(lines[0]).toBe(`🌍 All eras · ${shareDate(date)} 🌍`);
      expect(lines.at(-2)).toBe(origin);
      expect(lines[2]).toContain(ERA_MARKS["classical-ancient"]);
      expect(lines[2].split(" = ")[0].split(" ")).toHaveLength(5);

      // the All eras daily's own stats and streak, its random line counting All eras sets (none played here)
      await page.getByRole("button", { name: "Stats" }).click();
      const sheet = page.getByRole("dialog", { name: "Your stats: All eras" });
      await expect(sheet).toBeVisible();
      await expect(sheet.getByRole("heading", { name: "All eras daily" })).toBeVisible();
      await expect(sheet.locator("dl > div").filter({ has: page.getByText("Played", { exact: true }) }).locator("dd")).toHaveText("1");
      await expect(sheet.getByText(/^Random/)).toHaveText("Random sets: 0 played");
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();

      // a reload opens on the day card
      await page.reload();
      await expect(page.getByRole("region", { name: "Your day" })).toBeVisible();
    });

    test("the era picker puts All eras first, marked as this page; Play random opens All eras' own random sets", async ({ page }) => {
      await page.goto("/");
      await page.getByRole("dialog", { name: "How to play" }).getByRole("button", { name: "Close" }).click();
      await page.getByRole("button", { name: "Change era", exact: true }).click();
      const sheet = page.getByRole("dialog", { name: "Eras" });
      await expect(sheet.getByRole("heading", { level: 3 }).first()).toHaveText("All eras");
      const all = sheet.getByRole("link", { name: "Daily, All eras" });
      await expect(all).toHaveAttribute("href", "/");
      await expect(all).toHaveAttribute("aria-current", "page");
      await expect(sheet.getByRole("link", { name: "Daily, Modern" })).toHaveAttribute("href", "/era/modern");
      await expect(sheet.getByRole("link", { name: "Daily, Modern" })).not.toHaveAttribute("aria-current", "page");
      await expect(sheet.getByRole("link", { name: "Random, All eras" })).toHaveAttribute("href", "/random");
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
      // Peter, 16 December 2026: Play random on the All eras daily stays in all eras, never the Modern sets
      await page.locator("header").getByRole("button", { name: "Play random" }).click();
      await expect(page).toHaveURL(/\/random$/);
      // the daily's page leaves as the set's arrives: wait for the set's era line, then for it alone
      await expect(page.getByTestId("era-line").filter({ hasText: "All eras · Random set" })).toBeVisible();
      await expect(page.getByTestId("era-line")).toHaveCount(1);
      await expect(page.getByTestId("map-era")).toBeVisible();
    });
  });
}

test.describe("the addresses that moved", () => {
  test("/all goes home for good (308); /random is All eras' random sets, a page of its own", async ({ page, request, baseURL }) => {
    const all = await request.get("/all", { maxRedirects: 0 });
    expect(all.status()).toBe(308);
    expect(new URL(all.headers()["location"], baseURL).pathname).toBe("/");
    const random = await request.get("/random", { maxRedirects: 0 });
    expect(random.status()).toBe(200);
    await page.goto("/all");
    await expect(page).toHaveURL(new URL("/", baseURL).href);
  });
});
