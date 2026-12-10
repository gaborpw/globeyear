// Sign-in end to end in a browser (docs/sign-in-design.md), against the third server (playwright.config.ts): SIGN_IN
// on, and its emails kept in the development mailbox (/dev/outbox, src/server/dev-outbox.ts) instead of sent. A
// player plays a daily, signs up with an emailed code and finds the game in the new account, signs out, signs in to
// the same account again, and deletes it with a fresh code and DELETE typed.
import { randomBytes } from "node:crypto";
import type { APIRequestContext, Page } from "@playwright/test";
import { expect, test as base } from "./fixtures";

// Each test gets a client address of its own for this run, 10.250.x.y at random, not the fixtures' counted one: the
// sign-in limits are kept in Postgres (src/server/login-code.ts), and the local database keeps them from one run to
// the next, so a counted address used again would soon be refused as too many.
const test = base.extend({
  clientAddress: async ({}, provide) => {
    const [x, y] = randomBytes(2);
    await provide(`10.250.${x}.${y}`);
  },
});

/** A new address for this run, so runs against the same database never meet. */
const newAddress = () => `e2e-${randomBytes(6).toString("hex")}@example.com`;

/** The emails the server kept for `to`, newest first. */
async function mailsTo(request: APIRequestContext, to: string): Promise<{ subject: string; text: string }[]> {
  const answer = await request.get(`/dev/outbox?to=${encodeURIComponent(to)}`);
  expect(answer.status()).toBe(200);
  return ((await answer.json()) as { mails: { subject: string; text: string }[] }).mails;
}

/** The code in the newest email to `to` whose subject matches `subject`. */
async function codeSentTo(request: APIRequestContext, to: string, subject: RegExp): Promise<string> {
  let code: string | null = null;
  await expect
    .poll(async () => {
      const mail = (await mailsTo(request, to)).find((m) => subject.test(m.subject));
      code = mail?.text.match(/\b(\d{6})\b/)?.[1] ?? null;
      return code;
    })
    .not.toBeNull();
  return code!;
}

/** Signs in on /account with `email`, reading the code from the mailbox; the page then goes back to the game. */
async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/account");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByText(/a 6-digit code is on its way/)).toBeVisible();
  const code = await codeSentTo(page.request, email, /sign-in code/);
  await page.getByLabel("Code from the email").fill(code);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.locator("footer").getByRole("link", { name: "Account" })).toBeVisible();
  // the header's account button says so too (AccountButton.tsx)
  await expect(page.locator("header").getByRole("link", { name: "Account (signed in)", exact: true })).toHaveAttribute("href", "/account");
}

