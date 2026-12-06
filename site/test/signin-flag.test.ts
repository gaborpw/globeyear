// The sign-in switch as the proxy reads it (src/server/signin-flag.ts): on unless `off`, and the account page
// is the one page it hides.
import { expect, test } from "vitest";
import { isAccountPage, signInOn } from "../src/server/signin-flag";

test("sign-in is on unless SIGN_IN is off", () => {
  for (const value of [undefined, "", "on"]) expect(signInOn({ SIGN_IN: value }), String(value)).toBe(true);
  expect(signInOn({ SIGN_IN: "off" })).toBe(false);
  expect(signInOn({})).toBe(true);
});

test("the account page is /account, with or without a slash, and nothing else", () => {
  for (const path of ["/account", "/account/"]) expect(isAccountPage(path), path).toBe(true);
  for (const path of ["/", "/accounts", "/account/x", "/privacy", "/credits", "/api/auth/me", "/Account"]) {
    expect(isAccountPage(path), path).toBe(false);
  }
});
