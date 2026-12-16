// What the app asks the site at its start (src/status.ts): whether this version still works, and who is signed in.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Device } from "@/lib/device";
import { UpdateScreen } from "../src/UpdateScreen";
import { isTooOld } from "../src/status";

// each test is a start of the app of its own: the last answer is also held in memory
let web: Device;
let setDevice: (next: Device) => void;
let askStatus: typeof import("../src/status").askStatus;
let keptStatus: typeof import("../src/status").keptStatus;
/** A server that answers `body` with `status`. */
const server = (body: unknown, status = 200) => setDevice({ ...web, kind: "app", send: async () => new Response(JSON.stringify(body), { status }) });

const FIRST = { minVersion: "1.0.0", signIn: true, signedIn: false };

beforeEach(async () => {
  vi.resetModules();
  ({ askStatus, keptStatus } = await import("../src/status"));
  const own = await import("@/lib/device");
  setDevice = own.setDevice;
  web = own.device();
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

test.each([
  ["1.2.0", "1.10.0", true],
  ["1.10.0", "1.2.0", false],
  ["1.2.0", "1.2.0", false],
  ["1.9.9", "2.0.0", true],
  ["2.0.0", "1.9.9", false],
  ["1.0.0", "1.0.1", true],
])("version %s against an oldest of %s: too old is %s", (version, min, tooOld) => {
  expect(isTooOld(version, min)).toBe(tooOld);
});

test.each(["", "2", "2.0", "two", "2.0.0-beta"])("an oldest version that reads as none (%j) locks nobody out", (min) => {
  expect(isTooOld("1.0.0", min)).toBe(false);
});

test("before any answer the app plays, signed out", () => {
  expect(keptStatus()).toEqual(FIRST);
});

test("an answer is given back and kept for the next start", async () => {
  const answer = { minVersion: "2.0.0", signIn: true, signedIn: true };
  server(answer);
  expect(await askStatus()).toEqual(answer);
  expect(keptStatus()).toEqual(answer);
  // the next start has only what was stored
  vi.resetModules();
  expect((await import("../src/status")).keptStatus()).toEqual(answer);
});

test("without an answer the last one stands", async () => {
  const answer = { minVersion: "1.0.0", signIn: true, signedIn: true };
  server(answer);
  await askStatus();
  setDevice({ ...web, kind: "app", send: () => Promise.reject(new Error("offline")) });
  expect(await askStatus()).toEqual(answer);
  server({ error: "Too many requests", code: "too_many" }, 429);
  expect(await askStatus()).toEqual(answer);
  // a page in the way of the real answer, a hotel's sign-in say
  server("<html>");
  expect(await askStatus()).toEqual(answer);
  server({ minVersion: 2, signIn: "yes" });
  expect(await askStatus()).toEqual(answer);
  expect(keptStatus()).toEqual(answer);
});

test("storage that fails or holds something else is no answer", async () => {
  vi.stubGlobal("localStorage", { getItem: () => "{oops", setItem: () => { throw new Error("full"); } });
  expect(keptStatus()).toEqual(FIRST);
  const answer = { minVersion: "1.0.0", signIn: false, signedIn: false };
  server(answer);
  expect(await askStatus()).toEqual(answer);
});

test("storage that cannot be written still leaves the last answer for as long as the app is open", async () => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => { throw new Error("full"); } });
  const answer = { minVersion: "2.0.0", signIn: true, signedIn: true };
  server(answer);
  await askStatus();
  setDevice({ ...web, kind: "app", send: () => Promise.reject(new Error("offline")) });
  expect(await askStatus()).toEqual(answer);
});

test("an answer that comes after a later question was asked is dropped", async () => {
  const waiting: Array<(signedIn: boolean) => void> = [];
  const send = () =>
    new Promise<Response>((resolve) => waiting.push((signedIn) => resolve(new Response(JSON.stringify({ ...FIRST, signedIn })))));
  setDevice({ ...web, kind: "app", send });
  const before = askStatus();
  const after = askStatus(); // the player has signed out
  waiting[1](false);
  expect(await after).toEqual({ ...FIRST, signedIn: false });
  waiting[0](true);
  expect(await before).toEqual({ ...FIRST, signedIn: false });
  expect(keptStatus()).toEqual({ ...FIRST, signedIn: false });
});

test("the update screen says what to do and has one button", () => {
  const page = renderToStaticMarkup(createElement(UpdateScreen));
  expect(page).toContain("Update Globeyear to keep playing");
  expect(page.match(/<a /g)).toHaveLength(1);
  expect(page).toContain("App Store");
});
