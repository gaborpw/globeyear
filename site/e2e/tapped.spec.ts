// The tapped country's name in a real browser (Peter's report, 5 December 2026: he tapped Syria, turned the globe, and
// "Syria" stayed on screen over China). The name stays only while its country is under the spot that was tapped, or,
// with a mouse, pointed at: turning or zooming the globe until another country or the sea is there takes it away, and
// so does a mouse moved off the country. The same on a phone (touch) and on a desktop (mouse).
//
// Where the globe is turned is read from the canvas (data-lon, data-lat and data-zoom, Globe.tsx), and which country is
// under a spot is worked out with the globe's own code (prepare and pick, src/components/globe) from the round's map,
// so each check says what the page must show, whatever random map the round opened.
import { geoArea } from "d3-geo";
import { devices } from "@playwright/test";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { prepare } from "../src/components/globe/draw";
import type { GlobeMap, PlayFile } from "../src/components/globe/draw";
import type { Names } from "../src/components/globe/labels";
import { pick } from "../src/components/globe/pick";
import type { View } from "../src/components/globe/view";

const desktop = { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, userAgent: devices["Desktop Chrome"].userAgent };
const phone = { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent };

type Round = { map: GlobeMap; names: Names; size: number; left: number; top: number };
/** A point of the canvas in CSS pixels from its top left, and the shape under it there. */
type Spot = { x: number; y: number; index: number };

const isMapFile = (url: string, file: "map" | "names") => new RegExp(`^/api/puzzle/[^/]+/${file}$`).test(new URL(url).pathname);

/**
 * Opens /random on a first visit, closes How to play, and returns the round's map and names and the canvas's place.
 * The round starts over Africa (20 E, 5 N) rather than where the random pick turned it, which is often open sea: there
 * every map has land with many countries round the disc's middle, so a spot whose country stays under it on zooming
 * in is always there to be found.
 */
async function openRandom(page: Page): Promise<Round> {
  await page.route("**/api/random**", async (route) => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, json: { ...(await answer.json()), view: { lon: 20, lat: 5 } } });
  });
  const mapAnswer = page.waitForResponse((r) => isMapFile(r.url(), "map"));
  const namesAnswer = page.waitForResponse((r) => isMapFile(r.url(), "names"));
  await page.goto("/era/modern/random");
  const dialog = page.getByRole("dialog", { name: "How to play" });
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
  const play: PlayFile = await (await mapAnswer).json();
  const { names }: { names: Names } = await (await namesAnswer).json();
  await expect(page.locator("canvas")).toHaveAttribute("data-lon", /\d/);
  const box = (await page.locator("canvas").boundingBox())!;
  return { map: prepare(play), names, size: box.width, left: box.x, top: box.y };
}

/** The globe's view as the canvas reports it. */
async function viewOf(page: Page, round: Round): Promise<View> {
  const d = await page.locator("canvas").evaluate((c) => ({ lon: Number(c.dataset.lon), lat: Number(c.dataset.lat), zoom: Number(c.dataset.zoom) }));
  return { ...d, size: round.size };
}

/** What the page shows for a shape: its name, or Unclaimed land, with its ruler when it has one. */
function shown(names: Names, i: number): string {
  const { name, ruler, occupied } = names[i];
  return `${name ?? "Unclaimed land"}${ruler ? ` ${occupied ? "occupied by" : "ruled by"} ${ruler}` : ""}`;
}

/**
 * Spots of land at the view, on a grid, whose shape is also under the points 3 px away on each side (so a tap a pixel
 * off lands on it too) and that nothing on the page covers; the smallest countries first.
 */
