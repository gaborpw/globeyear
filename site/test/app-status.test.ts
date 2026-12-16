// GET /api/app (src/server/app-status.ts): what the iPhone app asks when it starts. No database here, on purpose: the
// answer must come without one, so nothing it does can make a player.
import { expect, test, vi } from "vitest";
import { appStatusGet } from "../src/server/app-status";
import type { AppStatusDeps } from "../src/server/app-status";
import { AUTH_LIMIT } from "../src/server/auth-api";
import { PLAYER_COOKIE } from "../src/server/player";
import { APP_ADDRESS_LIMIT, createLimiter } from "../src/server/ratelimit";
import { SESSION_COOKIE } from "../src/server/session";
import { cookieJar } from "./cookie-jar";
import { viaRailway } from "./forwarded-for";

const TOKEN = "x".repeat(43);
const get = (client = "203.0.113.9") => new Request("https://globeyear.example/api/app", { headers: { "x-forwarded-for": viaRailway(client) } });

function as(cookies: Record<string, string> = {}, over: Partial<AppStatusDeps> = {}) {
  const { jar, set } = cookieJar(cookies);
  const deps: AppStatusDeps = { cookies: jar, limiter: createLimiter(), env: {}, ...over };
  return { deps, set };
}

test("answers version 1.0.0, sign-in on and nobody signed in when nothing is set, and is never cached", async () => {
  const { deps, set } = as();
  const answer = await appStatusGet(get(), deps);
  expect(answer.status).toBe(200);
  expect(answer.headers.get("cache-control")).toBe("private, no-store");
  expect(await answer.json()).toEqual({ minVersion: "1.0.0", signIn: true, signedIn: false });
  expect(set).toEqual([]);
});

test("answers the oldest version APP_MIN_VERSION names", async () => {
  const { deps } = as({}, { env: { APP_MIN_VERSION: "1.10.2" } });
  expect(await (await appStatusGet(get(), deps)).json()).toMatchObject({ minVersion: "1.10.2" });
});

test("is signed in with a session cookie, not with a player's, and sets neither", async () => {
  const session = as({ [SESSION_COOKIE]: TOKEN });
  expect(await (await appStatusGet(get(), session.deps)).json()).toMatchObject({ signedIn: true });
  const player = as({ [PLAYER_COOKIE]: "anything" });
  expect(await (await appStatusGet(get(), player.deps)).json()).toMatchObject({ signedIn: false });
  expect([...session.set, ...player.set]).toEqual([]);
});

test("nobody is signed in while sign-in is off, whatever cookie is kept", async () => {
  const { deps } = as({ [SESSION_COOKIE]: TOKEN }, { env: { SIGN_IN: "off" } });
  expect(await (await appStatusGet(get(), deps)).json()).toEqual({ minVersion: "1.0.0", signIn: false, signedIn: false });
});

test("takes 300 a minute from an address, then too_many for that address alone", async () => {
  expect(APP_ADDRESS_LIMIT).toEqual({ max: 300, windowMs: 60_000 });
  const { deps } = as();
  for (let i = 0; i < APP_ADDRESS_LIMIT.max; i++) expect((await appStatusGet(get(), deps)).status).toBe(200);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const refused = await appStatusGet(get(), deps);
  log.mockRestore();
  warn.mockRestore();
  expect(refused.status).toBe(429);
  expect(await refused.json()).toMatchObject({ code: "too_many" });
  expect((await appStatusGet(get("198.51.100.7"), deps)).status).toBe(200);
});

test("leaves the address's sign-in limit untouched", async () => {
  const limiter = createLimiter();
  const { deps } = as({}, { limiter });
  for (let i = 0; i < AUTH_LIMIT.max * 2; i++) await appStatusGet(get(), deps);
  // the key src/server/auth-api.ts counts under still has its whole minute
  expect(limiter.limit("auth:ip:203.0.113.9", AUTH_LIMIT.max, AUTH_LIMIT.windowMs, undefined, AUTH_LIMIT.max)).toBe(true);
});
