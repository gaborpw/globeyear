// The browser tests' settings (playwright.config.ts) refuse a database that is not on this machine: the server they
// start applies the migrations to DATABASE_URL and the tests write players, puzzles and results there, so a production
// address left in the shell must stop the run before anything is started.
import { afterEach, describe, expect, test, vi } from "vitest";
import { DEV_OUTBOX_KEY } from "../src/server/devflag";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

/**
 * playwright.config.ts loaded afresh with DATABASE_URL (and CI, FIVE_MAP_FROM, SIGN_IN, RESEND_API_KEY) as given; the empty string stands for
 * unset. E2E_FIVE_PORT is always unset, so the five-map server is on its default port, one above the first.
 */
async function loadConfig(env: { DATABASE_URL: string; CI?: string; FIVE_MAP_FROM?: string; SIGN_IN?: string; RESEND_API_KEY?: string }) {
  vi.stubEnv("DATABASE_URL", env.DATABASE_URL);
  vi.stubEnv("CI", env.CI ?? "");
  vi.stubEnv("FIVE_MAP_FROM", env.FIVE_MAP_FROM ?? "");
  vi.stubEnv("E2E_FIVE_PORT", "");
  vi.stubEnv("E2E_SIGN_IN_PORT", "");
  vi.stubEnv("SIGN_IN", env.SIGN_IN ?? "");
  vi.stubEnv("RESEND_API_KEY", env.RESEND_API_KEY ?? "");
  vi.resetModules();
  return (await import("../playwright.config")).default;
}

/** The DATABASE_URL the config hands the server it starts. */
function serverDatabase(config: Awaited<ReturnType<typeof loadConfig>>): string | undefined {
  const server = Array.isArray(config.webServer) ? config.webServer[0] : config.webServer;
  return server?.env?.DATABASE_URL;
}

describe("playwright.config.ts and DATABASE_URL", () => {
  // Made-up addresses: example.com and 192.0.2.0/24 (TEST-NET-1) are reserved for documentation.
  const remote = [
    "postgres://user:s3cret-pw@db.example.com:5432/globeyear",
    "postgres://user:s3cret-pw@192.0.2.10:5432/globeyear",
    "postgres://user:s3cret-pw@127.0.0.1:5433/globeyear?host=db.example.com",
    // URL reads 127.0.0.1 here, postgres.js db.example.com: only postgres: and postgresql: are taken.
    "http://user:s3cret-pw@127.0.0.1\\@db.example.com/globeyear",
  ];

  for (const url of remote) {
    test(`refuses to load with a database that is not on this machine (${new URL(url).host}${new URL(url).search})`, async () => {
      const load = loadConfig({ DATABASE_URL: url });
      await expect(load).rejects.toThrow(/browser tests/);
      await expect(load).rejects.not.toThrow(/s3cret-pw/);
    });
  }

  test("refuses to load in CI without DATABASE_URL, rather than fall back to the local default", async () => {
    await expect(loadConfig({ DATABASE_URL: "", CI: "true" })).rejects.toThrow(/DATABASE_URL is not set/);
  });

  test("never reuses a server already on the port, in CI or not: one it did not start could use any database", async () => {
    for (const CI of ["", "true"]) {
      const config = await loadConfig({ DATABASE_URL: "postgres://globeyear:globeyear@127.0.0.1:5432/globeyear", CI });
      const servers = Array.isArray(config.webServer) ? config.webServer : [config.webServer];
      expect(servers).toHaveLength(3);
      for (const server of servers) expect(server?.reuseExistingServer, `CI=${CI}`).toBe(false);
    }
  });

  test("the five-map server is the same server one port up, on the same database, with FIVE_MAP_FROM today", async () => {
    // a FIVE_MAP_FROM in the environment the tests run in never reaches the first server: Playwright passes its own
    // environment on before a server's, so the first server's own value (off) replaces it
    const config = await loadConfig({ DATABASE_URL: "postgres://globeyear:globeyear@127.0.0.1:5432/globeyear", FIVE_MAP_FROM: "2026-01-01" });
    const [plain, five] = Array.isArray(config.webServer) ? config.webServer : [];
    // the specs that are not the five-map one run with the five-map daily off: one map a day
    expect(plain.env?.FIVE_MAP_FROM).toBe("off");
    expect(five.env?.FIVE_MAP_FROM).toMatch(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
    expect(String(five.env?.FIVE_MAP_FROM) >= String(five.env?.DAILY_EPOCH)).toBe(true);
    const { FIVE_MAP_FROM, ...rest } = five.env!;
    const { FIVE_MAP_FROM: cleared, ...plainRest } = plain.env!;
    expect(FIVE_MAP_FROM).not.toBe(cleared);
    expect(rest).toEqual(plainRest);
    expect(new URL(five.url!).port).toBe(String(Number(new URL(plain.url!).port) + 1));
    const projects = Object.fromEntries((config.projects ?? []).map((p) => [p.name, p]));
    expect(projects["five-map"].use?.baseURL).toBe(five.url);
    expect(projects.chromium.testIgnore).toEqual([projects["five-map"].testMatch, projects["sign-in"].testMatch]);
  });

  test("the sign-in server is the same server two ports up, with sign-in on and the development mailbox's key", async () => {
    const config = await loadConfig({ DATABASE_URL: "postgres://globeyear:globeyear@127.0.0.1:5432/globeyear", SIGN_IN: "on", RESEND_API_KEY: "re_SomeoneElsesKey_0123456789" });
    const [plain, five, signIn] = Array.isArray(config.webServer) ? config.webServer : [];
    expect(signIn.env?.SIGN_IN).toBe("on");
    expect(signIn.env?.RESEND_API_KEY).toBe(DEV_OUTBOX_KEY);
    expect(signIn.env?.GLOBEYEAR_DEV_PAGES).toBe("1");
    const without = (env: Record<string, string> | undefined, keys: string[]) => Object.fromEntries(Object.entries(env ?? {}).filter(([k]) => !keys.includes(k)));
    expect(without(signIn.env, ["SIGN_IN", "RESEND_API_KEY"])).toEqual(without(plain.env, ["SIGN_IN"]));
    // the other two servers keep sign-in dark, whatever the tests' own environment says
    for (const server of [plain, five]) expect(server.env?.SIGN_IN).toBe("off");
    expect(new URL(signIn.url!).port).toBe(String(Number(new URL(plain.url!).port) + 2));
    const projects = Object.fromEntries((config.projects ?? []).map((p) => [p.name, p]));
    expect(projects["sign-in"].use?.baseURL).toBe(signIn.url);
  });

  test("hands the server a local DATABASE_URL as it is, and the local database from docker-compose.yml when unset", async () => {
    const local = "postgres://globeyear:globeyear@localhost:5432/globeyear";
    expect(serverDatabase(await loadConfig({ DATABASE_URL: local }))).toBe(local);
    expect(serverDatabase(await loadConfig({ DATABASE_URL: "" }))).toBe("postgres://globeyear:globeyear@127.0.0.1:5433/globeyear");
  });
});