async function landSpots(page: Page, round: Round, view: View): Promise<Spot[]> {
  const step = Math.max(8, Math.round(round.size / 48)), found: Spot[] = [];
  for (let x = step / 2; x < round.size; x += step) {
    for (let y = step / 2; y < round.size; y += step) {
      const i = pick(round.map, view, x, y);
      if (i === null || ![[-3, 0], [3, 0], [0, -3], [0, 3]].every(([dx, dy]) => pick(round.map, view, x + dx, y + dy) === i)) continue;
      found.push({ x, y, index: i });
    }
  }
  const free = await page.evaluate(({ spots, left, top }) => {
    const globe = document.querySelector("canvas");
    return spots.map(({ x, y }) => document.elementFromPoint(left + x, top + y) === globe);
  }, { spots: found, left: round.left, top: round.top });
  const area = (i: number) => geoArea(round.map.features[i]);
  return found.filter((_, k) => free[k]).sort((a, b) => area(a.index) - area(b.index));
}

/** A tap at a spot of the canvas: a click with the mouse, a tap with a finger. */
async function tapAt(page: Page, round: Round, x: number, y: number, touch: boolean) {
  if (touch) await page.touchscreen.tap(round.left + x, round.top + y);
  else await page.mouse.click(round.left + x, round.top + y);
}

/** Drags the globe from a spot by (dx, dy) CSS pixels: with the mouse, or with one finger through Chrome's own touch input. */
async function dragFrom(page: Page, round: Round, from: Spot, dx: number, dy: number, touch: boolean) {
  const x0 = round.left + from.x, y0 = round.top + from.y, steps = 12;
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: y0 }] });
    for (let i = 1; i <= steps; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + (dx * i) / steps, y: y0 + (dy * i) / steps }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
  } else {
    // the mouse is already over the spot, from the tap: pressing there moves it nowhere, so it never hovers off the country
    await page.mouse.down();
    await page.mouse.move(x0 + dx, y0 + dy, { steps });
    await page.mouse.up();
  }
}

/** Waits until the canvas reports a view other than `before`. */
async function turned(page: Page, round: Round, before: View): Promise<View> {
  await expect.poll(async () => { const v = await viewOf(page, round); return v.lon !== before.lon || v.lat !== before.lat; }).toBe(true);
  return viewOf(page, round);
}

/** Waits until a zoom button's step has landed: the zoom the canvas reports is `zoom`. */
async function zoomedTo(page: Page, round: Round, zoom: number): Promise<View> {
  await expect.poll(async () => (await viewOf(page, round)).zoom).toBeCloseTo(zoom, 6);
  return viewOf(page, round);
}

