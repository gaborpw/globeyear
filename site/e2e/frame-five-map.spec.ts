// The five-map daily in a frame on petergabor.com (site/README.md, "Shown in a frame on petergabor.com"). Its rounds
// belong to the player the cookie names, so it plays there only because the player cookie is SameSite=None and
// Partitioned (src/server/player.ts): the browser keeps it in the frame, under the top-level site petergabor.com.
//
// Runs in the five-map project (playwright.config.ts), against the server whose FIVE_MAP_FROM is today. The parent
// page is answered by Playwright, as in e2e/frame.spec.ts, and Chrome's Local Network Access check is off for the
// same reason: a public page may not otherwise frame a server on 127.0.0.1.
import type { FrameLocator } from "@playwright/test";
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

const PARENT = "https://petergabor.com/";

test("the five-map daily plays in a frame on petergabor.com, with a player cookie kept for that site alone", async ({ page, context, baseURL }) => {
  await page.route(PARENT, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><title>Parent</title><iframe id="game" src="${baseURL}/" width="1000" height="640"></iframe>`,
    }),
  );
  await page.goto(PARENT);
  const game = page.frameLocator("#game");
  await game.getByRole("dialog", { name: "How to play" }).getByRole("button", { name: "Close" }).click();

  const reveal = game.getByRole("region", { name: "Your result" });
  for (const k of [1, 2]) {
    await game.getByRole("textbox", { name: "Year" }).fill(await yearOnScreen(game));
    await game.getByRole("button", { name: "Guess" }).click();
    await expect(reveal).toContainText("/ 100");
    await reveal.getByRole("button", { name: `Next map (${k + 1} of 5)`, exact: true }).click();
    await expect(game.getByTestId("day-progress")).toHaveText(`Map ${k + 1} of 5`);
  }

  // One player cookie, partitioned under petergabor.com: a visit to the site itself would not see it.
  const cookies = await context.cookies(baseURL!);
  expect(cookies.map((c) => c.name)).toEqual(["__Host-gy_anon"]);
  expect(cookies[0]).toMatchObject({ sameSite: "None", secure: true, httpOnly: true, partitionKey: "https://petergabor.com" });

  // A reload of the frame comes back to map 3: the day is this player's, kept by the cookie.
  await page.reload();
  await expect(game.getByRole("textbox", { name: "Year" })).toHaveValue("");
  await expect(game.getByTestId("day-progress")).toHaveText("Map 3 of 5");
});
