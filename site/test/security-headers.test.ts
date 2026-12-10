// The security headers (src/server/security-headers.ts), the proxy that sends the Content Security Policy
// (src/proxy.ts) and the fixed headers in next.config.ts. The browser tests (e2e/headers.spec.ts) check them on a
// running production server; these check the parts a production server cannot show: the policy `next dev` gets, the
// headers `next dev` leaves out, and that React's one fixed inline script still has the hash the policy allows (the
// theme's own fixed script and its hash are checked in test/theme.test.ts).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { getRewrittenUrl, isRewrite, unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import nextConfig from "../next.config";
import { config, proxy } from "../src/proxy";
import {
  FRAME_ANCESTORS,
  PERMISSIONS_POLICY,
  REACT_SHELL_TIME_SCRIPT,
  REACT_SHELL_TIME_SCRIPT_SHA256,
  THEME_SCRIPT_SHA256,
  contentSecurityPolicy,
  newNonce,
  securityHeaders,
} from "../src/server/security-headers";

afterEach(() => {
  vi.unstubAllEnvs();
});

/** The policy's directives, by name, each with its list of sources. */
function directives(policy: string): Map<string, string[]> {
  return new Map(policy.split(";").map((part) => {
    const [name, ...sources] = part.trim().split(/\s+/);
    return [name, sources];
  }));
}

describe("contentSecurityPolicy", () => {
  test("in production: the site's own scripts, the nonce, and React's shell script and the theme script by hash; no inline, no eval, framed only by itself and petergabor.com", () => {
    const d = directives(contentSecurityPolicy({ nonce: "abc123", dev: false }));
    expect(d.get("default-src")).toEqual(["'self'"]);
    expect(d.get("script-src")).toEqual(["'self'", "'nonce-abc123'", `'sha256-${REACT_SHELL_TIME_SCRIPT_SHA256}'`, `'sha256-${THEME_SCRIPT_SHA256}'`]);
    expect(d.get("style-src")).toEqual(["'self'"]);
    expect(d.get("connect-src")).toEqual(["'self'"]);
    expect(d.get("object-src")).toEqual(["'none'"]);
    expect(d.get("base-uri")).toEqual(["'self'"]);
    expect(d.get("form-action")).toEqual(["'self'"]);
    expect(d.get("frame-ancestors")).toEqual(["'self'", "https://petergabor.com", "https://www.petergabor.com"]);
  });

  test("the sites that may frame the game are exact https origins: no wildcard, no path, no plain http", () => {
    expect(FRAME_ANCESTORS).toEqual(["https://petergabor.com", "https://www.petergabor.com"]);
    for (const origin of FRAME_ANCESTORS) expect(new URL(origin).origin, origin).toBe(origin);
    for (const dev of [true, false]) {
      expect(directives(contentSecurityPolicy({ dev })).get("frame-ancestors"), `API, dev ${dev}`).toEqual(["'self'", ...FRAME_ANCESTORS]);
    }
  });

  test("an API answer, with no nonce, allows no inline script at all", () => {
    expect(directives(contentSecurityPolicy({ dev: false })).get("script-src")).toEqual(["'self'"]);
  });

  test("in development only: eval for React's development build and inline styles for Next.js's overlay", () => {
    const dev = directives(contentSecurityPolicy({ nonce: "abc123", dev: true }));
    expect(dev.get("script-src")).toContain("'unsafe-eval'");
    expect(dev.get("script-src")).not.toContain("'unsafe-inline'");
    expect(dev.get("style-src")).toEqual(["'self'", "'unsafe-inline'"]);
    const prod = contentSecurityPolicy({ nonce: "abc123", dev: false });
    expect(prod).not.toContain("unsafe");
  });

  test("the hash is React's shell script's, and the React that Next.js bundles still writes that exact script", () => {
    expect(createHash("sha256").update(REACT_SHELL_TIME_SCRIPT).digest("base64")).toBe(REACT_SHELL_TIME_SCRIPT_SHA256);
    // Next.js renders with its own copy of React; the experimental one is used with Cache Components
    for (const build of ["react-dom", "react-dom-experimental"]) {
      const file = fileURLToPath(new URL(`../node_modules/next/dist/compiled/${build}/cjs/react-dom-server.node.production.js`, import.meta.url));
      expect(readFileSync(file, "utf8"), build).toContain(JSON.stringify(REACT_SHELL_TIME_SCRIPT));
    }
  });
});

test("a nonce is 32 hex characters (128 random bits), new each time", () => {
  const nonces = new Set(Array.from({ length: 50 }, () => newNonce()));
  expect(nonces.size).toBe(50);
  for (const nonce of nonces) expect(nonce).toMatch(/^[0-9a-f]{32}$/);
});

