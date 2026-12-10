// The security headers on every answer the site gives (Task 11 of the site plan), in one place. Two files apply them:
//
// - next.config.ts sends the fixed ones (securityHeaders) with every answer: pages, the API, the site's own script and
//   style files, and the not-found page.
// - src/proxy.ts sends the Content Security Policy (contentSecurityPolicy), because a page's policy holds a nonce that
//   is new for each answer. Next.js reads that nonce from the policy and puts it on the inline scripts it writes into
//   the page (the bootstrap and the page's data), so they run and no other inline script can.
//
// No import here may need the server or the browser: next.config.ts, the proxy and the unit tests all load this file.

/** Two years, in seconds: how long a browser keeps to HTTPS for the site once it has seen the header. */
const HSTS_MAX_AGE = 63_072_000;

/**
 * Browser features the game never uses, turned off for the page and anything it might embed. Share opens the device's
 * share sheet, or else writes to the clipboard, from a tap: web-share and clipboard-write are left out, so each keeps
 * its default (the page's own origin may use it, nothing it embeds). Only features Chrome recognises are listed: it
 * reports any other in the console.
 */
const FEATURES_OFF = [
  "accelerometer",
  "autoplay",
  "bluetooth",
  "browsing-topics",
  "camera",
  "display-capture",
  "geolocation",
  "gyroscope",
  "hid",
  "idle-detection",
  "magnetometer",
  "microphone",
  "midi",
  "payment",
  "publickey-credentials-get",
  "screen-wake-lock",
  "serial",
  "usb",
  "xr-spatial-tracking",
];

export const PERMISSIONS_POLICY = FEATURES_OFF.map((feature) => `${feature}=()`).join(", ");

/**
 * One of the two inline scripts a page's prerendered shell holds, which cannot carry the nonce: React writes it,
 * always this exact text, into a prerendered shell that has parts still to come (react-dom's shellTimeRuntimeScript).
 * It notes when the shell was first painted, so React can pace how it shows the parts that follow.
 */
export const REACT_SHELL_TIME_SCRIPT = "requestAnimationFrame(function(){$RT=performance.now()});";

/**
 * The SHA-256 of REACT_SHELL_TIME_SCRIPT, in base64. A hash in the policy allows a script with exactly that text and
 * nothing else; test/security-headers.test.ts checks it against the text and against the React that Next.js bundles,
 * and the browser tests check that no other inline script in a page goes without the nonce.
 */
export const REACT_SHELL_TIME_SCRIPT_SHA256 = "7mu4H06fwDCjmnxxr/xNHyuQC6pLTHr4M2E4jXw5WZs=";

/**
 * The SHA-256, in base64, of the site's own fixed inline script, THEME_SCRIPT in src/game/theme.ts: the one in every
 * page's <head> that puts the player's light or dark choice on the page, and in the browser's bar, before the page is
 * drawn. Like React's, it is in the
 * prerendered shell and cannot carry a nonce, so the policy allows exactly its text (test/theme.test.ts checks the hash
 * against the text). A change to the script changes the hash: the unit test then fails until this is updated.
 */
export const THEME_SCRIPT_SHA256 = "dQh9Z+gYUzDI1EnRCsct307gkxQ9nAouJSKfTLY9QQQ=";

/**
 * The other sites allowed to show the game in a frame (an <iframe>): Peter's own site, petergabor.com, with and without
 * www (Peter, 9 December 2026: "Yes, allow embed"). Each is an exact https origin, with no wildcard, so no other host
 * or subdomain and no plain-http page may frame the site. Inside such a frame the site is a third party: the player
 * cookie is kept there only because it is partitioned (player.ts), and the session cookie is not, so no one signs in
 * there (site/README.md, "Shown in a frame on petergabor.com").
 */
export const FRAME_ANCESTORS = ["https://petergabor.com", "https://www.petergabor.com"] as const;

/**
 * The Content Security Policy for one answer.
 *
 * - `nonce`: the page's own, made fresh by the proxy for each answer; API answers hold no HTML and get none.
 * - `dev`: `next dev` only. React's development build needs eval (it rebuilds server error stacks in the browser), and
 *   Next.js's development overlay writes inline styles. Never in production.
 *
 * Scripts come only from the site itself ('self': the files under /_next/static), carry the nonce, or are one of two
 * fixed inline scripts (by their hashes): React's shell script and the theme script. There is no 'unsafe-inline' and no 'strict-dynamic': with 'strict-dynamic',
 * browsers ignore 'self', and the page's script files, which a prerendered shell lists without a nonce, would be
 * refused. Styles are the site's own CSS files: the game sets colours and sizes from script
 * through the style object (CSSOM), which a policy does not govern, and writes no inline style into the HTML.
 * The globe is drawn on a canvas, so images need nothing beyond 'self' (the default).
 *
 * Framing: only the site itself and FRAME_ANCESTORS may show it in a frame; every other site's frame is refused.
 */
export function contentSecurityPolicy({ nonce, dev }: { nonce?: string; dev: boolean }): string {
  const scripts = ["'self'"];
  if (nonce) scripts.push(`'nonce-${nonce}'`, `'sha256-${REACT_SHELL_TIME_SCRIPT_SHA256}'`, `'sha256-${THEME_SCRIPT_SHA256}'`);
  if (dev) scripts.push("'unsafe-eval'");
  const styles = dev ? ["'self'", "'unsafe-inline'"] : ["'self'"];
  const directives: Array<[string, string[]]> = [
    ["default-src", ["'self'"]],
    ["script-src", scripts],
    ["style-src", styles],
    // fetch() to the site's own /api only. In development 'self' also covers the reload socket on the same host.
    ["connect-src", ["'self'"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
    ["frame-ancestors", ["'self'", ...FRAME_ANCESTORS]],
  ];
  return directives.map(([name, sources]) => `${name} ${sources.join(" ")}`).join("; ");
}

/** A nonce for one answer: 16 random bytes as hex (32 characters), from the platform's secure random source. */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The fixed headers every answer carries. Strict-Transport-Security only in production: `next dev` runs on plain
 * http://localhost, where it would mean nothing, and it is never sent with `preload` while the domain is not settled.
 * There is no X-Frame-Options: it has no form that allows a named other site (DENY and SAMEORIGIN are all it has), and
 * a browser that knows the policy's frame-ancestors, as every current one does, follows that and ignores it.
 */
export function securityHeaders({ production }: { production: boolean }): Array<{ key: string; value: string }> {
  const headers = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: PERMISSIONS_POLICY },
  ];
  if (production) headers.push({ key: "Strict-Transport-Security", value: `max-age=${HSTS_MAX_AGE}; includeSubDomains` });
  return headers;
}
