// What /dev/forwarded shows: the forwarding headers one request arrived with, and the client address and site host
// the server takes from them (clientIp and siteHost in http.ts). It is for measuring the platform's proxy once the
// site is deployed (docs/deploy.md, "Step 4 checks"): Railway documents X-Real-IP, X-Forwarded-Host and
// X-Forwarded-Proto, but not what its edge puts in X-Forwarded-For, and the rate limits key on that header. It was
// measured on 4 December 2026 (TRUSTED_PROXY_HOPS in http.ts), and is measured again after any change in front of
// the site.
//
// It shows the person asking only what their own request carried: the forwarding headers listed below, each cut to
// MAX_SHOWN characters, and nothing else of the request (never a cookie, never another header). The page itself is a
// development page (src/app/dev/forwarded/route.ts), so a deployed site answers 404 there unless GLOBEYEAR_DEV_PAGES
// is "1", which is set only for the minutes the measurement takes.
import "server-only";
import { TRUSTED_PROXY_HOPS, clientIp, siteHost } from "./http";

/** The headers shown: the ones a proxy in front of the site may add or change. */
export const FORWARDED_HEADERS = [
  "host",
  "x-forwarded-for",
  "x-real-ip",
  "x-forwarded-host",
  "x-forwarded-proto",
  "forwarded",
  "cf-connecting-ip",
  "x-railway-edge",
] as const;

/** The most characters of one header shown. */
export const MAX_SHOWN = 300;

/** The most X-Forwarded-For entries listed one by one. */
const MAX_ENTRIES = 20;

export type ForwardedReport = {
  headers: Record<(typeof FORWARDED_HEADERS)[number], string | null>;
  /** The X-Forwarded-For entries, right-most first: entry n (from 1) is what TRUSTED_PROXY_HOPS = n would take. */
  forwardedForFromRight: string[];
  trustedProxyHops: number;
  clientIp: string;
  siteHost: string;
};

const cut = (value: string | null) => (value === null ? null : value.slice(0, MAX_SHOWN));

export function forwardedReport(request: Request): ForwardedReport {
  const headers = Object.fromEntries(FORWARDED_HEADERS.map((name) => [name, cut(request.headers.get(name))])) as ForwardedReport["headers"];
  const xff = request.headers.get("x-forwarded-for");
  const entries = xff === null ? [] : xff.split(",").map((e) => e.trim().slice(0, 64));
  return {
    headers,
    forwardedForFromRight: entries.reverse().slice(0, MAX_ENTRIES),
    trustedProxyHops: TRUSTED_PROXY_HOPS,
    clientIp: clientIp(request.headers),
    siteHost: siteHost(request).slice(0, MAX_SHOWN),
  };
}
