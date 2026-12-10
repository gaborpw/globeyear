// The request checks every game API route shares: the answer's headers, the checks on a POST (its content type and
// where it came from), reading a body with a size cap, and the client's address for the rate limits.
// Its own module so the route handlers (src/server/api.ts) stay short and these rules live, and are tested, in one place.
//
// What "the site's own origin" is. A POST whose Origin header is present must come from a page of this site. The
// comparison is by host (name and port), the way Next.js checks the Origin of its own Server Actions
// (next/dist/server/app-render/action-handler.js): the Origin's host must equal the first X-Forwarded-Host entry when
// the request has one, and otherwise the Host header. The request's own URL is not used, because `next start` builds
// it from the address the server listens on and the X-Forwarded-Proto header, not from what the browser asked for
// (next/dist/server/lib/router-utils/resolve-routes.js): behind Railway's proxy it would name the container, never
// the site. Railway's proxy sets X-Forwarded-Host to the host the browser asked for, and overwrites any the client
// sent: Railway's page (docs.railway.com/networking/public-networking/specs-and-limits) says only that the header
// identifies the original host, but a request that sent `X-Forwarded-Host: example.com` to the test address on
// 4 December 2026 arrived with the Railway host (docs/deploy.md, "Measuring the forwarded headers"). Without a proxy,
// Next.js sets it from Host.
// The scheme is not compared: the proxy ends TLS, so the server may see http where the browser sent https.
// A page on another site cannot set Host or X-Forwarded-Host on a browser's request (a custom header needs a CORS
// preflight, which this site never grants), so a cross-site page cannot make its Origin match.
import "server-only";
import { isIP } from "node:net";
import { ApiError, NO_STORE } from "./errors";

export { NO_STORE };

/** The largest request body read, in bytes: 2 KB. A guess is about 120 bytes. */
export const MAX_BODY_BYTES = 2048;

/** A JSON answer with `status` that no cache keeps. */
export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": NO_STORE } });
}

/** The host this request was sent to, lower case: the first X-Forwarded-Host entry, else Host, else the URL's host. */
export function siteHost(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-host")?.split(",")[0].trim();
  const host = forwarded || request.headers.get("host")?.trim() || new URL(request.url).host;
  return host.toLowerCase();
}

/** True for a media type of application/json, with any parameters (`application/json; charset=utf-8`). */
function isJson(contentType: string | null): boolean {
  if (contentType === null) return false;
  return contentType.split(";")[0].trim().toLowerCase() === "application/json";
}

/** True when the request has no Origin header, or one whose host is this site's (see the top of this file). */
function fromThisSite(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) return true;
  let host: string;
  try {
    // "null" (a sandboxed page, a file) and anything else that is not an address fail here.
    host = new URL(origin).host;
  } catch {
    return false;
  }
  return host !== "" && host === siteHost(request);
}

/**
 * Refuses (`bad_request`) a POST that is not `application/json` or whose Origin is another site's. This is the
 * protection against another site's page making a player's browser post here with the player cookie, which is
 * SameSite=None (partitioned, so the game plays in a frame on petergabor.com: player.ts): a plain HTML form cannot send
 * application/json, a script on another site that tries needs a CORS preflight, which this site never grants, and a
 * browser always sends the Origin of a cross-site POST.
 */
export function checkPost(request: Request): void {
  if (!isJson(request.headers.get("content-type"))) throw new ApiError("bad_request");
  if (!fromThisSite(request)) throw new ApiError("bad_request");
}

/** Host names that are this machine: a site served from one is a development or test server, reached over http. */
const THIS_MACHINE = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Refuses (`bad_request`) a sign-in POST (send or check a code, sign out, delete) unless it is plainly from a page of
 * this site, more strictly than checkPost (docs/sign-in-design.md, section 8.2):
 *
 * - everything checkPost asks: `application/json`, and an Origin, when present, with this site's host;
 * - that Origin's scheme is https. Unlike the host, the scheme cannot be checked against the request, since the proxy
 *   ends TLS, so it is checked against what the site is: https, except a site on this machine (`next dev`, the
 *   browser tests), which is http;
 * - Sec-Fetch-Site, when present, is `same-origin`: OWASP's first signal against cross-site requests, sent by every
 *   major browser since 2023, and one a page cannot set.
 *
 * A request with neither Origin nor Sec-Fetch-Site (a script, curl) is let through, as checkPost lets it: no browser
 * leaves both out of a POST, so it cannot carry another site's page's request, and the session cookie's SameSite=Lax
 * stays behind both as defence in depth.
 */
export function checkSignInPost(request: Request): void {
  checkPost(request);
  const origin = request.headers.get("origin");
  if (origin !== null) {
    // checkPost has read it as an address with this site's host
    const { protocol, hostname } = new URL(origin);
    const scheme = THIS_MACHINE.has(hostname) ? "http:" : "https:";
    if (protocol !== scheme && protocol !== "https:") throw new ApiError("bad_request");
  }
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite !== "same-origin") throw new ApiError("bad_request");
}