test("sign up, sign out, sign in again, and delete the account", async ({ page }) => {
  const email = newAddress();

  // a daily played without an account, the Modern one at its own page
  await page.goto("/era/modern");
  const help = page.getByRole("dialog", { name: "How to play" });
  await help.getByRole("button", { name: "Close" }).click();
  await page.getByRole("textbox", { name: "Year" }).fill("1990");
  await page.getByRole("button", { name: "Guess" }).click();
  await expect(page.getByRole("region", { name: "Your result" })).toBeVisible();
  await expect(page.locator("footer").getByRole("link", { name: "Sign in" })).toBeVisible();

  // sign up: back on the game (the home page, the All eras daily), signed in, and today's Modern daily, played before,
  // is the account's
  await signIn(page, email);
  expect((await (await page.request.get("/api/auth/me")).json()).email).toBe(email);
  await page.goto("/era/modern");
  await expect(page.getByRole("region", { name: "Your result" })).toBeVisible();

  // the account menu
  await page.goto("/account");
  await expect(page.getByText(`Signed in as ${email}.`)).toBeVisible();
  await expect(page.locator("footer").getByRole("link", { name: "Account" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Signed out.");
  expect((await (await page.request.get("/api/auth/me")).json()).email).toBeNull();

  // sign in again, on a browser that has not seen How to play: it stays shut after the sign-in, on the home page too
  await page.evaluate(() => {
    localStorage.removeItem("gy_seen_howto");
    localStorage.removeItem("gy_seen_howto_all");
  });
  await signIn(page, email);
  await expect(page.getByTestId("era-line")).toContainText("All eras");
  await expect(page.getByRole("dialog", { name: "How to play" })).toHaveCount(0);
  expect((await (await page.request.get("/api/auth/me")).json()).email).toBe(email);
  await page.goto("/era/modern");
  await expect(page.getByRole("region", { name: "Your result" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "How to play" })).toHaveCount(0);

  // delete: a fresh code and DELETE typed
  await page.goto("/account");
  await page.getByRole("button", { name: "Delete account…" }).click();
  await page.getByRole("button", { name: "Email me a code" }).click();
  const code = await codeSentTo(page.request, email, /delete your Globeyear account/);
  await page.getByLabel("Code from the email").fill(code);
  const remove = page.getByRole("button", { name: "Delete my account" });
  await page.getByLabel("Type DELETE").fill("delete");
  await expect(remove).toBeDisabled();
  await page.getByLabel("Type DELETE").fill("DELETE");
  await remove.click();
  await expect(page.getByRole("status")).toContainText("Your account is deleted");
  await expect.poll(async () => (await mailsTo(page.request, email))[0]?.subject).toBe("Your Globeyear account is deleted");
  expect((await (await page.request.get("/api/auth/me")).json()).email).toBeNull();
});

// Peter, 9 December 2026: "Can you make the sign up / sign in option bigger? And not at the bottom". A round button in
// the header, beside Stats and How to play, opens the account page. Since 10 December 2026 the first of the four is the
// theme button, in the palette menu's place (Peter: "get rid of the color change, we should just add a dark mode theme.
// round sign in button works"): four round 44 px buttons beside the title, nothing crowding or wrapping, down to 320 px.
test("the header's Sign in button: 44 px in the title's row at 320, 375, 402 and 414 px, clear of the rest, and back from the account page the round is as it was", async ({ page }) => {
  await page.addInitScript(() => (localStorage.setItem("gy_seen_howto", "1"), localStorage.setItem("gy_seen_howto_all", "1")));
  const header = page.locator("header");
  const button = header.getByRole("link", { name: "Sign in", exact: true });
  const box = async (l: ReturnType<Page["locator"]>) => (await l.boundingBox())!;
  for (const width of [320, 375, 402, 414]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    await expect(button, `${width} px`).toHaveAttribute("href", "/account");
    const own = await box(button);
    expect(own.width, `${width} px`).toBeGreaterThanOrEqual(44);
    expect(own.height, `${width} px`).toBeGreaterThanOrEqual(44);
    expect(own.x + own.width, `${width} px`).toBeLessThanOrEqual(width);
    // in the title's row, which stays one line: the title on one line, every tool at the same height
    const title = await box(header.getByRole("link", { name: "Globeyear" }));
    expect(title.height, `${width} px`).toBeLessThanOrEqual(44);
    const tools = [header.getByRole("button", { name: "Dark theme" }), header.getByRole("button", { name: "Stats" }), header.getByRole("button", { name: "How to play" })];
    for (const tool of [header.getByRole("link", { name: "Globeyear" }), ...tools]) {
      const other = await box(tool);
      expect(Math.abs(other.y - own.y), `${width} px`).toBeLessThanOrEqual(1);
      expect(other.x + other.width <= own.x || own.x + own.width <= other.x, `${width} px: ${await tool.getAttribute("aria-label")}`).toBe(true);
      expect(other.width, `${width} px`).toBeGreaterThanOrEqual(44);
      expect(other.height, `${width} px`).toBeGreaterThanOrEqual(44);
    }
    // left to right, the title, the theme button, Stats, How to play and Sign in, each clear of the one before and all
    // on the screen
    let right = 0;
    for (const item of [header.getByRole("link", { name: "Globeyear" }), ...tools, button]) {
      const b = await box(item);
      expect(b.x, `${width} px: ${await item.getAttribute("aria-label") ?? "the title"}`).toBeGreaterThanOrEqual(right);
      right = b.x + b.width;
    }
    expect(right, `${width} px`).toBeLessThanOrEqual(width);
  }

  // A year half picked, then the account page, then back: the round is as it was left
  await page.getByRole("textbox", { name: "Year" }).fill("1911");
  await button.click();
  await page.waitForURL((url) => url.pathname === "/account");
  await expect(page.getByLabel("Email address")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("1911");
  await expect(page.getByRole("region", { name: "Your result" })).toHaveCount(0);
});

test("a wrong code says so, and signs nobody in", async ({ page }) => {
  const email = newAddress();
  await page.goto("/account");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  const code = await codeSentTo(page.request, email, /sign-in code/);
  await page.getByLabel("Code from the email").fill(code === "000000" ? "000001" : "000000");
  await page.getByRole("button", { name: "Sign in" }).click();
  // the page's own alert (Next.js adds a route announcer with the same role)
  await expect(page.locator("main").getByRole("alert")).toHaveText("That code is wrong or has expired. Ask for a new one if it keeps failing.");
  expect((await (await page.request.get("/api/auth/me")).json()).email).toBeNull();
});

test("the privacy page is published and linked from the foot of every page and from the sign-in screen", async ({ page }) => {
  await page.goto("/credits");
  await page.locator("footer").getByRole("link", { name: "Privacy" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
  await expect(page.getByText("In effect from 9 December 2026.")).toBeVisible();
  await expect(page.getByText(/\[name to come\]|\[date sign-in is switched on\]/)).toHaveCount(0);
  await page.goto("/account");
  await expect(page.locator("main").getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
});
