// The privacy page's gate (src/server/privacy.ts): it is published only once it names who runs Globeyear and the date
// it takes effect. The PR that switches sign-in on fills in the date; until then the page answers 404.
import { describe, expect, test } from "vitest";
import { PRIVACY_CHANGED, PRIVACY_EFFECTIVE, PRIVACY_OPERATOR, privacyPublished } from "../src/server/privacy";

describe("privacyPublished", () => {
  test("needs both a name and an effective date, neither blank", () => {
    expect(privacyPublished("A Name", "6 December 2026")).toBe(true);
    expect(privacyPublished(null, "6 December 2026")).toBe(false);
    expect(privacyPublished("A Name", null)).toBe(false);
    expect(privacyPublished("  ", "6 December 2026")).toBe(false);
    expect(privacyPublished("A Name", "")).toBe(false);
  });

  test("is published: it has a name and the date sign-in was switched on", () => {
    expect(PRIVACY_OPERATOR?.trim()).toBeTruthy();
    expect(PRIVACY_EFFECTIVE).toBe("9 December 2026");
    expect(privacyPublished()).toBe(true);
  });

  test("names the date of its latest change: the referral totals", () => {
    expect(PRIVACY_CHANGED).toBe("16 December 2026");
  });
});
