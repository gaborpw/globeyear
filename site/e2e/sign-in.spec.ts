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

/** Signs in on /account with `email`, reading the code from the mailbox. */
async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/account");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByText(/a 6-digit code is on its way/)).toBeVisible();
  // before the code is checked, the page says what happens to this browser's games, both ways
  await expect(page.getByText("If this address has no account yet, they join your new account.")).toBeVisible();
  await expect(page.getByText(/If it already has one, they are deleted/)).toBeVisible();
  const code = await codeSentTo(page.request, email, /sign-in code/);
  await page.getByLabel("Code from the email").fill(code);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("sign up, sign out, sign in again, and delete the account", async ({ page }) => {
  const email = newAddress();

  // a daily played without an account
  await page.goto("/");
  const help = page.getByRole("dialog", { name: "How to play" });
  await help.getByRole("button", { name: "Close" }).click();
  await page.getByRole("textbox", { name: "Year" }).fill("1990");
  await page.getByRole("button", { name: "Guess" }).click();
  await expect(page.getByRole("region", { name: "Your result" })).toBeVisible();
  await expect(page.locator("footer").getByRole("link", { name: "Sign in" })).toBeVisible();

  // sign up: the game joins the new account
  await signIn(page, email);
  await expect(page.getByRole("status")).toContainText(`Signed in as ${email}.`);
  await expect(page.getByRole("status")).toContainText("Added 1 game from this browser to your new account.");
  expect((await (await page.request.get("/api/auth/me")).json()).email).toBe(email);

  // the account menu
  await page.goto("/account");
  await expect(page.getByText(`Signed in as ${email}.`)).toBeVisible();
  await expect(page.locator("footer").getByRole("link", { name: "Account" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Signed out.");
  expect((await (await page.request.get("/api/auth/me")).json()).email).toBeNull();

  // sign in again: the account exists, so the browser plays as it
  await signIn(page, email);
  await expect(page.getByRole("status")).toContainText("This browser now plays as your account.");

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
  await expect(page.getByText("In effect from 6 December 2026.")).toBeVisible();
  await expect(page.getByText(/\[name to come\]|\[date sign-in is switched on\]/)).toHaveCount(0);
  await page.goto("/account");
  await expect(page.locator("main").getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
});
