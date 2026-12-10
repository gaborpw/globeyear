// The globe's zoom buttons in a real browser (Peter's request, 2 December 2026): a + and a − over the globe that zoom it
// a step at a time through the same zoom as a pinch and the wheel, from 1x to 4x, each disabled at its limit, and the
// + and − keys. On the round (/), played through the real API with the real maps, at a phone's size (Pixel 7), on a
// 1920 by 1080 desktop window and on a 1280 by 720 laptop one; and on the development page /dev/globe, which names
// whatever a tap lands on, the sea included, so a press that reached the globe would show there.
//
// Only three tests open a round, one per screen size, and each does all it can there. When this was written every
// test's player came from the same address, and the server took 60 new puzzles a minute from one address
// (src/server/ratelimit.ts; 300 since 10 December 2026): the other browser tests used 52 of them in a run on 2
// December 2026. Each test now has an address of its own (e2e/fixtures.ts). The rest use the development page, which
// asks the API for nothing.
//
// The globe writes its zoom on its canvas (data-zoom) for these tests. Touch and pinch go through Chrome's own input
// pipeline (the DevTools protocol), as a finger's would, so the browser's scrolling and page zoom get their chance to
// act on them.
import { devices } from "@playwright/test";
import type { Locator, Page, Response } from "@playwright/test";
import { expect, test } from "./fixtures";

const pixel7 = (({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch }) => ({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch }))(devices["Pixel 7"]);
const desktop = { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, userAgent: devices["Desktop Chrome"].userAgent };
const laptop = { ...desktop, viewport: { width: 1280, height: 720 } };

const isPuzzle = (r: Response) => /\/api\/(daily|random)(\?|$)/.test(r.url());
const isGuess = (r: Response) => r.url().endsWith("/api/guess");

/** Waits until the globe's canvas has a picture: most of its pixels are drawn. */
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

/** Opens a round on its first visit: How to play is closed, and the round is ready for a guess. */
async function openRound(page: Page, path: "/" | "/random" = "/") {
  const puzzle = page.waitForResponse(isPuzzle);
  expect((await page.goto(path))?.status()).toBe(200);
  const dialog = page.getByRole("dialog", { name: "How to play" });
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await puzzle;
  await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
  await globeDrawn(page);
}

/** Types a year and presses Guess; the reveal shows. */
async function guess(page: Page, year: string) {
  await page.getByRole("textbox", { name: "Year" }).fill(year);
  const answer = page.waitForResponse(isGuess);
  await page.getByRole("button", { name: "Guess" }).click();
  expect((await answer).status()).toBe(200);
  await expect(page.getByRole("region", { name: "Your result" })).toBeVisible();
}

/** Opens the development page and waits for the globe's first frame. */
async function openDevGlobe(page: Page, query = "") {
  expect((await page.goto(`/dev/globe${query}`))?.status()).toBe(200);
  await page.waitForFunction(() => ((window as unknown as { __globeFrames?: unknown[] }).__globeFrames?.length ?? 0) > 0);
}

const zoomIn = (page: Page) => page.getByRole("button", { name: "Zoom in" });
const zoomOut = (page: Page) => page.getByRole("button", { name: "Zoom out" });

/** The zoom the globe reports on its canvas. */
const zoomOf = async (page: Page) => Number(await page.locator("canvas").getAttribute("data-zoom"));

/** Waits until the zoom has stopped moving (a step takes about 200 ms) and returns it. */
async function settledZoom(page: Page): Promise<number> {
  let last = NaN;
  await expect.poll(async () => {
    const now = await zoomOf(page);
    const still = now === last;
    last = now;
    return still;
  }, { intervals: [150] }).toBe(true);
  return last;
}

/** Presses a button as the device would: a tap on a touch screen, a click with a mouse. */
const press = (button: Locator, touch: boolean) => (touch ? button.tap() : button.click());

/** Presses `button` until it is disabled, letting each step finish, and returns how many presses that took. */
async function pressToLimit(page: Page, button: Locator, touch: boolean): Promise<number> {
  let presses = 0;
  while (await button.isEnabled()) {
    expect(presses, "the button is still enabled after 10 presses").toBeLessThan(10);
    await press(button, touch);
    presses++;
    await settledZoom(page);
  }
  return presses;
}

