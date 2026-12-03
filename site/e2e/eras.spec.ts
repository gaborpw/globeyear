// The older eras in a real browser: the era picker, an era's daily and random rounds, BC years, the stats and the share
// text of an era, against the production build and the real maps. Each test is a new browser context, so a new player.
//
// The older eras are in data/ only when the data has them (a data build or release with eras/; see the README's "Map
// data"). Without them the site must hide them: the tests of the eras themselves are skipped, and those of a site with
// no older era run instead. Today CI builds the data of main, which has no eras/ until the Cliopatria build is merged.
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
const hasEras = ERAS.every((era) => existsSync(join(DATA, "eras", era, "index.json")));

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
  await expect(page.getByRole("button", { name: "Guess" })).toBeEnabled();
  return view;
}

test.describe("with the older eras in the data", () => {
  test.skip(!hasEras, "the data has no eras/ (a data build or release without the older eras)");

  test("the Eras button opens the era picker, which lists every era with its years and goes to an era's daily", async ({ page }) => {
    const view = await open(page, "/");
    expect(view.eras.map((e) => e.era)).toEqual(["modern", ...ERAS]);
    await expect(page.getByTestId("era-line")).toHaveText(`Modern (${view.range.min}–${view.range.max}) · Daily #${view.number}`);
    await page.getByRole("button", { name: "Eras", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Eras" });
    await expect(sheet).toBeVisible();
    for (const name of [`Modern (${view.range.min}–${view.range.max})`, "Ancient (1000 BC–AD 499)", "Medieval (500–1491)", "Early modern (1492–1879)"]) {
      await expect(sheet.getByRole("heading", { name, exact: true })).toBeVisible();
    }
    await expect(sheet.getByRole("link", { name: "Daily, Modern" })).toHaveAttribute("aria-current", "page");
    await expect(sheet.getByRole("link", { name: "Random, Medieval" })).toHaveAttribute("href", "/era/medieval/random");
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();

    await page.getByRole("button", { name: "Eras", exact: true }).click();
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
      const view = await open(page, "/era/classical-ancient");
      const slider = page.getByRole("slider", { name: "Year" });
      const box = page.getByRole("textbox", { name: "Year" });
      // the middle of 1000 BC to AD 499, written as the page writes it
      await expect(box).toHaveValue("250 BC");
      await expect(slider).toHaveAttribute("aria-valuetext", "250 BC");
      await expect(box).toHaveAttribute("inputmode", "text");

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

  test("on a 375 px phone the Eras button is 44 px, beside nothing it covers, and the header's tools keep their room", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await open(page, "/era/classical-ancient");
    const box = async (name: string) => (await page.getByRole("button", { name, exact: true }).boundingBox())!;
    const eras = await box("Eras");
    expect(eras.height).toBeGreaterThanOrEqual(44);
    expect(eras.width).toBeGreaterThanOrEqual(44);
    const palette = (await page.getByRole("combobox", { name: "Colours" }).boundingBox())!;
    // the palette menu is as wide as on a page with no older era: its words are not cut short
    expect(palette.width).toBeGreaterThanOrEqual(100);
    for (const name of ["Stats", "How to play", "Zoom in"]) {
      const other = await box(name);
      const apart = eras.x + eras.width <= other.x || other.x + other.width <= eras.x || eras.y + eras.height <= other.y || other.y + other.height <= eras.y;
      expect(apart, name).toBe(true);
    }
    expect(eras.y).toBeGreaterThanOrEqual(palette.y + palette.height);
    // the era's line fits on the screen beside the button
    const line = (await page.getByTestId("era-line").boundingBox())!;
    expect(line.x + line.width).toBeLessThanOrEqual(375);
  });

  test("an older era's puzzle opens facing a recorded state: some held shape lies well inside the near side of the globe", async ({ page, request }) => {
    const paths = ["/era/classical-ancient", "/era/classical-ancient/random", "/era/medieval/random", "/era/early-modern/random"];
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

  test("the credits page carries the credit the eras' data carries, word for word", async ({ page }) => {
    const credit = JSON.parse(readFileSync(join(DATA, "eras", "medieval", "index.json"), "utf8")).credit as string;
    await page.goto("/credits");
    await expect(page.getByRole("main")).toContainText(credit);
  });
});

test.describe("without the older eras in the data", () => {
  test.skip(hasEras, "the data has the older eras");

  test("the home page offers no era, and an era's page says it is not here", async ({ page }) => {
    const view = await open(page, "/");
    expect(view.eras.map((e) => e.era)).toEqual(["modern"]);
    await expect(page.getByRole("button", { name: "Eras", exact: true })).toHaveCount(0);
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
