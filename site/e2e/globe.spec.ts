// The globe in a real browser, at a phone's size and on a large desktop window, on the real newest map (the one of
// data/index.json whose span ends last): the development page /dev/globe (src/app/dev/globe), which the production build serves only because
// playwright.config.ts sets GLOBEYEAR_DEV_PAGES for its server.
//
// The page records every frame the globe draws in window.__globeFrames ({ ms, names }), so these tests can wait for a
// frame, count the names drawn and time the drawing. Touch and pinch go through Chrome's own input pipeline (the
// DevTools protocol), as a finger's would, so the browser's scrolling and page zoom get their chance to act on them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { devices } from "@playwright/test";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { PALETTES } from "../src/game/palette";

// A phone: Pixel 7, 412 by 839 CSS pixels, 2.625 device pixels each, touch. Its browser type is Chromium, the
// project's own, so only its screen, touch and user agent are taken.
const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["Pixel 7"];
test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

type Frame = { ms: number; names: number };
type RGB = [number, number, number];

const frames = (page: Page) => page.evaluate(() => (window as unknown as { __globeFrames?: Frame[] }).__globeFrames ?? []);
const frameCount = async (page: Page) => (await frames(page)).length;
/** Waits until the globe has drawn a frame after the `before`th. */
async function nextFrame(page: Page, before: number) {
  await page.waitForFunction((n) => ((window as unknown as { __globeFrames?: unknown[] }).__globeFrames?.length ?? 0) > n, before);
}
async function open(page: Page, query = "") {
  const response = await page.goto(`/dev/globe${query}`);
  expect(response?.status()).toBe(200);
  await nextFrame(page, 0);
}
/** The canvas's box on the page, in CSS pixels. */
async function canvasBox(page: Page) {
  const box = await page.locator("canvas").boundingBox();
  if (!box) throw new Error("no canvas");
  return box;
}
/** The canvas's pixels as a short fingerprint (a sum over a grid), to tell two pictures apart. */
const picture = (page: Page) => page.evaluate(() => {
  const c = document.querySelector("canvas")!, d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4 * 7) sum = (sum * 31 + d[i] + 3 * d[i + 1] + 7 * d[i + 2]) % 1_000_000_007;
  return sum;
});
/** The colour at a point of the canvas given as a share of its width and height. */
const pixelAt = (page: Page, fx: number, fy: number) => page.evaluate(([x, y]) => {
  const c = document.querySelector("canvas")!, d = c.getContext("2d")!.getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data;
  return [d[0], d[1], d[2]] as [number, number, number];
}, [fx, fy] as const);
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const distance = (a: RGB, b: RGB) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const pageState = (page: Page) => page.evaluate(() => ({ scrollY: window.scrollY, scale: window.visualViewport?.scale ?? 1 }));
/** The globe's radius on a canvas this wide: the canvas less a 2.5% margin a side (src/components/globe/view.ts). */
const radiusFor = (width: number) => width * 0.475;

/**
 * Drags 300 px across the globe in 60 moves and returns the time each frame took to draw and the time between
 * animation frames meanwhile, as "median, worst" summaries, and a line for the report.
 */
