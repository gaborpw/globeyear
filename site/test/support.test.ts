// The Support page's text (src/components/SupportText.tsx), which Apple asks the iPhone app for, and the privacy page's
// part on the app (src/components/PrivacyApp.tsx), which stays off the page until Peter has approved it.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { PrivacyApp } from "../src/components/PrivacyApp";
import { SupportText } from "../src/components/SupportText";
import { CONTACT_ADDRESS } from "../src/lib/contact";
import { PRIVACY_APP_EFFECTIVE, privacyAppShown } from "../src/server/privacy";

const words = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element).replace(/<[^>]*>/g, "").replaceAll("&#x27;", "'").replace(/\s+/g, " ");

test("Support names the app, answers what players ask, and gives an address to write to", () => {
  const html = renderToStaticMarkup(createElement(SupportText));
  expect(html).toContain(`href="mailto:${CONTACT_ADDRESS}"`);
  const text = words(createElement(SupportText));
  for (const topic of ["Globeyear for iPhone", "streak", "reminder", "widget", "midnight", "Delete"]) expect(text).toContain(topic);
});

test("the privacy page's part on the app says what stays on the phone, and that nothing tracks", () => {
  const text = words(createElement(PrivacyApp));
  for (const said of ["the same two cookies", "stay on your iPhone", "Deleting the app", "does not track you"]) expect(text).toContain(said);
});

test("it is not shown until it has a date", () => {
  expect(PRIVACY_APP_EFFECTIVE).toBeNull();
  expect(privacyAppShown()).toBe(false);
  expect(privacyAppShown("1 January 2027")).toBe(true);
  expect(privacyAppShown(" ")).toBe(false);
});

test("no em dashes in either", () => {
  expect(words(createElement(SupportText)) + words(createElement(PrivacyApp))).not.toContain("—");
});
