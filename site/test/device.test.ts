// What differs by device (src/lib/device.ts): the website's own version, and that the API, sign-in and sharing all go
// through whichever version is set, so the iPhone app (mobile/) can put its own in.
import { afterEach, expect, test, vi } from "vitest";
import { getStats } from "../src/lib/api";
import { whoAmI } from "../src/lib/auth";
import { device, setDevice } from "../src/lib/device";
import type { Device } from "../src/lib/device";
import { shareOrCopy } from "../src/lib/share";

const web = device();

afterEach(() => {
  setDevice(web);
  vi.unstubAllGlobals();
});

/** A device that answers every request with `body` and keeps the paths asked for. */
function recording(body: (path: string) => unknown): Device & { paths: string[] } {
  const paths: string[] = [];
  return {
    ...web,
    kind: "app",
    paths,
    send: async (path) => {
      paths.push(path);
      return Response.json(body(path));
    },
  };
}

const STATS = {
  daily: { played: 0, current: 0, best: 0, average: null, bestScore: null, buckets: Array(11).fill(0), days: [] },
  random: { played: 0, average: null },
};

test("the site sends same-origin, uncached", async () => {
  const fetched = vi.fn(async () => Response.json({}));
  vi.stubGlobal("fetch", fetched);
  await device().send("/api/stats", { method: "GET" });
  expect(fetched).toHaveBeenCalledExactlyOnceWith("/api/stats", { method: "GET", cache: "no-store", credentials: "same-origin" });
});

test("the site's share links start with the address it is shown at", () => {
  vi.stubGlobal("window", { location: { origin: "https://globeyear.com" } });
  expect(device().siteOrigin()).toBe("https://globeyear.com");
  expect(device().kind).toBe("web");
});

test("the API and sign-in go through the device", async () => {
  const fetched = vi.fn();
  vi.stubGlobal("fetch", fetched);
  const app = recording((path) => (path.startsWith("/api/auth/") ? { email: null } : STATS));
  setDevice(app);
  await getStats("2026-12-15");
  expect(await whoAmI()).toBeNull();
  expect(app.paths).toEqual(["/api/stats?date=2026-12-15", "/api/auth/me"]);
  expect(fetched).not.toHaveBeenCalled();
});

test("a device's own share sheet is used in place of the page's", async () => {
  const share = vi.fn(async () => "cancelled" as const);
  const pageShare = vi.fn();
  vi.stubGlobal("navigator", { share: pageShare, userAgent: "", platform: "", maxTouchPoints: 0 });
  setDevice({ ...web, share });
  expect(await shareOrCopy("Daily #12")).toBe("cancelled");
  expect(share).toHaveBeenCalledExactlyOnceWith("Daily #12");
  expect(pageShare).not.toHaveBeenCalled();
});