/** The canvas's pixels as a short fingerprint (a sum over a grid), to tell two pictures apart. */
const picture = (page: Page) => page.evaluate(() => {
  const c = document.querySelector("canvas")!, d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4 * 7) sum = (sum * 31 + d[i] + 3 * d[i + 1] + 7 * d[i + 2]) % 1_000_000_007;
  return sum;
});

const pageState = (page: Page) => page.evaluate(() => ({ scrollY: window.scrollY, scale: window.visualViewport?.scale ?? 1 }));

/** The middle of the canvas, in the page's CSS pixels. */
async function canvasMiddle(page: Page) {
  const c = (await page.locator("canvas").boundingBox())!;
  return { x: c.x + c.width / 2, y: c.y + c.height / 2 };
}


/**
 * On the round: one press of + zooms the globe one step and changes the picture; + then takes it to exactly 4x and is
 * disabled, and − back to exactly 1x and is disabled. A press never names a country, and the page never scrolls or zooms.
 */
async function stepInAndOut(page: Page, touch: boolean) {
  const plus = zoomIn(page), minus = zoomOut(page);
  await expect(plus).toHaveText("+");
  await expect(minus).toHaveText("−");
  expect(await zoomOf(page)).toBe(1);
  await expect(minus).toBeDisabled();
  await expect(plus).toBeEnabled();

  const before = await picture(page);
  await press(plus, touch);
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(1);
  expect(await settledZoom(page)).toBeCloseTo(Math.SQRT2, 9);
  expect(await picture(page)).not.toBe(before);
  await expect(minus).toBeEnabled();

  // four presses in all from 1x to 4x, and four back
  expect(1 + (await pressToLimit(page, plus, touch))).toBe(4);
  expect(await zoomOf(page)).toBe(4);
  await expect(plus).toBeDisabled();
  expect(await pressToLimit(page, minus, touch)).toBe(4);
  expect(await zoomOf(page)).toBe(1);
  await expect(minus).toBeDisabled();
  await expect(plus).toBeEnabled();

  await expect(page.getByTestId("tapped")).toHaveCount(0);
  expect(await pageState(page)).toEqual({ scrollY: 0, scale: 1 });
}

/**
 * The buttons are at least 44 px each way, wholly on the screen, clear of the reveal's box when there is one, and
 * nothing is laid over them: the element at the middle of each is the button itself.
 */
async function expectClear(page: Page, reveal: Locator | null) {
  const screen = page.viewportSize()!;
  const covers = reveal ? await reveal.boundingBox() : null;
  for (const button of [zoomIn(page), zoomOut(page)]) {
    await expect(button).toBeVisible();
    const b = (await button.boundingBox())!;
    expect(b.width).toBeGreaterThanOrEqual(44);
    expect(b.height).toBeGreaterThanOrEqual(44);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(screen.width);
    expect(b.y + b.height).toBeLessThanOrEqual(screen.height);
    if (covers) {
      const apart = b.x + b.width <= covers.x || covers.x + covers.width <= b.x || b.y + b.height <= covers.y || covers.y + covers.height <= b.y;
      expect(apart, `the button at ${JSON.stringify(b)} overlaps the reveal at ${JSON.stringify(covers)}`).toBe(true);
    }
    expect(await button.evaluate((el) => {
      const r = el.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !!top && el.contains(top);
    })).toBe(true);
  }
}

/**
 * Guesses, then checks the buttons against the reveal, open and folded, and that they still zoom the globe with the
 * reveal over it.
 */
async function guessAndCheckPlace(page: Page, touch: boolean) {
  await expectClear(page, null);
  await guess(page, "1950");
  const reveal = page.getByRole("region", { name: "Your result" });
  await expectClear(page, reveal);
  await reveal.getByRole("button", { name: "Hide" }).click();
  await expect(reveal.getByRole("button", { name: "Show" })).toBeVisible();
  await expectClear(page, reveal);
  await reveal.getByRole("button", { name: "Show" }).click();
  await expect(reveal.getByRole("button", { name: "Hide" })).toBeVisible();
  const before = await zoomOf(page);
  await press(zoomIn(page), touch);
  expect(await settledZoom(page)).toBeGreaterThan(before);
  expect(await pageState(page)).toEqual({ scrollY: 0, scale: 1 });
}

