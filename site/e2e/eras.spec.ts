// The older eras in a real browser: the era picker, an era's daily and random rounds, BC years, the stats and the share
// text of an era, against the production build and the real maps. Each test is a new browser context, so a new player.
//
// The older eras are in data/ only when the data has them (a data build or release with eras/; see the README's "Map
// data"). Each era's own tests are skipped when the data lacks that era, and the site must hide the eras it lacks: with
// none at all, the test of a site with no older era runs instead.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page, Response } from "@playwright/test";
import { geoCentroid, geoDistance } from "d3-geo";
import type { Feature, Geometry } from "geojson";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import { expect, test } from "./fixtures";
import { shareText } from "../src/game/share";

const DATA = join(process.cwd(), "data");
const ERAS = ["classical-ancient", "medieval", "early-modern"] as const;
type OlderEra = (typeof ERAS)[number];
/** The older eras the data holds, in order. */
const held: OlderEra[] = ERAS.filter((era) => existsSync(join(DATA, "eras", era, "index.json")));
const NAMES: Record<OlderEra, string> = { "classical-ancient": "Ancient (1000 BC–AD 499)", medieval: "Medieval (500–1491)", "early-modern": "Early modern (1492–1879)" };
/** Skips the test unless the data holds every one of `eras`. */
const needs = (...eras: OlderEra[]) => test.skip(!eras.every((e) => held.includes(e)), `the data lacks ${eras.join(" or ")}`);
/** The label of the button that opens the era picker: a verb, as every button's is. */
const CHANGE_ERA = "Change era";

type PuzzleView = {
  puzzleId: string;
  kind: string;
  era: string;
  number: number | null;
  range: { min: number; max: number };
  eras: Array<{ era: string; min: number; max: number }>;
  view: { lon: number; lat: number };
};
type RoundResult = { guess: number; distance: number; score: number; span: { startYear: number; endYear: number }; clues: string[] };

const isPuzzle = (r: Response) => /\/api\/(daily|random)(\?|$)/.test(r.url());

/** Opens `path` on a first visit: How to play shows and is closed. Returns the puzzle the page asked for. */
async function open(page: Page, path: string): Promise<PuzzleView> {
  const puzzle = page.waitForResponse(isPuzzle);
  expect((await page.goto(path))?.status()).toBe(200);
  const dialog = page.getByRole("dialog", { name: "How to play" });
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  const view: PuzzleView = await (await puzzle).json();
  await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
  return view;
}

