// The app's version of what differs by device (site/src/lib/device.ts).
//
// Requests go out through iOS's own networking (CapacitorHttp), not the web view's fetch: the app's pages are not on
// globeyear.com, so to the web view the API is another site, whose cookies it would not keep. iOS's shared session
// keeps the player and sign-in cookies itself, and no script here ever sees them. A native request has no Origin
// header, which the server takes as it takes any request that is not a browser's (checkPost in site/src/server/http.ts).
import type { HttpOptions, HttpResponse } from "@capacitor/core";
import { ImpactStyle, NotificationType } from "@capacitor/haptics";
import type { HapticsPlugin } from "@capacitor/haptics";
import type { SharePlugin } from "@capacitor/share";
import type { Device } from "@/lib/device";
import { keepProgress, onWake, startDate } from "./open-day";

/** The site's address, as share links and pages opened in the browser give it, whatever server the app talks to. */
const SITE = "https://globeyear.com";
/** How long a request waits before it counts as no connection. iOS would wait ten minutes. */
const TIMEOUT_MS = 15_000;
/** The slider passes many years in a moment: felt at most this often, they are ticks and not a buzz. */
const TICK_MS = 40;

/** What the device is made of: Capacitor's plugins in the app, stand-ins in the tests. */
export type Phone = {
  /** The server the app talks to, with no slash at its end. */
  api: string;
  /** The app's own version, sent with every request. */
  version: string;
  request(options: HttpOptions): Promise<HttpResponse>;
  share: SharePlugin["share"];
  haptics: Pick<HapticsPlugin, "selectionStart" | "selectionChanged" | "impact" | "notification">;
};

export function nativeDevice({ api, version, request, share, haptics }: Phone): Device {
  let lastTick = -Infinity;
  let started = false;
  // a phone with no haptics, or with them switched off, is no reason to stop anything
  const feel = (touch: Promise<void>) => void touch.catch(() => {});
  return {
    kind: "app",
    siteOrigin: () => SITE,
    // the whole text alone, address and all, as the site gives an iPhone (shareDataFor in site/src/lib/share.ts)
    async share(text) {
      try {
        await share({ text });
        return "shared";
      } catch (e) {
        // the plugin's one word for a sheet the player closed (SharePlugin.swift, 9.0.2)
        if (e instanceof Error && e.message === "Share canceled") return "cancelled";
        throw e;
      }
    },
    haptic(kind) {
      if (kind === "guess") return feel(haptics.impact({ style: ImpactStyle.Medium }));
      if (kind === "perfect") return feel(haptics.notification({ type: NotificationType.Success }));
      const now = Date.now();
      if (now - lastTick < TICK_MS) return;
      lastTick = now;
      // iOS gives no tick before selectionStart has been called once
      if (!started) feel(haptics.selectionStart());
      started = true;
      feel(haptics.selectionChanged());
    },
    startDate,
    dayProgress: keepProgress,
    onWake,
    async send(path, init = {}) {
      const headers = new Headers(init.headers);
      headers.set("X-Globeyear-App", version);
      const answer = await request({
        url: api + path,
        method: init.method ?? "GET",
        headers: Object.fromEntries(headers),
        ...(typeof init.body === "string" ? { data: JSON.parse(init.body) as unknown } : {}),
        connectTimeout: TIMEOUT_MS,
        readTimeout: TIMEOUT_MS,
      });
      // JSON arrives parsed and anything else as text; written out again, so the callers read it as a fetch's answer
      const body = typeof answer.data === "string" ? answer.data : JSON.stringify(answer.data);
      return new Response(answer.status === 204 ? null : body, { status: answer.status });
    },
  };
}
