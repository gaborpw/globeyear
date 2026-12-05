// The privacy page's gate (src/server/privacy.ts): it is published only once it names who runs Globeyear and the date
// it takes effect. The PR that switches sign-in on fills in the date; until then the page answers 404.
import { describe, expect, test } from "vitest";
import { PRIVACY_EFFECTIVE, PRIVACY_OPERATOR, privacyPublished } from "../src/server/privacy";

describe("privacyPublished", () => {
  test("needs both a name and an effective date, neither blank", () => {
    expect(privacyPublished("A Name", "6 December 2026")).toBe(true);
    expect(privacyPublished(null, "6 December 2026")).toBe(false);
    expect(privacyPublished("A Name", null)).toBe(false);
    expect(privacyPublished("  ", "6 December 2026")).toBe(false);
    expect(privacyPublished("A Name", "")).toBe(false);
  });

  test("is not published yet: it names Peter, and waits for the date sign-in is switched on", () => {
    expect(PRIVACY_OPERATOR).toBe("Peter Gabor");
    expect(PRIVACY_EFFECTIVE).toBeNull();
    expect(privacyPublished()).toBe(false);
  });
});
