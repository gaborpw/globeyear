// What the app asks the site at its start (src/status.ts): whether this version still works, and who is signed in.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { device, setDevice } from "@/lib/device";
import { UpdateScreen } from "../src/UpdateScreen";
import { askStatus, isTooOld, keptStatus } from "../src/status";

const web = device();
/** A server that answers `body` with `status`. */
const server = (body: unknown, status = 200) => setDevice({ ...web, kind: "app", send: async () => new Response(JSON.stringify(body), { status }) });

const FIRST = { minVersion: "1.0.0", signIn: true, signedIn: false };

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) });
});
afterEach(() => {
  setDevice(web);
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

test("the update screen says what to do and has one button", () => {
  const page = renderToStaticMarkup(createElement(UpdateScreen));
  expect(page).toContain("Update Globeyear to keep playing");
  expect(page.match(/<a /g)).toHaveLength(1);
  expect(page).toContain("App Store");
});