test.describe("with older eras in the data", () => {
  test("the Change era button opens the era picker, which lists every era the data holds with its years", async ({ page }) => {
    test.skip(held.length === 0, "the data has no older era");
    // the Modern daily's own page (the home page is the All eras daily's, e2e/all-eras-five-map.spec.ts)
    const view = await open(page, "/era/modern");
    expect(view.eras.map((e) => e.era)).toEqual(["modern", ...held]);
    await expect(page.getByTestId("era-line")).toHaveText(`Modern (${view.range.min}–${view.range.max}) · Daily #${view.number}`);
    await page.getByRole("button", { name: CHANGE_ERA, exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Eras" });
    await expect(sheet).toBeVisible();
    // the All eras daily first, then every era the data holds
    const names = ["All eras", `Modern (${view.range.min}–${view.range.max})`, ...held.map((e) => NAMES[e])];
    await expect(sheet.getByRole("heading", { level: 3 })).toHaveText(names);
    await expect(sheet.getByRole("link", { name: "Daily, Modern" })).toHaveAttribute("aria-current", "page");
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });

  test("the era picker goes to an era's daily", async ({ page }) => {
    needs("classical-ancient", "medieval");
    const view = await open(page, "/era/modern");
    await page.getByRole("button", { name: CHANGE_ERA, exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Eras" });
    await expect(sheet.getByRole("link", { name: "Random, Medieval" })).toHaveAttribute("href", "/era/medieval/random");
    const next = page.waitForResponse(isPuzzle);
    await sheet.getByRole("link", { name: "Daily, Ancient" }).click();
    await expect(page).toHaveURL(/\/era\/classical-ancient$/);
    const ancient: PuzzleView = await (await next).json();
    expect([ancient.era, ancient.kind, ancient.number, ancient.range]).toEqual(["classical-ancient", "daily", view.number, { min: -1000, max: 499 }]);
    // the page left behind may stay in the document, hidden (Next.js keeps it for going back)
    await expect(page.getByTestId("era-line").filter({ visible: true })).toHaveText(`Ancient (1000 BC–AD 499) · Daily #${view.number}`);
  });

  test.describe("with the clipboard allowed", () => {
    test.use({ permissions: ["clipboard-read", "clipboard-write"] });

    test("the ancient daily takes a year BC, counts across year 0, and shares with the era's name and address", async ({ page, baseURL }) => {
      needs("classical-ancient");
      const view = await open(page, "/era/classical-ancient");
      const slider = page.getByRole("slider", { name: "Year" });
      const box = page.getByRole("textbox", { name: "Year" });
      // no year until one is picked (Peter's phone test, 9 December 2026): the box is empty and the slider says so
      await expect(box).toHaveValue("");
      await expect(slider).toHaveAttribute("aria-valuetext", "No year picked");
      await expect(page.getByRole("button", { name: "Guess" })).toBeDisabled();
      await expect(box).toHaveAttribute("inputmode", "text");
      // a step of the slider picks one, from where it rests in the middle of 1000 BC to AD 499 (250 BC), written as the
      // page writes it
      await slider.press("ArrowRight");
      await expect(box).toHaveValue("249 BC");
      await expect(slider).toHaveAttribute("aria-valuetext", "249 BC");

      // the slider has no place for year 0: one step up from 1 BC is AD 1
      await slider.fill("-1");
      await expect(box).toHaveValue("1 BC");
      await slider.press("ArrowRight");
      await expect(box).toHaveValue("AD 1");

      await box.fill("0");
      await page.getByRole("button", { name: "Guess" }).click();
      await expect(page.locator("#year-message")).toHaveText("There is no year 0: 1 BC is followed by AD 1");

      await box.fill("200 BC");
      const answer = page.waitForResponse((r) => r.url().endsWith("/api/guess"));
      await page.getByRole("button", { name: "Guess" }).click();
      const response = await answer;
      expect(JSON.parse(response.request().postData()!).year).toBe(-200);
      const result: RoundResult = await response.json();
      expect(result.guess).toBe(-200);
      const reveal = page.getByRole("region", { name: "Your result" });
      await expect(reveal).toContainText("You guessed 200 BC.");
      await expect(reveal).toContainText(`${result.score} / 100`);

      await reveal.getByRole("button", { name: "Share" }).click();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      const origin = new URL(baseURL!).origin;
      expect(copied).toBe(
        shareText({ number: view.number, distance: result.distance, score: result.score, era: "classical-ancient", range: view.range }, `${origin}/era/classical-ancient`),
      );
      expect(copied.split("\n")[0]).toBe(`Globeyear Ancient (1000 BC–AD 499) #${view.number}`);
    });
  });

  test("an era's random rounds ask for that era, and its stats are its own", async ({ page }) => {
    needs("medieval");
    const asked = page.waitForRequest((r) => r.url().endsWith("/api/random"));
    const view = await open(page, "/era/medieval/random");
    expect(JSON.parse((await asked).postData()!)).toEqual({ era: "medieval" });
    expect([view.era, view.kind, view.range]).toEqual(["medieval", "random", { min: 500, max: 1491 }]);
    await expect(page.getByTestId("era-line")).toHaveText("Medieval (500–1491) · Random year");
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveAttribute("inputmode", "numeric");

    const stats = page.waitForRequest((r) => r.url().includes("/api/stats"));
    await page.getByRole("button", { name: "Stats" }).click();
    expect(new URL((await stats).url()).searchParams.get("era")).toBe("medieval");
    await expect(page.getByRole("dialog", { name: "Your stats: Medieval (500–1491)" })).toBeVisible();
  });

  test("on a 375 px phone the Change era button is 44 px, beside nothing it covers, and the header's tools keep their room", async ({ page }) => {
    needs("classical-ancient");
    await page.setViewportSize({ width: 375, height: 812 });
    await open(page, "/era/classical-ancient");
    const box = async (name: string) => (await page.getByRole("button", { name, exact: true }).boundingBox())!;
    const eras = await box(CHANGE_ERA);
    expect(eras.height).toBeGreaterThanOrEqual(44);
    expect(eras.width).toBeGreaterThanOrEqual(44);
    const theme = await box("Dark theme");
    // the header's tools are as on a page with no older era: the theme button a 44 px round button like its neighbours
    expect(theme.width).toBeGreaterThanOrEqual(44);
    expect(theme.height).toBeGreaterThanOrEqual(44);
    for (const name of ["Stats", "How to play", "Zoom in"]) {
      const other = await box(name);
      const apart = eras.x + eras.width <= other.x || other.x + other.width <= eras.x || eras.y + eras.height <= other.y || other.y + other.height <= eras.y;
      expect(apart, name).toBe(true);
    }
    expect(eras.y).toBeGreaterThanOrEqual(theme.y + theme.height);
    // the era's line fits on the screen beside the button
    const line = (await page.getByTestId("era-line").boundingBox())!;
    expect(line.x + line.width).toBeLessThanOrEqual(375);
  });

  test("an older era's puzzle opens facing a recorded state: some held shape lies well inside the near side of the globe", async ({ page, request }) => {
    test.skip(held.length === 0, "the data has no older era");
    const paths = [`/era/${held[0]}`, ...held.map((era) => `/era/${era}/random`)];
    for (const [i, path] of paths.entries()) {
      // How to play opens on the first visit only
      let view: PuzzleView;
      if (i === 0) view = await open(page, path);
      else {
        const puzzle = page.waitForResponse(isPuzzle);
        await page.goto(path);
        view = await (await puzzle).json();
      }
      const play = (await (await request.get(`/api/puzzle/${view.puzzleId}/map`)).json()) as Topology<{ w: GeometryCollection<{ c: number }> }>;
      const shapes = (feature(play, play.objects.w) as unknown as { features: Array<Feature<Geometry, { c: number }>> }).features;
      const held = shapes.filter((s) => s.properties.c !== 8);
      expect(held.length, path).toBeGreaterThan(0);
      // the nearest held shape's middle, in degrees from the middle of the view (90 is the globe's edge)
      const nearest = Math.min(...held.map((s) => (geoDistance(geoCentroid(s), [view.view.lon, view.view.lat]) * 180) / Math.PI));
      expect(nearest, path).toBeLessThan(45);
    }
  });

  // Peter's phone test, 9 December 2026: a round started on the middle of its era, so Guess pressed without looking
  // scored well. Every era's daily and random round starts with no year.
  test("every era's daily and random round starts with no year, and Guess sends nothing until one is picked", async ({ page }) => {
    test.skip(held.length === 0, "the data has no older era");
    const sent: string[] = [];
    page.on("request", (r) => { if (r.url().endsWith("/api/guess")) sent.push(r.url()); });
    await page.addInitScript(() => localStorage.setItem("gy_seen_howto", "1"));
    for (const path of held.flatMap((era) => [`/era/${era}`, `/era/${era}/random`])) {
      await page.goto(path);
      const box = page.getByRole("textbox", { name: "Year" });
      await expect(box, path).toHaveValue("");
      await expect(page.getByRole("slider", { name: "Year" }), path).toHaveAttribute("aria-valuetext", "No year picked");
      await expect(page.getByRole("button", { name: "Guess" }), path).toBeDisabled();
      await box.press("Enter");
      await expect(page.locator("#year-message"), path).toHaveText("Pick a year first: slide or type one.");
    }
    expect(sent).toEqual([]);
  });

  test("the credits page carries the credit the eras' data carries, word for word", async ({ page }) => {
    test.skip(held.length === 0, "the data has no older era");
    const credit = JSON.parse(readFileSync(join(DATA, "eras", held[0], "index.json"), "utf8")).credit as string;
    await page.goto("/credits");
    await expect(page.getByRole("main")).toContainText(credit);
  });
});

test.describe("without older eras in the data", () => {
  test.skip(held.length > 0, "the data has an older era");

  test("the home page offers no era, and an era's page says it is not here", async ({ page }) => {
    // the home page's All eras daily needs two eras: with the modern era alone it plays the Modern daily in its place
    const view = await open(page, "/");
    expect(view.eras.map((e) => e.era)).toEqual(["modern"]);
    await expect(page.getByRole("button", { name: CHANGE_ERA, exact: true })).toHaveCount(0);
    await expect(page.getByText(`Daily #${view.number}`, { exact: true })).toBeVisible();

    await page.goto("/era/medieval");
    await expect(page.getByText("This era is not here yet.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Play today's daily" })).toHaveAttribute("href", "/");
  });
});

test("an era that is not one is not found", async ({ page }) => {
  expect((await page.goto("/era/renaissance"))?.status()).toBe(404);
  expect((await page.goto("/era/renaissance/random"))?.status()).toBe(404);
});
