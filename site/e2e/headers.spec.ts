// Hardening and the fixed pages (Task 11 of the site plan), against `next start` on the production build
// (playwright.config.ts): the security headers on every page and every API answer, the game playing under the Content
// Security Policy with no violation, the Credits page, the not-found page, and the development page's 404 in a
// production server started without GLOBEYEAR_DEV_PAGES.
//
// The server Playwright starts always has the development pages on (the globe's tests need /dev/globe), so the last
// test starts a second production server of its own, on a free port, without the flag, and stops it when done.
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:net";
import path from "node:path";
import type { APIResponse, Page } from "@playwright/test";
import { EDGE_ADDRESS, expect, forwardedFor, test } from "./fixtures";

const FOOT = "Borders are approximate, drawn for world scale";
// /random redirects to /era/modern/random since the All eras daily took the home page: the page itself is checked
const PAGES = ["/", "/era/modern", "/era/modern/random", "/credits", "/no-such-page"];

/**
 * Whether the data holds an older era beside the modern one: the home page is then the All eras daily; with the modern
 * era alone it plays the Modern daily in its place.
 */
const ERAS_DIR = path.join(process.cwd(), "data", "eras");
const ALL_ERAS = existsSync(ERAS_DIR) && readdirSync(ERAS_DIR).some((era) => existsSync(path.join(ERAS_DIR, era, "index.json")));

/** Today's date in UTC as YYYY-MM-DD: the server takes it whatever the test machine's zone. */
const today = () => new Date().toISOString().slice(0, 10);

/** The policy's directives, by name, each with its list of sources. */
function directives(policy: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const part of policy.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) map.set(name.toLowerCase(), sources);
  }
  return map;
}

/** Checks the headers every answer must carry, pages and API alike, and returns the policy's directives. */
function expectSecurityHeaders(headers: Record<string, string>, what: string): Map<string, string[]> {
  const policy = headers["content-security-policy"];
  expect(policy, `${what}: Content-Security-Policy`).toBeTruthy();
  const d = directives(policy);
  expect(d.get("default-src"), `${what}: default-src`).toEqual(["'self'"]);
  // Framed only by the site itself and Peter's own site (src/server/security-headers.ts, FRAME_ANCESTORS)
  expect(d.get("frame-ancestors"), `${what}: frame-ancestors`).toEqual(["'self'", "https://petergabor.com", "https://www.petergabor.com"]);
  expect(d.get("object-src"), `${what}: object-src`).toEqual(["'none'"]);
  expect(d.get("base-uri"), `${what}: base-uri`).toEqual(["'self'"]);
  expect(d.get("form-action"), `${what}: form-action`).toEqual(["'self'"]);
  expect(d.get("connect-src"), `${what}: connect-src`).toEqual(["'self'"]);
  // Scripts: the site's own files and, on a page, that answer's nonce and the hashes of fixed inline scripts. No
  // 'unsafe-inline', no eval, no other host.
  const scripts = d.get("script-src") ?? d.get("default-src")!;
  expect(scripts, `${what}: script-src`).not.toContain("'unsafe-inline'");
  expect(scripts, `${what}: script-src`).not.toContain("'unsafe-eval'");
  for (const source of scripts) expect(source, `${what}: script-src source`).toMatch(/^('self'|'nonce-[A-Za-z0-9+/_-]+=*'|'sha256-[A-Za-z0-9+/]+=*')$/);
  expect(headers["x-content-type-options"], `${what}: X-Content-Type-Options`).toBe("nosniff");
  expect(headers["referrer-policy"], `${what}: Referrer-Policy`).toBe("strict-origin-when-cross-origin");
  // No X-Frame-Options: DENY and SAMEORIGIN would refuse petergabor.com, and frame-ancestors replaces it
  expect(headers["x-frame-options"], `${what}: X-Frame-Options`).toBeUndefined();
  const permissions = headers["permissions-policy"];
  expect(permissions, `${what}: Permissions-Policy`).toBeTruthy();
  for (const feature of ["camera", "microphone", "geolocation", "payment", "usb"]) expect(permissions, `${what}: ${feature}`).toContain(`${feature}=()`);
  // Share writes to the clipboard: that must stay allowed.
  expect(permissions, `${what}: clipboard-write`).not.toContain("clipboard-write=()");
  expect(headers["x-powered-by"], `${what}: X-Powered-By`).toBeUndefined();
  // The server under test is `next start`, so production: HSTS is on, without preload (the domain is not settled).
  expect(headers["strict-transport-security"], `${what}: Strict-Transport-Security`).toBe("max-age=63072000; includeSubDomains");
  return d;
}

