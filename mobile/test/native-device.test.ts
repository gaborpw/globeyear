// The app's way to the API (src/native-device.ts): what it hands to iOS's networking, and that the answer reads like a
// fetch's, errors included.
import type { HttpOptions, HttpResponse } from "@capacitor/core";
import { afterEach, expect, test, vi } from "vitest";
import { nativeDevice } from "../src/native-device";

afterEach(() => void vi.useRealTimers());

/** The parts of iOS the tests do not look at. */
const phone = { share: async () => ({}), haptics: { selectionStart: async () => {}, selectionChanged: async () => {}, impact: async () => {}, notification: async () => {} } };

/** A device over a network that gives `answer` to everything and keeps what it was asked. */
function over(answer: Partial<HttpResponse>) {
  const request = vi.fn(async (_: HttpOptions): Promise<HttpResponse> => ({ status: 200, data: {}, headers: {}, url: "", ...answer }));
  return { request, app: nativeDevice({ ...phone, api: "https://x.test", version: "1.0.0", request }) };
}

test("a guess goes to the site as JSON, with the app's version and a 15 second limit", async () => {
  const { request, app } = over({});
  await app.send("/api/guess", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ year: 1914 }) });
  expect(request).toHaveBeenCalledExactlyOnceWith({
    url: "https://x.test/api/guess",
    method: "POST",
    headers: { "content-type": "application/json", "x-globeyear-app": "1.0.0" },
    data: { year: 1914 },
    connectTimeout: 15_000,
    readTimeout: 15_000,
  });
});

test("a question carries no body", async () => {
  const { request, app } = over({});
  await app.send("/api/day?date=2026-12-15&era=all");
  expect(request.mock.calls[0][0]).toMatchObject({ url: "https://x.test/api/day?date=2026-12-15&era=all", method: "GET" });
  expect(request.mock.calls[0][0]).not.toHaveProperty("data");
});

test("an API error keeps its status and its code", async () => {
  const { app } = over({ status: 410, data: { code: "puzzle_retired" } });
  const response = await app.send("/api/guess", { method: "POST", body: "{}" });
  expect(response.ok).toBe(false);
  expect(response.status).toBe(410);
  expect(await response.json()).toEqual({ code: "puzzle_retired" });
});

test("an answer that is not JSON is not read as JSON", async () => {
  const { app } = over({ status: 502, data: "<html>Bad gateway</html>" });
  const response = await app.send("/api/stats");
  expect(response.status).toBe(502);
  await expect(response.json()).rejects.toThrow();
});

test("no connection rejects, as fetch does", async () => {
  const app = nativeDevice({ ...phone, api: "https://x.test", version: "1.0.0", request: async () => Promise.reject(new Error("offline")) });
  await expect(app.send("/api/stats")).rejects.toThrow("offline");
});

test("share links name the site, not the app's own address", () => {
  const { app } = over({});
  expect(app.kind).toBe("app");
  expect(app.siteOrigin()).toBe("https://globeyear.com");
});

/** A device whose sharing and haptics are `over`. */
const having = (over: Partial<typeof phone>) => nativeDevice({ ...phone, ...over, api: "https://x.test", version: "1.0.0", request: async () => ({ status: 200, data: {}, headers: {}, url: "" }) });

test("Share hands the whole text to iOS's own sheet, with nothing beside it", async () => {
  const share = vi.fn(async () => ({ activityType: "com.apple.UIKit.activity.Message" }));
  expect(await having({ share }).share!("Daily #12\nhttps://globeyear.com\n#globeyear")).toBe("shared");
  expect(share).toHaveBeenCalledExactlyOnceWith({ text: "Daily #12\nhttps://globeyear.com\n#globeyear" });
});

test("a share sheet the player closed is cancelled, and one that failed is an error", async () => {
  expect(await having({ share: () => Promise.reject(new Error("Share canceled")) }).share!("x")).toBe("cancelled");
  await expect(having({ share: () => Promise.reject(new Error("Error sharing item")) }).share!("x")).rejects.toThrow("Error sharing item");
});

test("the slider ticks at most once every 40 ms, however fast it moves", () => {
  vi.useFakeTimers();
  const selectionChanged = vi.fn(async () => {});
  const app = having({ haptics: { ...phone.haptics, selectionChanged } });
  // a year every 10 ms for 200 ms: 0, 40, 80, 120, 160
  for (let ms = 0; ms < 200; ms += 10) {
    app.haptic("tick");
    vi.advanceTimersByTime(10);
  }
  expect(selectionChanged).toHaveBeenCalledTimes(5);
});

test("Guess is a firm tap and a 100 a success, and a phone without haptics changes nothing", async () => {
  const impact = vi.fn(() => Promise.reject(new Error("none")));
  const notification = vi.fn(() => Promise.reject(new Error("none")));
  const app = having({ haptics: { ...phone.haptics, impact, notification } });
  app.haptic("guess");
  expect(impact).toHaveBeenCalledExactlyOnceWith({ style: "MEDIUM" });
  app.haptic("perfect");
  expect(notification).toHaveBeenCalledExactlyOnceWith({ type: "SUCCESS" });
  // a refusal left unhandled would fail this run
  await new Promise((done) => setTimeout(done, 0));
});