for (const [name, device, touch] of [["a desktop, with a mouse", desktop, false], ["a phone, by touch", phone, true]] as const) {
  test.describe(`the tapped name on ${name}`, () => {
    test.use(device);
    // each test works out which shape is under a few thousand points with the globe's own code, in Node
    test.slow();

    test("turning the globe takes the name away once its country has left the tapped spot", async ({ page }) => {
      const round = await openRandom(page);
      const start = await viewOf(page, round);
      const spot = (await landSpots(page, round, start))[0];
      expect(spot, "land the page leaves uncovered").toBeDefined();
      const tapped = page.getByTestId("tapped");
      await tapAt(page, round, spot.x, spot.y, touch);
      await expect(tapped).toHaveText(shown(round.names, spot.index));

      // a third of the globe across, towards the side with room: far more than the width of the smallest country in view
      const dx = (spot.x < round.size / 2 ? 1 : -1) * Math.round(round.size / 3);
      await dragFrom(page, round, spot, dx, 0, touch);
      const now = await turned(page, round, start);
      const there = pick(round.map, now, spot.x, spot.y);
      expect(there, `the spot shows another shape or the sea after the turn, not ${shown(round.names, spot.index)}`).not.toBe(spot.index);
      await expect(tapped).toBeHidden();

      // tapping another country shows that one, as before; tapping the sea, off the globe, takes it away
      const next = (await landSpots(page, round, now))[0];
      await tapAt(page, round, next.x, next.y, touch);
      await expect(tapped).toHaveText(shown(round.names, next.index));
      await tapAt(page, round, 3, 3, touch);
      await expect(tapped).toBeHidden();
    });

    test("zooming in with + keeps the name while its country is under the spot, and takes it away once another shape or the sea is", async ({ page }) => {
      const round = await openRandom(page);
      const start = await viewOf(page, round);
      expect(start.zoom).toBe(1);
      // The + button zooms about the disc's middle without turning it, through every zoom between its steps: two
      // presses make 2x exactly. Whether a spot's country is under it all the way, at zooms a 64th of the way apart:
      const holds = (s: Spot, from: number, to: number) => Array.from({ length: 65 }, (_, k) => from * (to / from) ** (k / 64)).every((zoom) => pick(round.map, { ...start, zoom }, s.x, s.y) === s.index);
      const spots = await landSpots(page, round, start);
      const leaves = spots.find((s) => holds(s, 1, Math.SQRT2) && pick(round.map, { ...start, zoom: 2 }, s.x, s.y) !== s.index);
      const stays = spots.find((s) => holds(s, 1, 2));
      expect(leaves, "a spot whose country leaves it at 2x").toBeDefined();
      expect(stays, "a spot whose country stays under it at 2x").toBeDefined();
      const tapped = page.getByTestId("tapped");
      const plus = page.getByRole("button", { name: "Zoom in" }), minus = page.getByRole("button", { name: "Zoom out" });
      const press = (button: typeof plus) => (touch ? button.tap() : button.click());

      await tapAt(page, round, leaves!.x, leaves!.y, touch);
      await expect(tapped).toHaveText(shown(round.names, leaves!.index));
      await press(plus);
      await zoomedTo(page, round, Math.SQRT2);
      await expect(tapped).toHaveText(shown(round.names, leaves!.index));
      await press(plus);
      await zoomedTo(page, round, 2);
      await expect(tapped).toBeHidden();

      await press(minus);
      await press(minus);
      await zoomedTo(page, round, 1);
      await tapAt(page, round, stays!.x, stays!.y, touch);
      await expect(tapped).toHaveText(shown(round.names, stays!.index));
      await press(plus);
      await press(plus);
      await zoomedTo(page, round, 2);
      await expect(tapped).toHaveText(shown(round.names, stays!.index));
    });
  });
}

test.describe("the tapped name with a mouse", () => {
  test.use(desktop);
  test.slow();

  test("pointing elsewhere on the country keeps the name; pointing at the sea or another country takes it away", async ({ page }) => {
    const round = await openRandom(page);
    const view = await viewOf(page, round);
    const spots = await landSpots(page, round, view);
    // a country with two spots of its own, and a spot of another country
    const first = spots.find((s) => spots.some((t) => t.index === s.index && Math.hypot(t.x - s.x, t.y - s.y) > 20))!;
    expect(first, "a country with room for two spots").toBeDefined();
    const second = spots.find((t) => t.index === first.index && Math.hypot(t.x - first.x, t.y - first.y) > 20)!;
    const other = spots.find((t) => t.index !== first.index)!;
    expect(other, "a second country").toBeDefined();
    const tapped = page.getByTestId("tapped");
    const to = (s: { x: number; y: number }) => page.mouse.move(round.left + s.x, round.top + s.y);

    await tapAt(page, round, first.x, first.y, false);
    await expect(tapped).toHaveText(shown(round.names, first.index));
    // straight to another spot of the same country: the name stays, and the spot it is held at moves with the mouse
    await to(second);
    await page.waitForTimeout(100);
    await expect(tapped).toHaveText(shown(round.names, first.index));
    // onto another country: the name goes, and does not change to the other one's (that needs a tap)
    await to(other);
    await expect(tapped).toBeHidden();

    // again, and this time off onto the sea past the rim, in the canvas's corner
    await tapAt(page, round, first.x, first.y, false);
    await expect(tapped).toHaveText(shown(round.names, first.index));
    await to({ x: 3, y: round.size - 3 });
    await expect(tapped).toBeHidden();
  });
});

