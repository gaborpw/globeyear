// DAILY_EPOCH, the date of daily puzzle number 1 (src/server/env.ts), and the start-up check that reads it with the
// cookie secret (src/instrumentation.ts). The secret's own tests are in test/player.test.ts.
import { afterEach, describe, expect, test, vi } from "vitest";
import { dailyEpoch } from "../src/server/env";
import { register } from "../src/instrumentation";

afterEach(() => {
  vi.unstubAllEnvs();
});

const SECRET = "test-secret-for-the-start-up-check-tests";

describe("dailyEpoch", () => {
  test("is a real YYYY-MM-DD date", () => {
    expect(dailyEpoch({ DAILY_EPOCH: "2027-01-01" })).toBe("2027-01-01");
    expect(dailyEpoch({ DAILY_EPOCH: "2028-02-29" })).toBe("2028-02-29");
  });

  test("throws, naming the variable and not repeating the value, when it is unset or not a real date", () => {
    expect(() => dailyEpoch({})).toThrow("DAILY_EPOCH is not set");
    expect(() => dailyEpoch({ DAILY_EPOCH: "" })).toThrow("DAILY_EPOCH is not set");
    for (const bad of ["2027-02-29", "2027-1-1", "01/01/2027", "2027-01-01T00:00:00Z", " 2027-01-01"]) {
      let message = "";
      try {
        dailyEpoch({ DAILY_EPOCH: bad });
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message, bad).toMatch(/^DAILY_EPOCH is not a real date/);
      expect(message).not.toContain(bad.trim());
    }
  });
});

describe("the start-up check", () => {
  test("passes with a good secret and a good epoch", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("PLAYER_COOKIE_SECRET", SECRET);
    vi.stubEnv("DAILY_EPOCH", "2027-01-01");
    await expect(register()).resolves.toBeUndefined();
  });

  test("fails when DAILY_EPOCH is missing or not a real date", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("PLAYER_COOKIE_SECRET", SECRET);
    vi.stubEnv("DAILY_EPOCH", "");
    await expect(register()).rejects.toThrow("DAILY_EPOCH is not set");
    vi.stubEnv("DAILY_EPOCH", "2027-13-01");
    await expect(register()).rejects.toThrow("DAILY_EPOCH is not a real date");
  });

  test("still fails on a missing secret first", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("PLAYER_COOKIE_SECRET", "");
    vi.stubEnv("DAILY_EPOCH", "2027-01-01");
    await expect(register()).rejects.toThrow("PLAYER_COOKIE_SECRET is not set");
  });
});
