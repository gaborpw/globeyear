import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "./fixtures";

test("the home page answers 200", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Globeyear" })).toBeVisible();
});

// The credits page names the modern era's first year from the data index (src/lib/credits.ts): 1945 in today's data,
// and from 1880, with the 31 December rule for the years before 1945, once the 1880 to 1944 rows are released.
test("the credits page gives the data's first year, and the years before 1945 only when the data has them", async ({ page }) => {
  const { firstYear } = JSON.parse(readFileSync(join(process.cwd(), "data", "index.json"), "utf8")) as { firstYear: number };
  await page.goto("/credits");
  const main = page.getByRole("main");
  await expect(main).toContainText(`Every border from ${firstYear} to today`);
  if (firstYear < 1945) {
    await expect(main).toContainText(`From ${firstYear} to 1944 the map shows who held most of each country on 31 December`);
    await expect(main).toContainText("From 1945, wartime occupations are not drawn");
  } else {
    await expect(main).not.toContainText("31 December");
    await expect(main).toContainText("Wartime occupations are not drawn");
  }
});
