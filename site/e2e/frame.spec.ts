// Framing (src/server/security-headers.ts, FRAME_ANCESTORS): Peter's own site, https://petergabor.com and
// https://www.petergabor.com, may show the game in an <iframe>, and every other site's frame is refused.
//
// The parent pages are not fetched: Playwright answers their addresses itself (page.route) with a page that holds one
// <iframe> of the server under test, so the browser sees a real https parent on petergabor.com framing the site.
// Chrome's Local Network Access check would otherwise stop a public page from framing a server on 127.0.0.1 before
// the policy is even read, so it is turned off for this file only; a deployed site is not on a local address.
//
// These play the one-map daily (FIVE_MAP_FROM=off, playwright.config.ts); e2e/frame-five-map.spec.ts plays the
// five-map daily in a frame, which needs the partitioned player cookie (site/README.md, "Shown in a frame").
import type { FrameLocator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/**
 * A year inside the era of the map on screen: the frame shows the home page, the All eras daily, each map of its own era.
 * The slider's first place is the era's first year (a BC year is a negative place, written "200 BC").
 */
async function yearOnScreen(game: FrameLocator): Promise<string> {
  const min = Number(await game.getByRole("slider", { name: "Year" }).getAttribute("min"));
  return min < 0 ? `${-min} BC` : String(min);
}

test.use({ launchOptions: { args: ["--disable-features=LocalNetworkAccessChecks"] } });

/** Opens `parent` as a page whose only content is an <iframe> of the server under test, and returns that frame. */
async function framedBy(page: Page, parent: string, baseURL: string) {
  await page.route(parent, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><title>Parent</title><iframe id="game" src="${baseURL}/" width="1000" height="640"></iframe>`,
    }),
  );
  await page.goto(parent);
  return page.frameLocator("#game");
}

for (const parent of ["https://petergabor.com/", "https://www.petergabor.com/"]) {
  test(`${parent} may show the game in a frame, and a round plays there`, async ({ page, baseURL }) => {
    const game = await framedBy(page, parent, baseURL!);
    // Storage is kept apart per top-level site, so How to play opens as on a first visit
    const help = game.getByRole("dialog", { name: "How to play" });
    await help.getByRole("button", { name: "Close" }).click();
    await game.getByRole("textbox", { name: "Year" }).fill(await yearOnScreen(game));
    await game.getByRole("button", { name: "Guess" }).click();
    await expect(game.getByRole("region", { name: "Your result" })).toContainText("/ 100");
  });
}

for (const parent of ["https://elsewhere.example/", "https://petergabor.com.elsewhere.example/", "https://sub.petergabor.com/"]) {
  test(`${parent} may not frame the game: the browser refuses it under frame-ancestors`, async ({ page, baseURL }) => {
    const refused = page.waitForEvent("console", (message) => /frame-ancestors/.test(message.text()));
    const game = await framedBy(page, parent, baseURL!);
    expect((await refused).text()).toContain("frame-ancestors 'self' https://petergabor.com https://www.petergabor.com");
    await expect(game.getByRole("textbox", { name: "Year" })).toHaveCount(0);
  });
}
