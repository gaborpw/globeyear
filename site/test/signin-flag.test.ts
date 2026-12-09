// The sign-in switch as the proxy reads it (src/server/signin-flag.ts): only `on` turns it on, and the account page
// is the one page it hides.
import { expect, test } from "vitest";
import { isAccountPage, signInOn } from "../src/server/signin-flag";

test("only SIGN_IN=on turns sign-in on", () => {
  expect(signInOn({ SIGN_IN: "on" })).toBe(true);
  for (const value of [undefined, "", "off", "ON", "On", " on", "on ", "1", "true", "yes"]) {
    expect(signInOn({ SIGN_IN: value }), String(value)).toBe(false);
  }
  expect(signInOn({})).toBe(false);
});

test("the account page is /account, with or without a slash, and nothing else", () => {
  for (const path of ["/account", "/account/"]) expect(isAccountPage(path), path).toBe(true);
  for (const path of ["/", "/accounts", "/account/x", "/privacy", "/credits", "/api/auth/me", "/Account"]) {
    expect(isAccountPage(path), path).toBe(false);
  }
});