/** Every inline script in an HTML page: the nonce attribute it carries (or null), and the SHA-256 of its text. */
function inlineScripts(html: string): Array<{ nonce: string | null; sha256: string }> {
  return [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
    .filter((m) => !/\bsrc=/.test(m[1]))
    .map((m) => ({ nonce: /\bnonce="([^"]*)"/.exec(m[1])?.[1] ?? null, sha256: createHash("sha256").update(m[2]).digest("base64") }));
}

test.describe("security headers", () => {
  for (const pagePath of PAGES) {
    test(`${pagePath} answers with the security headers, and each inline script carries the policy's nonce or has its hash in it`, async ({ request }) => {
      const first = await request.get(pagePath);
      expect(first.status()).toBe(pagePath === "/no-such-page" ? 404 : 200);
      const d = expectSecurityHeaders(first.headers(), pagePath);
      const scriptSources = d.get("script-src") ?? [];
      const nonce = /^'nonce-(.+)'$/.exec(scriptSources.find((s) => s.startsWith("'nonce-")) ?? "")?.[1];
      expect(nonce, `${pagePath}: a nonce in script-src`).toBeTruthy();
      const scripts = inlineScripts(await first.text());
      expect(scripts.filter((s) => s.nonce === nonce).length, `${pagePath}: Next.js's inline scripts, with the nonce`).toBeGreaterThan(0);
      for (const script of scripts) {
        if (script.nonce !== nonce) expect(scriptSources, `${pagePath}: an inline script without the nonce`).toContain(`'sha256-${script.sha256}'`);
      }
      // a nonce is good for one answer only
      const second = await request.get(pagePath);
      const again = directives(second.headers()["content-security-policy"]).get("script-src") ?? [];
      expect(again).not.toContain(`'nonce-${nonce}'`);
    });
  }

  test("every API route answers with the security headers, on success and on error", async ({ request }) => {
    const answers: Array<[string, APIResponse]> = [];
    answers.push(["GET /api/daily", await request.get(`/api/daily?date=${today()}`)]);
    const random = await request.post("/api/random", { data: {} });
    answers.push(["POST /api/random", random]);
    expect(random.status()).toBe(200);
    const { puzzleId } = await random.json();
    answers.push(["GET /api/puzzle/{id}/map", await request.get(`/api/puzzle/${puzzleId}/map`)]);
    answers.push(["GET /api/puzzle/{id}/names", await request.get(`/api/puzzle/${puzzleId}/names`)]);
    answers.push(["GET /api/puzzle/{unknown}/names", await request.get("/api/puzzle/00000000-0000-4000-8000-000000000000/names")]);
    answers.push(["POST /api/guess (bad body)", await request.post("/api/guess", { data: { puzzleId, year: 19.5 } })]);
    answers.push(["GET /api/stats", await request.get(`/api/stats?date=${today()}`)]);
    answers.push(["GET /api/health", await request.get("/api/health")]);
    answers.push(["POST /api/ref", await request.post("/api/ref", { data: { tag: "e2e-headers" } })]);
    expect(answers.map(([, r]) => r.status())).toEqual([200, 200, 200, 200, 404, 400, 200, 200, 204]);
    for (const [what, response] of answers) expectSecurityHeaders(response.headers(), what);
  });

  // Railway asks /api/health before it sends players to a new deployment (docs/deploy.md). It must answer every time:
  // more checks than the 300 a minute the new-puzzle limit allows from one address (src/server/ratelimit.ts) all
  // answer 200, and none sets a cookie (it makes no player).
  test("/api/health answers { ok: true }, no-store and no cookie, and is not rate limited", async ({ request }) => {
    for (let i = 0; i < 310; i++) {
      const response = await request.get("/api/health");
      expect(response.status(), `check ${i + 1}`).toBe(200);
      if (i === 0) {
        expect(await response.json()).toEqual({ ok: true });
        expect(response.headers()["cache-control"]).toBe("private, no-store");
        expect(response.headers()["set-cookie"]).toBeUndefined();
      }
    }
  });

  test("the image optimizer is off: /_next/image answers 404 and fetches nothing for the client", async ({ request }) => {
    const random = await request.post("/api/random", { data: {} });
    const { puzzleId } = await random.json();
    for (const target of ["/favicon.ico", `/api/puzzle/${puzzleId}/names`]) {
      const answer = await request.get(`/_next/image?url=${encodeURIComponent(target)}&w=640&q=75`);
      expect(answer.status(), target).toBe(404);
    }
  });

  test("the site's own script, style and data files are served with nosniff", async ({ page }) => {
    const files: Array<{ url: string; nosniff: string | undefined }> = [];
    page.on("response", (r) => {
      if (r.url().includes("/_next/static/")) files.push({ url: r.url(), nosniff: r.headers()["x-content-type-options"] });
    });
    await page.goto("/credits");
    await page.waitForLoadState("networkidle");
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) expect(file.nosniff, file.url).toBe("nosniff");
  });
});

/** Collects what the Content Security Policy refuses, and any error the page logs, until the test reads it. */
async function watchForTrouble(page: Page): Promise<() => Promise<string[]>> {
  const trouble: string[] = [];
  // with the address it came from: for a resource that failed to load, the resource's own
  page.on("console", (m) => { if (m.type() === "error") trouble.push(`console: ${m.text()}${m.location().url ? ` (${m.location().url})` : ""}`); });
  page.on("pageerror", (e) => trouble.push(`page error: ${e.message}`));
  // runs in every page before its own scripts, so a refusal during loading is seen too
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      console.error(`CSP violation: ${e.violatedDirective} blocked ${e.blockedURI || "(inline)"} at ${e.sourceFile}:${e.lineNumber}`);
    });
  });
  return async () => trouble.slice();
}