async function timeDrag(page: Page, where: string) {
  const box = await canvasBox(page);
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.evaluate(() => {
    const w = window as unknown as { __gaps: number[]; __stop: boolean };
    w.__gaps = [];
    w.__stop = false;
    let last = performance.now();
    const tick = (t: number) => { w.__gaps.push(t - last); last = t; if (!w.__stop) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  const n = await frameCount(page);
  await page.mouse.move(cx - 150, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 150, cy + 20, { steps: 60 });
  await page.mouse.up();
  await nextFrame(page, n);
  const gaps = await page.evaluate(() => { const w = window as unknown as { __gaps: number[]; __stop: boolean }; w.__stop = true; return w.__gaps.slice(1); });
  const drawn = (await frames(page)).slice(n);
  const stats = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return { median: s[Math.floor(s.length / 2)], worst: s[s.length - 1], count: s.length }; };
  const draw = stats(drawn.map((f) => f.ms)), frame = stats(gaps);
  const report = `${where}, globe radius ${radiusFor(box.width).toFixed(0)} px: drawing median ${draw.median.toFixed(1)} ms, worst ${draw.worst.toFixed(1)} ms over ${draw.count} frames; ` +
    `between animation frames median ${frame.median.toFixed(1)} ms, worst ${frame.worst.toFixed(1)} ms over ${frame.count}; ` +
    `budget (${process.env.CI ? "CI" : "real machine"}): drawing median under ${FRAME_BUDGET.drawMedian} ms, worst under ${FRAME_BUDGET.drawWorst} ms, ` +
    `between frames worst under ${FRAME_BUDGET.gapWorst} ms`;
  test.info().annotations.push({ type: "frame times", description: report });
  console.log(`300 px drag: ${report}`);
  return { draw, frame };
}

/**
 * The frame-time budgets for a 300 px drag, in ms: the drawing time's median and worst, and the worst time between
 * animation frames.
 *
 * On a real machine it is the plan's measure: every frame drawn in under 50 ms (this Mac draws a median of about
 * 14 ms on the phone and 17 ms on the desktop, worst under 25 ms). The time between animation frames is also bounded,
 * more loosely, against a stall (a frame that waits six screen refreshes or more): it rises in steps of a refresh
 * (16.7 ms at 60 Hz), so a drawing time near one refresh already gives gaps of 33 ms, and 50 ms gaps appear when the
 * machine is busy (seen with five test workers at once).
 *
 * In CI (process.env.CI, which GitHub Actions sets) the budget is looser, because GitHub's ubuntu-latest runner has no
 * GPU and draws the canvas in software on two CPUs: the same correct globe took up to 184 ms a frame there (phone)
 * and 107 ms (desktop), so 50 ms would fail it on every run. A limit there is to catch a real regression, not a slow
 * machine. The worst frame may take 400 ms, about twice the worst seen there, so one slow frame on a busy runner does
 * not fail the test but drawing that becomes several times slower, or a frame that stalls, does. The median, steadier
 * than any single frame, must stay under 150 ms, below the phone's worst frame seen there (184 ms), which catches a steady
 * slowdown the worst-frame limit would let through. The gap between animation frames can be no shorter than the
 * drawing it waits for, so it gets the 400 ms drawing limit plus a dozen refreshes (600 ms).
 */
const FRAME_BUDGET = process.env.CI
  ? { drawMedian: 150, drawWorst: 400, gapWorst: 600 }
  : { drawMedian: 50, drawWorst: 50, gapWorst: 100 };

function expectSmooth(draw: { median: number; worst: number }, frame: { worst: number }) {
  expect(draw.median).toBeLessThan(FRAME_BUDGET.drawMedian);
  expect(draw.worst).toBeLessThan(FRAME_BUDGET.drawWorst);
  expect(frame.worst).toBeLessThan(FRAME_BUDGET.gapWorst);
}

/** How many names the first frame drew, recorded for the report. */
async function namesAtStart(page: Page, where: string) {
  const first = (await frames(page))[0];
  const { width } = await canvasBox(page);
  const line = `${first.names} names at the default view (15 E, 20 N), ${where}, canvas ${width} px, globe radius ${radiusFor(width).toFixed(1)} px`;
  test.info().annotations.push({ type: "names drawn", description: line });
  console.log(`names drawn: ${line}`);
  return first.names;
}

test.describe("the globe", () => {
  test("draws the newest map with names, sends no map id or year, and is not blank", async ({ page }) => {
    // the newest map in data/, read the way the page's server reads it
    const index = JSON.parse(readFileSync(join(process.cwd(), "data", "index.json"), "utf8")) as { maps: Array<{ id: string; startYear: number; endYear: number }> };
    const newest = index.maps.reduce((a, b) => (b.endYear > a.endYear || (b.endYear === a.endYear && b.startYear > a.startYear) ? b : a));
    const play = JSON.parse(readFileSync(join(process.cwd(), "data", "maps", `${newest.id}.play.json`), "utf8"));

    const response = await page.goto("/dev/globe");
    expect(response?.status()).toBe(200);
    const html = await response!.text();
    expect(html).not.toMatch(/m[0-9a-f]{12}/);
    expect(html).not.toMatch(/startYear|endYear|"clues"/);
    await nextFrame(page, 0);
    await expect(page.getByText(`The newest map: ${play.objects.w.geometries.length} shapes`)).toBeVisible();

    // some pixel of the canvas differs from the page's background
    const background = await page.evaluate(() => getComputedStyle(document.querySelector("canvas")!.closest("section")!.parentElement!).backgroundColor);
    const bg = background.match(/\d+/g)!.slice(0, 3).map(Number) as RGB;
    const differs = await page.evaluate((b) => {
      const c = document.querySelector("canvas")!, d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] === 255 && Math.hypot(d[i] - b[0], d[i + 1] - b[1], d[i + 2] - b[2]) > 10) n++;
      return n / (d.length / 4);
    }, bg);
    expect(differs).toBeGreaterThan(0.5);   // most of the square canvas is the disc

    // the globe fills the page's width on a phone, and its names are counted for the report
    expect((await canvasBox(page)).width).toBe(412);
    expect(await namesAtStart(page, "Pixel 7")).toBeGreaterThan(10);
  });

  test("dragging 100 px with the mouse or a finger turns the globe and never scrolls the page", async ({ page }) => {
    await open(page);
    const box = await canvasBox(page);
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)).toBe(true);   // the page could scroll

    let before = await picture(page), n = await frameCount(page);
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 100, cy, { steps: 10 });
    await page.mouse.up();
    await nextFrame(page, n);
    expect(await picture(page)).not.toBe(before);
    expect(await pageState(page)).toEqual({ scrollY: 0, scale: 1 });

    // a finger dragging up the globe: a page that let it through would scroll down
    const cdp = await page.context().newCDPSession(page);
    before = await picture(page);
    n = await frameCount(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: cx, y: cy + 50 }] });
    for (let i = 1; i <= 10; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: cx, y: cy + 50 - 10 * i }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await nextFrame(page, n);
    expect(await picture(page)).not.toBe(before);
    expect(await pageState(page)).toEqual({ scrollY: 0, scale: 1 });
  });

  test("a pinch or ctrl+wheel on the globe zooms the globe, never the page", async ({ page }) => {
    await open(page);
    const box = await canvasBox(page);
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);

    let before = await picture(page), n = await frameCount(page);
    await cdp.send("Input.synthesizePinchGesture", { x: cx, y: cy, scaleFactor: 2, relativeSpeed: 600, gestureSourceType: "touch" });
    await nextFrame(page, n);
    expect(await picture(page)).not.toBe(before);   // the globe zoomed in
    expect(await pageState(page)).toEqual({ scrollY: 0, scale: 1 });

    // a trackpad pinch arrives as a wheel with ctrl held; out, then on past the globe's own limit of 1
    before = await picture(page);
    n = await frameCount(page);
    await page.mouse.move(cx, cy);
    await page.keyboard.down("Control");
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 200);
    await page.keyboard.up("Control");
    await nextFrame(page, n);
    expect(await picture(page)).not.toBe(before);   // the globe zoomed back out
    expect(await pageState(page)).toEqual({ scrollY: 0, scale: 1 });
    // a plain wheel over the globe at its smallest does not scroll the page either
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, 300);
    await page.waitForTimeout(200);
    expect(await pageState(page)).toEqual({ scrollY: 0, scale: 1 });
  });

  test("the round-view guard: centred exactly on 0, 0 the middle of the disc is sea, as it should be", async ({ page }) => {
    await open(page, "?lon=0&lat=0");
    const [r, g, b] = await pixelAt(page, 0.5, 0.5);
    const ink = PALETTES.light;
    const sea = distance([r, g, b], hex(ink.sea));
    // the shading lightens the middle a little, so the colour is the sea's give or take that, and nearer the sea than
    // to any land colour
    expect(sea).toBeLessThan(25);
    for (const land of [...ink.land, ink.neutral]) expect(distance([r, g, b], hex(land))).toBeGreaterThan(sea);
  });

  test(`a 300 px drag keeps every frame under ${FRAME_BUDGET.drawWorst} ms`, async ({ page }) => {
    await open(page);
    const { draw, frame } = await timeDrag(page, "Pixel 7");
    expect(draw.count).toBeGreaterThan(20);
    expectSmooth(draw, frame);
  });

  test("a tap names the country under it", async ({ page }) => {
    await open(page, "?lon=20&lat=10");   // the middle of the disc is in Chad
    const box = await canvasBox(page);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByRole("status")).toHaveText("Chad");
    await page.mouse.click(box.x + 2, box.y + 2);   // a corner of the canvas, off the disc
    await expect(page.getByRole("status")).toHaveText("The sea.");
  });

  test("the globe takes the theme: the device's dark setting draws the dark palette, and the theme button's choice is kept after a reload", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await open(page, "?lon=0&lat=0");   // the middle of the disc is sea
    // the shading lightens the middle a little, so the colour is the sea's give or take that
    await expect.poll(async () => distance(await pixelAt(page, 0.5, 0.5), hex(PALETTES.dark.sea))).toBeLessThan(25);
    expect(distance(await pixelAt(page, 0.5, 0.5), hex(PALETTES.light.sea))).toBeGreaterThan(100);
    const button = page.getByRole("button", { name: "Dark theme", exact: true });
    await expect(button).toHaveAttribute("aria-pressed", "true");
    const n = await frameCount(page);
    await button.click();
    await nextFrame(page, n);
    await expect.poll(async () => distance(await pixelAt(page, 0.5, 0.5), hex(PALETTES.light.sea))).toBeLessThan(25);
    expect(await page.evaluate(() => localStorage.getItem("gy_theme"))).toBe("light");

    await page.reload();
    await nextFrame(page, 0);
    await expect(page.getByRole("button", { name: "Dark theme", exact: true })).toHaveAttribute("aria-pressed", "false");
    await expect.poll(async () => distance(await pixelAt(page, 0.5, 0.5), hex(PALETTES.light.sea))).toBeLessThan(25);
  });

  test("taking the globe off the page stops its drawing and removes its listeners and observer", async ({ page }) => {
    // count the window's resize listeners and the live resize observers, from before the page's own scripts run
    await page.addInitScript(() => {
      const w = window as unknown as { __resize: number; __observers: number };
      w.__resize = 0;
      w.__observers = 0;
      const add = window.addEventListener.bind(window), remove = window.removeEventListener.bind(window);
      const live = new Set<unknown>();
      window.addEventListener = ((type: string, fn: EventListenerOrEventListenerObject, o?: AddEventListenerOptions | boolean) => {
        if (type === "resize" && !live.has(fn)) { live.add(fn); w.__resize++; }
        return add(type, fn, o);
      }) as typeof window.addEventListener;
      window.removeEventListener = ((type: string, fn: EventListenerOrEventListenerObject, o?: EventListenerOptions | boolean) => {
        if (type === "resize" && live.delete(fn)) w.__resize--;
        return remove(type, fn, o);
      }) as typeof window.removeEventListener;
      // an observer counts once, from its first observe to its disconnect, however many elements it watches (the
      // globe's watches its box and the room below --globe-top)
      const Original = window.ResizeObserver;
      const observing = new WeakSet<ResizeObserver>();
      window.ResizeObserver = class extends Original {
        observe(target: Element, options?: ResizeObserverOptions) {
          if (!observing.has(this)) { observing.add(this); w.__observers++; }
          super.observe(target, options);
        }
        disconnect() {
          if (observing.delete(this)) w.__observers--;
          super.disconnect();
        }
      };
    });
    await open(page);
    const counts = () => page.evaluate(() => { const w = window as unknown as { __resize: number; __observers: number }; return { resize: w.__resize, observers: w.__observers }; });
    const shown = await counts();
    await page.getByRole("button", { name: "Hide the globe" }).click();
    await expect(page.locator("canvas")).toHaveCount(0);
    const hidden = await counts();
    expect(shown.resize - hidden.resize).toBe(1);
    expect(shown.observers - hidden.observers).toBe(1);
    const n = await frameCount(page);
    await page.waitForTimeout(300);
    expect(await frameCount(page)).toBe(n);   // nothing draws once it is gone

    await page.getByRole("button", { name: "Show the globe" }).click();
    await nextFrame(page, n);
    expect(await counts()).toEqual(shown);
    await page.getByRole("button", { name: "Hide the globe" }).click();
    expect(await counts()).toEqual(hidden);
  });
});

// Peter, 2 December 2026: on a desktop the globe is as big as MapTap's, filling the window's height. A bigger globe
// shows more names at the prototype's sizes and draws more pixels; it must stay as quick to turn.
test.describe("the globe on a desktop, 1920 by 1080", () => {
  test.use({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, userAgent: devices["Desktop Chrome"].userAgent });

  test(`fills the window's height, draws more names, and a 300 px drag keeps every frame under ${FRAME_BUDGET.drawWorst} ms`, async ({ page }) => {
    await open(page);
    const box = await canvasBox(page);
    expect(box.height).toBe(1080);
    expect(box.y).toBe(0);
    expect(await namesAtStart(page, "desktop 1920 by 1080")).toBeGreaterThan(10);
    const { draw, frame } = await timeDrag(page, "desktop 1920 by 1080");
    expect(draw.count).toBeGreaterThan(20);
    expectSmooth(draw, frame);
    expect(await pageState(page)).toEqual({ scrollY: 0, scale: 1 });
  });
});
