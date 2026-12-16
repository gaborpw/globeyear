// DAILY_EPOCH, the date of daily puzzle number 1, and FIVE_MAP_FROM, the date the five-map daily starts (src/server/env.ts),
// and the start-up check that reads them with the cookie secret (src/instrumentation.ts). The secret's own tests are in
// test/player.test.ts.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { DEV_OUTBOX_KEY } from "../src/server/devflag";
import { appMinVersion, dailyEpoch, fiveMapDay, fiveMapFrom, resendApiKey, signInOn } from "../src/server/env";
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

  test("unset or empty: five maps from DAILY_EPOCH, day 1, so every day is five maps", () => {
    expect(fiveMapFrom({ DAILY_EPOCH: EPOCH })).toBe(EPOCH);
    expect(fiveMapFrom({ DAILY_EPOCH: EPOCH, FIVE_MAP_FROM: "" })).toBe(EPOCH);
    expect(fiveMapDay({ DAILY_EPOCH: EPOCH })).toBe(1);
    // the default is the epoch, so it needs one
    expect(() => fiveMapDay({})).toThrow("DAILY_EPOCH is not set");
  });

  test("off: no five-map day at all, every day is one map", () => {
    expect(fiveMapFrom({ DAILY_EPOCH: EPOCH, FIVE_MAP_FROM: "off" })).toBeNull();
    expect(fiveMapDay({ DAILY_EPOCH: EPOCH, FIVE_MAP_FROM: "off" })).toBeNull();
    // off needs no epoch to say so
    expect(fiveMapDay({ FIVE_MAP_FROM: "off" })).toBeNull();
  });

  test("a real date from DAILY_EPOCH on, and its day number", () => {
    expect(fiveMapFrom({ DAILY_EPOCH: EPOCH, FIVE_MAP_FROM: "2027-03-10" })).toBe("2027-03-10");
    expect(fiveMapDay({ DAILY_EPOCH: EPOCH, FIVE_MAP_FROM: "2027-03-10" })).toBe(69);
    expect(fiveMapDay({ DAILY_EPOCH: EPOCH, FIVE_MAP_FROM: EPOCH })).toBe(1);
  });

  test("throws, naming the variable and not repeating the value, on a date that is not real", () => {
    for (const bad of ["2027-02-29", "2027-3-10", "10/03/2027", "2027-03-10T00:00:00Z", " 2027-03-10", "yes", "OFF", " off"]) {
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

describe("signInOn", () => {
  test("is on unless SIGN_IN is exactly `off` (the start-up check refuses any other value but unset, empty and on)", () => {
    for (const on of [undefined, "", "on"]) expect(signInOn({ SIGN_IN: on }), String(on)).toBe(true);
    expect(signInOn({ SIGN_IN: "off" })).toBe(false);
    expect(signInOn({})).toBe(true);
  });
});

describe("resendApiKey", () => {
  const KEY = "re_TestKeyForTheTests_0123456789";

  test("is the key when set, and null when unset or empty", () => {
    expect(resendApiKey({ RESEND_API_KEY: KEY })).toBe(KEY);
    expect(resendApiKey({})).toBeNull();
    expect(resendApiKey({ RESEND_API_KEY: "" })).toBeNull();
  });

  test("throws, naming the variable and never repeating the value, for one that is not shaped like a Resend key", () => {
    for (const bad of ["sk_live_0123456789abcdef", "re_1234567890", "re_short", ` ${KEY}`, `${KEY}\n`, "re_has space_0123456789"]) {
      let message = "";
      try {
        resendApiKey({ RESEND_API_KEY: bad });
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message, JSON.stringify(bad)).toMatch(/^RESEND_API_KEY does not look like a Resend API key/);
      expect(message).not.toContain(bad.trim());
    }
  });
});

describe("appMinVersion", () => {
  test("is 1.0.0 when unset or empty, and the version it names otherwise", () => {
    expect(appMinVersion({})).toBe("1.0.0");
    expect(appMinVersion({ APP_MIN_VERSION: "" })).toBe("1.0.0");
    for (const good of ["1.0.0", "1.10.0", "12.0.3"]) expect(appMinVersion({ APP_MIN_VERSION: good })).toBe(good);
  });

  test("throws, naming the variable and not repeating the value, for anything but three whole numbers", () => {
    for (const bad of ["1", "1.2", "v1.2.0", "1.2.0.0", "1.2.x", "01.2.0", "1.2.0-beta", " 1.2.0", "1.2.0\n", "9999999.0.0"]) {
      let message = "";
      try {
        appMinVersion({ APP_MIN_VERSION: bad });
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message, JSON.stringify(bad)).toBe("APP_MIN_VERSION is not a version in the form 1.0.0");
    }
  });
});

describe("the start-up check", () => {
  // With a database the server also starts its hourly sweep (src/server/sweeper.ts); these tests check the settings
  // only, and must never sweep whatever database DATABASE_URL names here.
  // And sign-in is dark unless a test says otherwise (vitest.config.ts turns it on for the other tests).
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("SIGN_IN", "off");
  });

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

  test("passes with FIVE_MAP_FROM unset (five maps from the epoch), off, and a good date", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("PLAYER_COOKIE_SECRET", SECRET);
    vi.stubEnv("DAILY_EPOCH", "2027-01-01");
    vi.stubEnv("FIVE_MAP_FROM", "");
    await expect(register()).resolves.toBeUndefined();
    vi.stubEnv("FIVE_MAP_FROM", "off");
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

  test("fails when APP_MIN_VERSION is not a version", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("PLAYER_COOKIE_SECRET", SECRET);
    vi.stubEnv("DAILY_EPOCH", "2027-01-01");
    vi.stubEnv("APP_MIN_VERSION", "1.2.0");
    await expect(register()).resolves.toBeUndefined();
    vi.stubEnv("APP_MIN_VERSION", "1.2");
    await expect(register()).rejects.toThrow("APP_MIN_VERSION is not a version");
  });

  test("passes with sign-in dark and no Resend key, and with sign-in on and a key", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("PLAYER_COOKIE_SECRET", SECRET);
    vi.stubEnv("DAILY_EPOCH", "2027-01-01");
    vi.stubEnv("SIGN_IN", "off");
    vi.stubEnv("RESEND_API_KEY", "");
    await expect(register()).resolves.toBeUndefined();
    vi.stubEnv("RESEND_API_KEY", "re_TestKeyForTheTests_0123456789");
    for (const on of ["", "on"]) {
      vi.stubEnv("SIGN_IN", on);
      await expect(register(), on).resolves.toBeUndefined();
    }
  });

  test("fails when sign-in is on without a Resend key, or when the key is not shaped like one", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("PLAYER_COOKIE_SECRET", SECRET);
    vi.stubEnv("DAILY_EPOCH", "2027-01-01");
    // on by default: unset or empty SIGN_IN without a key stops the start too
    for (const on of ["", "on"]) {
      vi.stubEnv("SIGN_IN", on);
      vi.stubEnv("RESEND_API_KEY", "");
      await expect(register(), on).rejects.toThrow("SIGN_IN is on but RESEND_API_KEY is not set");
    }
    vi.stubEnv("SIGN_IN", "off");
    vi.stubEnv("RESEND_API_KEY", "not-a-resend-key-0123456789");
    await expect(register()).rejects.toThrow("RESEND_API_KEY does not look like a Resend API key");
  });

  test("refuses the browser tests' Resend key on a deployed site, which Railway marks, and takes it elsewhere", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("PLAYER_COOKIE_SECRET", SECRET);
    vi.stubEnv("DAILY_EPOCH", "2027-01-01");
    vi.stubEnv("SIGN_IN", "on");
    vi.stubEnv("RESEND_API_KEY", DEV_OUTBOX_KEY);
    await expect(register()).resolves.toBeUndefined();
    for (const mark of ["RAILWAY_ENVIRONMENT", "RAILWAY_ENVIRONMENT_ID", "RAILWAY_ENVIRONMENT_NAME", "RAILWAY_PROJECT_ID", "RAILWAY_SERVICE_ID"]) {
      vi.stubEnv(mark, "production");
      await expect(register(), mark).rejects.toThrow("RESEND_API_KEY is the browser tests' key");
      vi.stubEnv(mark, "");
    }
    // a real key on Railway is fine
    vi.stubEnv("RAILWAY_ENVIRONMENT_NAME", "production");
    vi.stubEnv("RESEND_API_KEY", "re_TestKeyForTheTests_0123456789");
    await expect(register()).resolves.toBeUndefined();
  });

  test("passes with SIGN_IN off, and fails on any other value than unset, empty, on or off, not repeating it", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("PLAYER_COOKIE_SECRET", SECRET);
    vi.stubEnv("DAILY_EPOCH", "2027-01-01");
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("SIGN_IN", "off");
    await expect(register()).resolves.toBeUndefined();
    // a mistyped switch stops the deploy, rather than leaving sign-in dark while Peter thinks it is on
    for (const typo of ["ON", "On", "true", "1", "yes", " on"]) {
      vi.stubEnv("SIGN_IN", typo);
      await expect(register(), typo).rejects.toThrow(/^SIGN_IN must be on or off, or unset$/);
    }
  });

  test("logs one line saying whether sign-in is on and whether the Resend key is set, by name, never the key", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("PLAYER_COOKIE_SECRET", SECRET);
    vi.stubEnv("DAILY_EPOCH", "2027-01-01");
    const KEY = "re_TestKeyForTheTests_0123456789";
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      vi.stubEnv("SIGN_IN", "off");
      vi.stubEnv("RESEND_API_KEY", KEY);
      await register();
      vi.stubEnv("SIGN_IN", "");
      await register();
      vi.stubEnv("SIGN_IN", "off");
      vi.stubEnv("RESEND_API_KEY", "");
      await register();
      expect(info.mock.calls.map((c) => JSON.parse(String(c[0])))).toEqual([
        { level: "info", event: "start", signIn: "off", resendApiKey: "set" },
        { level: "info", event: "start", signIn: "on", resendApiKey: "set" },
        { level: "info", event: "start", signIn: "off", resendApiKey: "unset" },
      ]);
      for (const call of info.mock.calls) expect(String(call[0])).not.toContain(KEY);
    } finally {
      info.mockRestore();
    }
  });

  test("still fails on a missing secret first", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("PLAYER_COOKIE_SECRET", "");
    vi.stubEnv("DAILY_EPOCH", "2027-01-01");
    await expect(register()).rejects.toThrow("PLAYER_COOKIE_SECRET is not set");
  });
});