test.describe("the game under the policy", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("a full round, Share, Stats, How to play, a random year and Credits run with no policy violation and no error", async ({ page }) => {
    const troubles = await watchForTrouble(page);

    // the Modern daily's own page; the home page, the All eras daily, is visited at the end
    await page.goto("/era/modern");
    const help = page.getByRole("dialog", { name: "How to play" });
    await expect(help).toBeVisible();
    await help.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");
    // the globe is drawn: the canvas has a picture
    await expect.poll(() => page.evaluate(() => {
      const c = document.querySelector("canvas");
      if (!c || !c.width) return 0;
      const data = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < data.length; i += 4 * 13) if (data[i] === 255) n++;
      return n;
    }), { timeout: 15_000 }).toBeGreaterThan(0);

    await page.getByRole("textbox", { name: "Year" }).fill("1975");
    const answer = page.waitForResponse((r) => r.url().endsWith("/api/guess"));
    await page.getByRole("button", { name: "Guess" }).click();
    expect((await answer).status()).toBe(200);
    const reveal = page.getByRole("region", { name: "Your result" });
    await expect(reveal).toBeVisible();

    // Share writes to the clipboard from a tap: the Permissions-Policy must leave that allowed
    await reveal.getByRole("button", { name: "Share" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Globeyear Modern #");

    await page.getByRole("button", { name: "Stats" }).click();
    const stats = page.getByRole("dialog", { name: "Your stats" });
    await expect(stats).toBeVisible();
    await expect(stats.getByText("Played", { exact: true })).toBeVisible();
    await stats.getByRole("button", { name: "Close" }).click();
    await expect(stats).toBeHidden();

    await page.getByRole("button", { name: "How to play" }).click();
    await expect(help).toBeVisible();
    await help.getByRole("button", { name: "Close" }).click();
    await expect(help).toBeHidden();

    await page.getByRole("button", { name: "Play a random year" }).click();
    await expect(page).toHaveURL(/\/random$/);
    await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("");

    await page.getByRole("link", { name: "Credits" }).click();
    await expect(page).toHaveURL(/\/credits$/);
    await expect(page.getByRole("heading", { level: 1, name: "Credits" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Credits" })).toBeVisible();
    // "Play today's puzzle" goes home: to the All eras daily, its How to play opening once more; or, with the modern
    // era alone in the data, to the Modern daily in its place, played above and with How to play seen
    await page.getByRole("main").getByRole("link", { name: "Play today's puzzle" }).click();
    await expect(page).toHaveURL(/\/$/);
    if (ALL_ERAS) {
      await expect(page.getByTestId("era-line")).toContainText("All eras");
      await expect(help).toBeVisible();
    } else {
      // one era held: the line names no era, only the day
      await expect(page.getByTestId("era-line")).toHaveText(/^Daily #\d+$/);
      await expect(page.getByRole("region", { name: "Your result" })).toBeVisible();
      await expect(help).toBeHidden();
    }

    // with the modern era alone, the home page's ask for the All eras day is answered not_found (README, `&era=all`)
    // before it plays the Modern daily, and the browser logs that 404: the one trouble allowed then
    const expected = (t: string) => !ALL_ERAS && /status of 404 .*\/api\/day\?(.*&)?era=all(&|\)$)/.test(t);
    expect((await troubles()).filter((t) => !expected(t))).toEqual([]);
  });
});

/** Cliopatria's credit, as the data build writes it into dist/eras/CREDITS.md and each era's index.json. */
const CLIOPATRIA_CREDIT =
  'Borders before 1880: Cliopatria v0.2.2, Seshat Global History Databank (Bennett et al., "Cliopatria - A geospatial database of world-wide political entities from 3400BCE to 2024CE", Scientific Data 12, 247, 2025, doi:10.1038/s41597-025-04516-9), CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), https://github.com/Seshat-Global-History-Databank/cliopatria. Changed by Globeyear: clipped to Natural Earth\'s coastline, simplified, recoloured (colonies in their empire\'s colour), with some names corrected, and grouped into maps; land with no recorded polity drawn from Natural Earth (public domain).';

test.describe("the fixed pages", () => {
  test("Credits names the sources and their licences, says borders are approximate, gives the rules, and links back to the game", async ({ page }) => {
    const response = await page.goto("/credits");
    expect(response?.status()).toBe(200);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1, name: "Credits" })).toBeVisible();
    await expect(main).toContainText(FOOT);
    await expect(main.getByRole("link", { name: "Natural Earth", exact: true })).toHaveAttribute("href", "https://www.naturalearthdata.com/");
    await expect(main.getByRole("link", { name: "terms of use" })).toHaveAttribute("href", "https://www.naturalearthdata.com/about/terms-of-use/");
    await expect(main).toContainText("public domain");
    // Cliopatria's credit line, word for word as the data build has it (CLIOPATRIA_CREDIT, src/compile-eras.ts at the
    // root), with its two addresses as links; historical-basemaps is no longer named
    await expect(main).toContainText(CLIOPATRIA_CREDIT);
    await expect(main.getByRole("link", { name: "https://creativecommons.org/licenses/by/4.0/" })).toHaveAttribute("href", "https://creativecommons.org/licenses/by/4.0/");
    await expect(main.getByRole("link", { name: "https://github.com/Seshat-Global-History-Databank/cliopatria" })).toHaveAttribute(
      "href",
      "https://github.com/Seshat-Global-History-Databank/cliopatria",
    );
    await expect(main).not.toContainText("historical-basemaps");
    // Peter, 4 December 2026: the repository stays private, so the page promises no publication
    await expect(main).not.toContainText("GPL");
    await expect(main).toContainText("The border data and the code that builds it are not published, so that every puzzle's answer stays secret.");
    for (const rule of ["front lines", "occupations", "takes no position", "lighter tint", "own colour", "too small"]) await expect(main).toContainText(rule);
    // no link to the repository: it is private until Peter makes it public
    expect(await main.locator('a[href*="gaborpw"], a[href*="globeyear"]').count()).toBe(0);
    await expect(main.getByRole("link", { name: "Play today's puzzle" })).toHaveAttribute("href", "/");
    await expect(page.getByRole("contentinfo")).toContainText(FOOT);
  });

  test("an unknown address answers 404 with the not-found page, a link home and the foot line", async ({ page }) => {
    const response = await page.goto("/no-such-page");
    expect(response?.status()).toBe(404);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
    await expect(main.getByRole("link", { name: "Play today's puzzle" })).toHaveAttribute("href", "/");
    const foot = page.getByRole("contentinfo");
    await expect(foot).toContainText(FOOT);
    await expect(foot.getByRole("link", { name: "Credits" })).toHaveAttribute("href", "/credits");
  });

  // Read from the HTML, not a browser: a round's page in a browser asks the API for a puzzle, and each puzzle counts
  // against the per-address rate limit (300 a minute). Each test now has an address of its own (e2e/fixtures.ts), but
  // the HTML is all this test needs.
  test("the foot line and its Credits link are in every page's HTML, the round's pages included", async ({ request }) => {
    for (const pagePath of ["/", "/era/modern/random", "/credits", "/no-such-page"]) {
      const html = await (await request.get(pagePath)).text();
      // Then the Privacy link (React may mark the text join with an empty comment), and the account link, rendered per
      // request (src/app/layout.tsx, AccountLink), so its Suspense placeholder may follow; with sign-in off, as on this
      // server, it fills in nothing.
      expect(html, pagePath).toMatch(
        new RegExp(`<footer class="foot">${FOOT} · <a href="/credits">Credits</a> (<!-- -->)?· <a href="/privacy">Privacy</a>(<!--\\$\\?--><template id="B:\\d+"></template><!--/\\$-->)?</footer>`),
      );
    }
  });
});