/**
 * The + and = keys zoom in and the - keys out wherever the focus is on the page, but not while typing in the year box,
 * nor in the slider or the colours menu. Starts and ends at 1x.
 */
async function keys(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("+");
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(1);
  expect(await settledZoom(page)).toBeCloseTo(Math.SQRT2, 9);
  await page.keyboard.press("=");
  expect(await settledZoom(page)).toBe(2);
  await page.keyboard.press("-");
  expect(await settledZoom(page)).toBeCloseTo(Math.SQRT2, 9);
  // the minus sign itself (U+2212), which some keyboards type; no key on the test's keyboard makes it
  await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "−", bubbles: true, cancelable: true })));
  expect(await settledZoom(page)).toBe(1);

  // typed into the year box, the keys are the box's own
  const box = page.getByRole("textbox", { name: "Year" });
  await box.fill("");
  await box.press("+");
  await box.press("=");
  await box.press("-");
  await expect(box).toHaveValue("+=-");
  // and in the slider and the colours menu
  await page.getByRole("slider", { name: "Year" }).press("+");
  await page.getByLabel("Colours").press("+");
  await page.waitForTimeout(400);
  expect(await zoomOf(page)).toBe(1);

  // once the field lets go of the focus, the keys zoom the globe again
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("+");
  expect(await settledZoom(page)).toBeCloseTo(Math.SQRT2, 9);
  await page.keyboard.press("-");
  expect(await settledZoom(page)).toBe(1);
}

test.describe("the zoom buttons on a phone (Pixel 7)", () => {
  test.use(pixel7);

  test("on the round, + and − step between exactly 1x and 4x, each disabled at its limit, and the reveal never covers them", async ({ page }) => {
    await openRound(page);
    await stepInAndOut(page, true);
    await guessAndCheckPlace(page, true);
  });
});

test.describe("the zoom buttons on a desktop, 1920 by 1080", () => {
  test.use(desktop);

  test("on the round, + and − step between exactly 1x and 4x, the keys zoom except in a field, and the reveal never covers the buttons", async ({ page }) => {
    await openRound(page);
    await stepInAndOut(page, false);
    await keys(page);
    await guessAndCheckPlace(page, false);
  });
});

test.describe("the zoom buttons on a laptop, 1280 by 720", () => {
  test.use(laptop);

  test("on the round, the reveal never covers them", async ({ page }) => {
    await openRound(page);
    await guessAndCheckPlace(page, false);
  });
});