// Peter's phone test, 5 December 2026 (an iPhone 17 Pro in Safari, 402 by 874 points, less Safari's bars): the tapped
// name and the zoom-out button sat over the top edge of the globe. On a phone the zoom buttons are side by side, level
// with the tapped name, and the disc keeps below that line, drawn smaller only on a phone too short for both. On a
// desktop the tapped name has a line of its own over the globe too.
for (const [width, height, touch] of [[375, 667, true], [402, 874, true], [402, 740, true], [320, 568, true], [1920, 1080, false], [1280, 720, false]] as const) {
  test.describe(`on a ${width} by ${height} ${touch ? "phone" : "desktop window"}`, () => {
    test.use(touch ? { ...phone, viewport: { width, height } } : { ...desktop, viewport: { width, height } });
    test.slow();

    test("the tapped name and the zoom buttons keep clear of the globe's disc", async ({ page }) => {
      const round = await openRandom(page);
      const spot = (await landSpots(page, round, await viewOf(page, round)))[0];
      await tapAt(page, round, spot.x, spot.y, touch);
      const tapped = page.getByTestId("tapped");
      await expect(tapped).toHaveText(shown(round.names, spot.index));
      const canvas = (await page.locator("canvas").boundingBox())!;
      const cx = canvas.x + canvas.width / 2, cy = canvas.y + canvas.height / 2, r = canvas.width * 0.475;
      for (const [name, item] of [["the tapped name", tapped], ["Zoom in", page.getByRole("button", { name: "Zoom in" })], ["Zoom out", page.getByRole("button", { name: "Zoom out" })]] as const) {
        const b = (await item.boundingBox())!;
        // the nearest point of the item's box to the disc's middle is outside the disc
        const nx = Math.max(b.x, Math.min(cx, b.x + b.width)), ny = Math.max(b.y, Math.min(cy, b.y + b.height));
        expect(Math.hypot(nx - cx, ny - cy), `${name} clear of the disc`).toBeGreaterThanOrEqual(r);
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width).toBeLessThanOrEqual(width);
      }
      // the globe is still as wide as the phone wherever the screen is tall enough for it under that line
      if (!touch) return;
      if (height >= 667) expect(canvas.width).toBe(width);
      else expect(canvas.width).toBeGreaterThanOrEqual(0.9 * width);
    });
  });
}

// CodeRabbit's review of pull request 53: in a 320 by 360 window the room under the band is under 240 px, and the
// canvas, held at 240 px, ran past the stage's bottom and was cut off. The globe is never clipped: it is drawn in the
// room there is, under the band, which stays where it is.
test.describe("on a 320 by 360 window", () => {
  test.use({ ...phone, viewport: { width: 320, height: 360 } });

  test("the whole globe is inside the stage, under the band", async ({ page }) => {
    await openRandom(page);
    const canvas = (await page.locator("canvas").boundingBox())!;
    const stage = (await page.locator("canvas").evaluate((c) => c.parentElement!.getBoundingClientRect().toJSON())) as { x: number; y: number; width: number; height: number };
    expect(canvas.height).toBeGreaterThan(0);
    expect(canvas.y).toBeGreaterThanOrEqual(stage.y);
    expect(canvas.y + canvas.height).toBeLessThanOrEqual(stage.y + stage.height + 0.5);
    expect(canvas.x).toBeGreaterThanOrEqual(stage.x);
    expect(canvas.x + canvas.width).toBeLessThanOrEqual(stage.x + stage.width + 0.5);
    // the zoom buttons still keep above it
    const zoomOut = (await page.getByRole("button", { name: "Zoom out" }).boundingBox())!;
    expect(zoomOut.y + zoomOut.height).toBeLessThanOrEqual(canvas.y);
  });
});