describe("the fixed headers", () => {
  test("turn off the features the game never uses, and leave the share sheet and the clipboard to Share", () => {
    for (const feature of ["camera", "microphone", "geolocation", "payment", "usb"]) expect(PERMISSIONS_POLICY).toContain(`${feature}=()`);
    expect(PERMISSIONS_POLICY).not.toContain("clipboard");
    // web-share's default is the page's own origin; turning it off would make navigator.share refuse every call
    expect(PERMISSIONS_POLICY).not.toContain("web-share");
  });

  test("Strict-Transport-Security in production only, and never with preload", () => {
    const prod = Object.fromEntries(securityHeaders({ production: true }).map((h) => [h.key, h.value]));
    expect(prod).toEqual({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy": PERMISSIONS_POLICY,
      "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
    });
    const dev = securityHeaders({ production: false }).map((h) => h.key);
    expect(dev).not.toContain("Strict-Transport-Security");
    expect(dev).toHaveLength(3);
    // X-Frame-Options has no form that allows petergabor.com, so it is left out; frame-ancestors does the work
    expect(Object.keys(prod)).not.toContain("X-Frame-Options");
  });

  test("next.config.ts sends them on every address, with HSTS only when built for production, and no X-Powered-By", async () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    vi.stubEnv("NODE_ENV", "production");
    const [prod] = await nextConfig.headers!();
    expect(prod.source).toBe("/:path*");
    expect(prod.headers.map((h) => h.key)).toContain("Strict-Transport-Security");
    vi.stubEnv("NODE_ENV", "development");
    const [dev] = await nextConfig.headers!();
    expect(dev.headers.map((h) => h.key)).not.toContain("Strict-Transport-Security");
  });
});

describe("the proxy", () => {
  const request = (path: string, headers?: Record<string, string>) => new NextRequest(`http://localhost${path}`, { headers });

  test("runs for every page and API address, and not for the build's own files", () => {
    const runsFor = (url: string) => unstable_doesMiddlewareMatch({ config, nextConfig, url });
    for (const url of ["/", "/random", "/credits", "/nope", "/api/daily?date=2027-01-01", "/api/guess", "/dev/globe", "/favicon.ico"]) {
      expect(runsFor(url), url).toBe(true);
    }
    for (const url of ["/_next/static/chunks/a.js", "/_next/static/css/a.css"]) expect(runsFor(url), url).toBe(false);
  });

  test("gives a page a policy with a fresh nonce, on the response and on the request Next.js renders from", () => {
    vi.stubEnv("NODE_ENV", "production");
    // a policy the browser sent is replaced, so its nonce is never the one Next.js uses
    const one = proxy(request("/", { "content-security-policy": "script-src 'nonce-chosen-by-the-client'" }));
    const two = proxy(request("/"));
    const policy = one.headers.get("content-security-policy")!;
    expect(policy).toMatch(/script-src 'self' 'nonce-[0-9a-f]{32}' 'sha256-/);
    expect(policy).not.toBe(two.headers.get("content-security-policy"));
    // NextResponse.next({ request: { headers } }) hands the request headers on as x-middleware-request-<name>
    expect(one.headers.get("x-middleware-request-content-security-policy")).toBe(policy);
    expect(policy).not.toContain("chosen-by-the-client");
  });

  test("gives an API answer the policy with no nonce", () => {
    vi.stubEnv("NODE_ENV", "production");
    const policy = proxy(request("/api/stats?date=2027-01-01")).headers.get("content-security-policy")!;
    expect(directives(policy).get("script-src")).toEqual(["'self'"]);
  });

  test("answers the development pages with the not-found page unless they are on", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("GLOBEYEAR_DEV_PAGES", "");
    for (const path of ["/dev", "/dev/globe", "/dev/globe?lon=0&lat=0"]) {
      const response = proxy(request(path));
      expect(isRewrite(response), path).toBe(true);
      expect(getRewrittenUrl(response), path).toBe("http://localhost/_not-found");
      expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'self' https://petergabor.com https://www.petergabor.com");
    }
    // an address that only starts with the same letters is not a development page
    expect(isRewrite(proxy(request("/developers")))).toBe(false);
    vi.stubEnv("GLOBEYEAR_DEV_PAGES", "1");
    expect(isRewrite(proxy(request("/dev/globe")))).toBe(false);
    vi.stubEnv("GLOBEYEAR_DEV_PAGES", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(isRewrite(proxy(request("/dev/globe")))).toBe(false);
  });
});
