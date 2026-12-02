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
// the site. Railway's proxy sets X-Forwarded-Host to the host the browser asked for and overwrites any the client sent
// (docs.railway.com/networking/public-networking/specs-and-limits); without a proxy, Next.js sets it from Host.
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
 * Refuses (`bad_request`) a POST that is not `application/json` or whose Origin is another site's. Together with the
 * player cookie's SameSite=Lax, this is the protection against another site's page making a player's browser post
 * here: a plain HTML form cannot send application/json, and a script on another site that tries needs a CORS
 * preflight, which this site never grants.
 */
export function checkPost(request: Request): void {
  if (!isJson(request.headers.get("content-type"))) throw new ApiError("bad_request");
  if (!fromThisSite(request)) throw new ApiError("bad_request");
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
 * entry this far from the right. 1 is the right-most entry, the one the proxy in front of the server appends, which
 * is what this site trusts. The entries to its left are whatever the client sent, so they are never used: a client
 * that could pick its own key could walk past every limit. Check this on the platform before trusting it (see the
 * Task 7 report: Railway's forum has reports of its edge adding an infrastructure hop after the client's address).
 */
export const TRUSTED_PROXY_HOPS = 1;

/**
 * The client's address, as the key of the per-address rate limits: the X-Forwarded-For entry TRUSTED_PROXY_HOPS from
 * the right. Several X-Forwarded-For headers count as one list, in order. When there is no such entry, or it is not
 * an IP address, the answer is "unknown", one key shared by every such request. (Behind no proxy at all, `next start`
 * sets X-Forwarded-For to the address of the connection.)
 */
export function clientIp(headers: Headers): string {
  const header = headers.get("x-forwarded-for");
  if (header === null) return "unknown";
  const entries = header.split(",").map((e) => e.trim());
  const entry = entries[entries.length - TRUSTED_PROXY_HOPS];
  return entry !== undefined && isIP(entry) !== 0 ? entry : "unknown";
}