/**
 * The request body as text, refusing (`bad_request`) one over MAX_BODY_BYTES or one that is not UTF-8. A
 * Content-Length over the cap is refused before any of the body is read. The body is then read chunk by chunk and the
 * read stops, and the stream is cancelled, as soon as the bytes read pass the cap, so a body sent with no length
 * (chunked) or a wrong one is never read beyond the chunk that crossed the cap.
 */
export async function readBody(request: Request): Promise<string> {
  const length = request.headers.get("content-length");
  if (length !== null && !(/^[0-9]+$/.test(length) && Number(length) <= MAX_BODY_BYTES)) throw new ApiError("bad_request");
  if (request.body === null) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        throw new ApiError("bad_request");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new ApiError("bad_request");
  }
}

/** JSON text to a value; text that is not JSON is `bad_request`. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError("bad_request");
  }
}

/**
 * How many entries at the right end of X-Forwarded-For the platform's proxies add: the client's address is the
 * entry this far from the right. On Railway it is 2, as measured on the test address on 4 December 2026
 * (docs/deploy.md, "Measuring the forwarded headers"): Railway's edge throws away any X-Forwarded-For the client
 * sent and writes "<client>, <edge>", the address it saw the request come from, then an address of Railway's own
 * that changes with the edge the request came in on (152.233.30.102 on one run, 152.233.40.1 on the next). With 1,
 * every player who came in on one edge would share one key. Entries further left than the client's are whatever an
 * earlier hop or the client wrote, so they are never used: a client that could pick its own key could walk past
 * every limit. Measure again after any change in front of the site (a custom domain, Cloudflare's proxy).
 */
export const TRUSTED_PROXY_HOPS = 2;

/**
 * The eight 16-bit groups of an IPv6 address that `isIP` accepted, or null if it cannot be read. A zone (`%eth0`) is
 * dropped, `::` is expanded, and an IPv4 address in the last 32 bits (`::ffff:203.0.113.5`) becomes two groups.
 * Written here because Node has no parser that gives the groups: `net.SocketAddress` gives the address back only as
 * text, and `net.BlockList` only answers whether an address is in a range.
 */
function ipv6Groups(address: string): number[] | null {
  let text = address.split("%")[0].toLowerCase();
  const dotted = /^(.*:)([0-9]+(?:\.[0-9]+){3})$/.exec(text);
  if (dotted !== null) {
    if (isIP(dotted[2]) !== 4) return null;
    const [a, b, c, d] = dotted[2].split(".").map(Number);
    text = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] === "" ? [] : halves[0].split(":");
  const tail = halves.length === 2 && halves[1] !== "" ? halves[1].split(":") : [];
  // `::` stands for one or more zero groups; without it there must be eight.
  const zeros = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (halves.length === 2 ? zeros < 1 : head.length !== 8) return null;
  const groups = [...head, ...Array<string>(zeros).fill("0"), ...tail];
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => parseInt(g, 16));
}

/**
 * The client's address, as the key of the per-address rate limits: the X-Forwarded-For entry TRUSTED_PROXY_HOPS from
 * the right. Several X-Forwarded-For headers count as one list, in order. When there is no such entry, or it or an
 * entry to its right (the ones the proxies add) is not an IP address, the header did not come the way the platform
 * sends it, and the answer is "unknown", one key shared by every such request. Behind no proxy at all, `next start`
 * sets X-Forwarded-For to the address of the connection, one entry, so every request there is "unknown" (the browser
 * tests send a header shaped like Railway's, e2e/fixtures.ts).
 *
 * An IPv4 address is the key as it is. An IPv6 address counts by its /64: a client is usually given a whole /64 (a
 * home router's network, a cloud server's range), so it could send each request from another address in it and
 * never meet a limit kept per address. The key is the first four groups written as RFC 5952 writes them (lower case,
 * no leading zeros, the zero groups at the end as `::`) with `/64`, as in `2001:db8:0:1::/64`, so every way of writing
 * the same network is one key. An IPv4-mapped IPv6 address (`::ffff:203.0.113.5`) is the IPv4 client it maps, and is
 * keyed as that IPv4 address.
 */
export function clientIp(headers: Headers): string {
  const header = headers.get("x-forwarded-for");
  if (header === null) return "unknown";
  const entries = header.split(",").map((e) => e.trim());
  if (entries.length < TRUSTED_PROXY_HOPS) return "unknown";
  const [entry, ...proxies] = entries.slice(entries.length - TRUSTED_PROXY_HOPS);
  if (!proxies.every((p) => isIP(p) !== 0)) return "unknown";
  const family = isIP(entry);
  if (family === 4) return entry;
  if (family !== 6) return "unknown";
  const groups = ipv6Groups(entry);
  if (groups === null) return "unknown";
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff].join(".");
  }
  // The four groups after the /64 are zero, so the run of zero groups at the end, the one RFC 5952 writes as `::`, is
  // the longest: a run that ends before the fourth group is at most three long. The network's own trailing zero
  // groups join that run.
  const network = groups.slice(0, 4);
  while (network.length > 0 && network[network.length - 1] === 0) network.pop();
  return `${network.map((g) => g.toString(16)).join(":")}::/64`;
}
