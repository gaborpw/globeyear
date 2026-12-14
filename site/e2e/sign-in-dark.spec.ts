// Sign-in switched off (docs/sign-in-design.md, section 12): the server Playwright starts has SIGN_IN=off
// (playwright.config.ts), as a deployed site can be set to turn sign-in off. Nothing of sign-in shows: the account
// page and every sign-in route answer 404, and no page links to them.
import { expect, test } from "./fixtures";

test("the account page answers 404 while sign-in is dark", async ({ request }) => {
  // /account/ is first redirected to /account by Next.js, which then answers 404
  for (const path of ["/account", "/account/"]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
});

test("every sign-in route answers 404 while sign-in is dark", async ({ request }) => {
  expect((await request.get("/api/auth/me")).status()).toBe(404);
  for (const path of ["code", "verify", "sign-out", "sign-out-everywhere", "delete-code", "delete"]) {
    const answer = await request.post(`/api/auth/${path}`, { data: {} });
    expect(answer.status(), path).toBe(404);
  }
});

test("no page links to sign-in while it is dark", async ({ page, request }) => {
  await page.goto("/credits");
  const foot = page.locator("footer");
  await expect(foot.getByRole("link", { name: "Credits" })).toBeVisible();
  await expect(foot.getByRole("link", { name: /Sign in|Account/ })).toHaveCount(0);
  // nor the round's header (AccountButton.tsx): a round page's whole answer, its part finished per request included,
  // has no link to the account page
  for (const path of ["/", "/random"]) expect(await (await request.get(path)).text(), path).not.toContain('href="/account"');
  await page.addInitScript(() => (localStorage.setItem("gy_seen_howto", "1"), localStorage.setItem("gy_seen_howto_all", "1")));
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
  await expect(page.locator("header a[href='/account']")).toHaveCount(0);
});
