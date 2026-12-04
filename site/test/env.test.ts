// DAILY_EPOCH, the date of daily puzzle number 1, and FIVE_MAP_FROM, the date the five-map daily starts (src/server/env.ts),
// and the start-up check that reads them with the cookie secret (src/instrumentation.ts). The secret's own tests are in
// test/player.test.ts.
import { afterEach, describe, expect, test, vi } from "vitest";
import { dailyEpoch, fiveMapDay, fiveMapFrom } from "../src/server/env";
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

describe("fiveMapFrom", () => {
  const EPOCH = "2027-01-01";

  test("unset or empty: no five-map day at all, every day stays one map", () => {
    expect(fiveMapFrom({ DAILY_EPOCH: EPOCH })).toBeNull();
    expect(fiveMapFrom({ DAILY_EPOCH: EPOCH, FIVE_MAP_FROM: "" })).toBeNull();
    expect(fiveMapDay({ DAILY_EPOCH: EPOCH })).toBeNull();
    // unset needs no epoch to say so
    expect(fiveMapDay({})).toBeNull();
  });

  test("a real date from DAILY_EPOCH on, and its day number", () => {
    expect(fiveMapFrom({ DAILY_EPOCH: EPOCH, FIVE_MAP_FROM: "2027-03-10" })).toBe("2027-03-10");
    expect(fiveMapDay({ DAILY_EPOCH: EPOCH, FIVE_MAP_FROM: "2027-03-10" })).toBe(69);
    expect(fiveMapDay({ DAILY_EPOCH: EPOCH, FIVE_MAP_FROM: EPOCH })).toBe(1);
  });

  test("throws, naming the variable and not repeating the value, on a date that is not real", () => {
    for (const bad of ["2027-02-29", "2027-3-10", "10/03/2027", "2027-03-10T00:00:00Z", " 2027-03-10", "yes"]) {
      let message = "";
      try {
        fiveMapFrom({ DAILY_EPOCH: EPOCH, FIVE_MAP_FROM: bad });
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message, bad).toMatch(/^FIVE_MAP_FROM is not a real date/);
      expect(message).not.toContain(bad.trim());
    }
  });

  test("throws on a date before DAILY_EPOCH, and needs the epoch to check", () => {
    expect(() => fiveMapFrom({ DAILY_EPOCH: EPOCH, FIVE_MAP_FROM: "2026-12-31" })).toThrow("FIVE_MAP_FROM is before DAILY_EPOCH");
    expect(() => fiveMapFrom({ FIVE_MAP_FROM: "2027-03-10" })).toThrow("DAILY_EPOCH is not set");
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

  test("passes with FIVE_MAP_FROM unset, as it is until the switch, and with a good date", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("PLAYER_COOKIE_SECRET", SECRET);
    vi.stubEnv("DAILY_EPOCH", "2027-01-01");
    vi.stubEnv("FIVE_MAP_FROM", "");
    await expect(register()).resolves.toBeUndefined();
    vi.stubEnv("FIVE_MAP_FROM", "2027-01-01");
    await expect(register()).resolves.toBeUndefined();
  });

  test("fails when FIVE_MAP_FROM is not a real date or is before DAILY_EPOCH", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("PLAYER_COOKIE_SECRET", SECRET);
    vi.stubEnv("DAILY_EPOCH", "2027-01-01");
    vi.stubEnv("FIVE_MAP_FROM", "2027-02-30");
    await expect(register()).rejects.toThrow("FIVE_MAP_FROM is not a real date");
    vi.stubEnv("FIVE_MAP_FROM", "2026-12-31");
    await expect(register()).rejects.toThrow("FIVE_MAP_FROM is before DAILY_EPOCH");
  });

  test("still fails on a missing secret first", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("PLAYER_COOKIE_SECRET", "");
    vi.stubEnv("DAILY_EPOCH", "2027-01-01");
    await expect(register()).rejects.toThrow("PLAYER_COOKIE_SECRET is not set");
  });
});
