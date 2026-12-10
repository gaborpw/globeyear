// The five-map daily switched off (docs/five-map-daily.md, section 3): with FIVE_MAP_FROM=off, as on the server every
// spec but e2e/five-map.spec.ts runs against (playwright.config.ts), the day is one map and the page plays it exactly as
// before. The page asks GET /api/day, reads one map, and plays the daily through GET /api/daily as it always has: no
// "Map 1 of 5", no "Next map", Share on the reveal, and the one-map texts in How to play and the Stats sheet.
import { expect, test } from "./fixtures";

test("with FIVE_MAP_FROM off the daily is one map, played as before", async ({ page }) => {
  const day = page.waitForResponse((r) => /\/api\/day\?/.test(r.url()));
  const daily = page.waitForResponse((r) => /\/api\/daily\?/.test(r.url()));
  await page.goto("/era/modern");
  expect((await (await day).json()).maps).toBe(1);
  expect((await daily).status()).toBe(200);
  const help = page.getByRole("dialog", { name: "How to play" });
  await expect(help.getByText("Guess the year of the map from its borders. One guess, scored out of 100.", { exact: true })).toBeVisible();
  await expect(help.getByText(/Five maps a day/)).toHaveCount(0);
  await help.getByRole("button", { name: "Close" }).click();

  await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
  // with older eras in the data, the line starts with the era's name and years ("Modern (1945–2025) · ")
  await expect(page.getByTestId("era-line")).toHaveText(/(^|· )Daily #[0-9]+$/);
  await expect(page.getByTestId("day-progress")).toHaveCount(0);

  await page.getByRole("textbox", { name: "Year" }).fill("1990");
  await page.getByRole("button", { name: "Guess" }).click();
  const reveal = page.getByRole("region", { name: "Your result" });
  await expect(reveal.getByRole("button", { name: "Share", exact: true })).toBeVisible();
  await expect(reveal.getByRole("button", { name: "Play a random year", exact: true })).toBeVisible();
  await expect(reveal.getByText(/^Next puzzle in/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Next map|^See your day/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Your day" })).toHaveCount(0);

  await page.getByRole("button", { name: "Stats", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Your stats" });
  await expect(sheet.getByText("Play the daily before your midnight to keep your streak. Random rounds don't count.", { exact: true })).toBeVisible();
});
