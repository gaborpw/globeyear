// Sign-in while dark (docs/sign-in-design.md, section 12): the server Playwright starts has SIGN_IN unset
// (playwright.config.ts), as the deployed site has until sign-in is switched on. Nothing of sign-in shows: the account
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

test("no page links to sign-in while it is dark", async ({ page }) => {
  await page.goto("/credits");
  const foot = page.locator("footer");
  await expect(foot.getByRole("link", { name: "Credits" })).toBeVisible();
  await expect(foot.getByRole("link", { name: /Sign in|Account/ })).toHaveCount(0);
});