/** A TCP port nothing is listening on right now. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => (typeof address === "object" && address ? resolve(address.port) : reject(new Error("no port"))));
    });
  });
}

test.describe("the forwarded-headers page", () => {
  // The server under test has the development pages on, so /dev/forwarded answers: with this test's own client address
  // (e2e/fixtures.ts) in X-Forwarded-For before the edge's, the address the rate limits use, and none of the request's
  // other headers.
  test("/dev/forwarded shows the forwarding headers and the client address the server takes, and nothing else", async ({ request, clientAddress }) => {
    const response = await request.get("/dev/forwarded", { headers: { "X-Forwarded-Host": "globeyear.example", Cookie: "probe=secret-value" } });
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toBe("private, no-store");
    const report = await response.json();
    expect(report.headers["x-forwarded-for"]).toBe(forwardedFor(clientAddress));
    expect(report.forwardedForFromRight).toEqual([EDGE_ADDRESS, clientAddress]);
    expect(report.clientIp).toBe(clientAddress);
    expect(report.trustedProxyHops).toBe(2);
    expect(report.siteHost).toBe("globeyear.example");
    expect(JSON.stringify(report)).not.toContain("secret-value");
    expectSecurityHeaders(response.headers(), "/dev/forwarded");
  });
});

test.describe("the development page in production", () => {
  test("/dev/globe and /dev/forwarded answer 404, with the not-found page and no map or headers, when the server runs without GLOBEYEAR_DEV_PAGES", async () => {
    test.setTimeout(90_000);
    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: "production",
      PLAYER_COOKIE_SECRET: randomBytes(32).toString("base64url"),
      DAILY_EPOCH: process.env.DAILY_EPOCH || new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10),
      // sign-in is on by default and would need a Resend key to start; this server checks the development pages only
      SIGN_IN: "off",
    };
    delete env.GLOBEYEAR_DEV_PAGES;
    const next = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
    const server = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(port)], { env, stdio: "ignore" });
    try {
      await expect.poll(async () => {
        try {
          return (await fetch(`${base}/credits`)).status;
        } catch {
          return 0;
        }
      }, { timeout: 60_000, intervals: [250] }).toBe(200);

      for (const devPath of ["/dev/globe", "/dev/globe?lon=0&lat=0", "/dev/forwarded"]) {
        const response = await fetch(`${base}${devPath}`);
        expect(response.status, devPath).toBe(404);
        const html = await response.text();
        expect(html).toContain("Page not found");
        expect(html).not.toContain("Topology");
        expect(html).not.toContain("x-forwarded-for");
        const headers = Object.fromEntries(response.headers.entries());
        expectSecurityHeaders(headers, devPath);
      }
    } finally {
      server.kill();
    }
  });
});
