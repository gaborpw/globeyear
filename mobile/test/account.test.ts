// The account form's words (site/src/components/Account.tsx) in the app: they speak of this iPhone, not of a browser,
// and the sign-in form says how a streak comes over from the site.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test } from "vitest";
import { EmailStep, Menu, SignedOut } from "@/components/Account";
import { device, setDevice } from "@/lib/device";

const web = device();
const inApp = () => setDevice({ ...web, kind: "app" });
afterEach(() => setDevice(web));

const words = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element).replace(/<[^>]*>/g, "");
const common = { busy: false, error: null };
const emailStep = () => words(createElement(EmailStep, { ...common, onSubmit: () => {} }));
const menu = () => words(createElement(Menu, { ...common, email: "a@example.com", act: async () => true, setView: () => {}, changed: () => {} }));
const signedOut = (everywhere: boolean) => words(createElement(SignedOut, { everywhere }));

const BRING_STREAK = "Already play on globeyear.com? Sign in there first, then here, and your streak comes with you.";

test("the app's sign-in form says how to bring a streak; the site's does not", () => {
  expect(emailStep()).not.toContain(BRING_STREAK);
  inApp();
  expect(emailStep()).toContain(BRING_STREAK);
});

test("signing out speaks of the browser on the site", () => {
  expect(menu()).toContain("This browser then plays without an account, starting afresh.");
  expect(signedOut(false)).toContain("Signed out. This browser now plays without an account, starting afresh.");
  expect(signedOut(true)).toContain("Signed out on every browser. This browser now plays");
});

test("and of this iPhone in the app", () => {
  inApp();
  expect(menu()).toContain("This iPhone then plays without an account, starting afresh.");
  expect(signedOut(false)).toContain("Signed out. This iPhone now plays without an account, starting afresh.");
  expect(signedOut(true)).toContain("Signed out everywhere. This iPhone now plays");
  expect(menu() + signedOut(false) + signedOut(true)).not.toMatch(/browser/i);
});