test.describe("the zoom buttons on the development page, on a phone", () => {
  test.use(pixel7);

  test("a pinch to the limit disables +, − then steps back and enables it, and a pinch out disables −", async ({ page }) => {
    await openDevGlobe(page);
    const cdp = await page.context().newCDPSession(page);
    const { x, y } = await canvasMiddle(page);
    await cdp.send("Input.synthesizePinchGesture", { x, y, scaleFactor: 6, relativeSpeed: 800, gestureSourceType: "touch" });
    await expect.poll(() => zoomOf(page)).toBe(4);
    await expect(zoomIn(page)).toBeDisabled();
    await expect(zoomOut(page)).toBeEnabled();

    await zoomOut(page).tap();
    expect(await settledZoom(page)).toBeCloseTo(4 / Math.SQRT2, 9);
    await expect(zoomIn(page)).toBeEnabled();

    // out in halves: one pinch to 0.15 did not zoom at all, as Chrome starts a pinch in with the fingers further apart
    // the smaller its scale, here (it seems) off the globe
    for (let i = 0; i < 3 && (await zoomOf(page)) > 1; i++) {
      await cdp.send("Input.synthesizePinchGesture", { x, y, scaleFactor: 0.5, relativeSpeed: 800, gestureSourceType: "touch" });
    }
    await expect.poll(() => zoomOf(page)).toBe(1);
    await expect(zoomOut(page)).toBeDisabled();
    await expect(zoomIn(page)).toBeEnabled();
    expect(await pageState(page)).toEqual({ scrollY: 0, scale: 1 });
  });

  test("a press on a button is never a tap or a drag on the globe", async ({ page }) => {
    await openDevGlobe(page);
    const status = page.getByRole("status");
    await expect(status).toHaveText("Tap a country to see its name.");
    await zoomIn(page).tap();
    expect(await settledZoom(page)).toBeCloseTo(Math.SQRT2, 9);
    await zoomOut(page).tap();
    expect(await settledZoom(page)).toBe(1);
    await zoomIn(page).click();
    expect(await settledZoom(page)).toBeCloseTo(Math.SQRT2, 9);
    await expect(status).toHaveText("Tap a country to see its name.");

    // a press that starts on a button and slides over the globe neither turns it nor zooms it
    const before = await picture(page);
    const b = (await zoomIn(page).boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x - 150, b.y - 150, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    expect(await picture(page)).toBe(before);
    expect(await zoomOf(page)).toBeCloseTo(Math.SQRT2, 9);
    await expect(status).toHaveText("Tap a country to see its name.");
    expect(await pageState(page)).toEqual({ scrollY: 0, scale: 1 });
  });

  // Which names show at which zoom is the labels' own work (test/labels.test.ts: a name too small at 1x is drawn at
  // 4x). Here: a button's zoom lays them out again like any other zoom. Fewer names show at 2x on a phone, as only the
  // middle of the globe is then on the screen, and back at 1x at least as many as before: since 4 December 2026 a name
  // shown keeps its room (labels.ts, LABEL.keep), so names set while zoomed in may stay when zooming back out.
  test("the names are laid out again at each zoom the buttons reach", async ({ page }) => {
    await openDevGlobe(page, "?lon=10&lat=50");   // over Europe, full of small countries
    const lastNames = () => page.evaluate(() => (window as unknown as { __globeFrames: Array<{ names: number }> }).__globeFrames.at(-1)!.names);
    const atOne = await lastNames();
    // two quick taps make two whole steps
    await zoomIn(page).tap();
    await zoomIn(page).tap();
    expect(await settledZoom(page)).toBe(2);
    await page.waitForTimeout(100);
    const atTwo = await lastNames();
    await zoomOut(page).tap();
    await zoomOut(page).tap();
    expect(await settledZoom(page)).toBe(1);
    await page.waitForTimeout(100);
    const back = await lastNames();
    test.info().annotations.push({ type: "names drawn", description: `over Europe on a Pixel 7: ${atOne} at 1x, ${atTwo} at 2x, ${back} back at 1x` });
    expect(atTwo).not.toBe(atOne);
    expect(back).toBeGreaterThanOrEqual(atOne);
  });

  // CodeRabbit's review of pull request 17: d3-zoom interrupts a transition when a pinch starts, but not on its later
  // moves, so a + pressed during a pinch went on to its target and overwrote the pinch at each tick. The fingers are
  // the page's own touch events, as Chrome's input pipeline cannot press a button in the middle of a pinch.
  test("a pinch that goes on after a press of + is not overridden by the button's step", async ({ page }) => {
    await openDevGlobe(page);
    const { pinched, stepped } = await page.evaluate(async () => {
      const canvas = document.querySelector("canvas")!;
      const plus = document.querySelector<HTMLButtonElement>('button[aria-label="Zoom in"]')!;
      const r = canvas.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      const zoom = () => Number(canvas.dataset.zoom);
      // two fingers `gap` pixels either side of the middle
      const fingers = (gap: number) => [1, -1].map((side, i) => new Touch({ identifier: i + 1, target: canvas, clientX: x + side * gap, clientY: y }));
      const send = (type: string, gap: number) => {
        const list = fingers(gap), down = type === "touchend" ? [] : list;
        canvas.dispatchEvent(new TouchEvent(type, { touches: down, targetTouches: down, changedTouches: list, bubbles: true, cancelable: true }));
      };
      send("touchstart", 50);
      send("touchmove", 100);   // fingers twice as far apart: 2x
      const pinched = zoom();
      plus.click();             // a step towards 2.83x
      // the step's first tick, then the pinch goes on, closing the fingers well past where it began
      while (zoom() === pinched) await new Promise(requestAnimationFrame);
      const stepped = zoom();
      send("touchmove", 50);
      send("touchmove", 25);
      send("touchend", 25);
      return { pinched, stepped };
    });
    expect(pinched).toBeCloseTo(2, 9);
    expect(stepped).toBeGreaterThan(2);
    expect(stepped).toBeLessThan(2 * Math.SQRT2);
    expect(await settledZoom(page)).toBe(1);
    await expect(zoomOut(page)).toBeDisabled();
    await expect(zoomIn(page)).toBeEnabled();
  });
});

test.describe("the zoom buttons on the development page, on a desktop", () => {
  test.use(desktop);

  test("ctrl+wheel to the limit disables +, − then steps back and enables it, and a wheel over the buttons zooms the globe", async ({ page }) => {
    await openDevGlobe(page);
    const { x, y } = await canvasMiddle(page);
    await page.mouse.move(x, y);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -500);
    await page.keyboard.up("Control");
    await expect.poll(() => zoomOf(page)).toBe(4);
    await expect(zoomIn(page)).toBeDisabled();

    await zoomOut(page).click();
    expect(await settledZoom(page)).toBeCloseTo(4 / Math.SQRT2, 9);
    await expect(zoomIn(page)).toBeEnabled();

    // a trackpad pinch (ctrl+wheel) with the pointer resting on a button zooms the globe, not the page
    await zoomOut(page).hover();
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, 500);
    await page.keyboard.up("Control");
    await expect.poll(() => zoomOf(page)).toBe(1);
    await expect(zoomOut(page)).toBeDisabled();
    expect(await pageState(page)).toEqual({ scrollY: 0, scale: 1 });
  });

  // CodeRabbit's review of pull request 17: d3-zoom interrupts a transition only at the first event of a wheel gesture
  // (one with no wheel event in the last 150 ms), so a + pressed in the middle of a scroll went on to its target and
  // overwrote the scroll at each tick. The events are sent from the page, to keep them all within those 150 ms.
  test("a wheel that goes on after a press of + is not overridden by the button's step", async ({ page }) => {
    await openDevGlobe(page);
    // A scroll in by 2^0.2, a press of + (a step towards 2^0.7), and the scroll going on out by 2^-0.5 at each event,
    // back to 1x however far the step got. First with the scroll going on before the step's first tick, all in one go;
    // then with it going on once the step is under way. The page's timers can run late (a 30 ms wait took 85 ms here),
    // so nothing waits on one between the first wheel event and the last.
    const scroll = (underWay: boolean) => page.evaluate(async (underWay) => {
      const canvas = document.querySelector("canvas")!;
      const plus = document.querySelector<HTMLButtonElement>('button[aria-label="Zoom in"]')!;
      const r = canvas.getBoundingClientRect();
      const wheel = (deltaY: number) => canvas.dispatchEvent(new WheelEvent("wheel", { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, deltaY, bubbles: true, cancelable: true }));
      const zoom = () => Number(canvas.dataset.zoom);
      const start = performance.now();
      wheel(-100);
      const scrolled = zoom();
      plus.click();
      // the step's first tick: the zoom moves on from where the scroll left it
      while (underWay && zoom() === scrolled) await new Promise(requestAnimationFrame);
      const stepped = zoom();
      for (let i = 0; i < 4; i++) wheel(250);
      return { scrolled, stepped, ms: performance.now() - start };
    }, underWay);

    const before = await scroll(false);
    expect(before.scrolled).toBeCloseTo(2 ** 0.2, 9);
    expect(await settledZoom(page)).toBe(1);
    await expect(zoomOut(page)).toBeDisabled();
    await expect(zoomIn(page)).toBeEnabled();

    const during = await scroll(true);
    test.info().annotations.push({ type: "step under way", description: `at ${during.stepped} when the scroll went on, ${Math.round(during.ms)} ms after it began (d3-zoom's wheel gesture lasts 150 ms)` });
    expect(during.stepped).toBeGreaterThan(during.scrolled);
    expect(during.stepped).toBeLessThan(2 ** 0.7);
    expect(await settledZoom(page)).toBe(1);
    await expect(zoomOut(page)).toBeDisabled();
    await expect(zoomIn(page)).toBeEnabled();
  });
});
