// A shared link's source tag in a real browser, against `next start` and Postgres: the page takes `ref` out of its
// address and sends a tag once, without cookies (src/components/RefCount.tsx), and POST /api/ref counts it
// (src/server/referral.ts). What is stored, the caps and the refusals are tested in test/db/referral.db.test.ts.
import type { Page, Request } from "@playwright/test";
import { expect, test } from "./fixtures";

const isRef = (r: Request) => r.method() === "POST" && new URL(r.url()).pathname === "/api/ref";

/** Every POST /api/ref the page sends from now on. */
function refsSent(page: Page): Request[] {
  const sent: Request[] = [];
  page.on("request", (r) => {
    if (isRef(r)) sent.push(r);
  });
  return sent;
}

test("a link with ?ref= is counted once, without cookies, and the address bar loses the tag", async ({ page }) => {
  const sent = refsSent(page);
  const counted = page.waitForRequest(isRef);
  await page.goto("/?ref=hn");
  const request = await counted;
  expect(request.postDataJSON()).toEqual({ tag: "hn" });
  expect((await request.allHeaders()).cookie).toBeUndefined();
  const answer = await request.response();
  expect(answer?.status()).toBe(204);
  expect(answer?.headers()["set-cookie"]).toBeUndefined();
  await expect.poll(() => new URL(page.url()).search).toBe("");
  expect(new URL(page.url()).pathname).toBe("/");
  await expect(page.getByRole("heading", { level: 1, name: "Globeyear" })).toBeVisible();

  // The address no longer carries the tag, so a reload does not count again.
  await page.reload();
  await page.waitForLoadState("networkidle");
  expect(sent).toHaveLength(1);
});

test("any page keeps its other query keys and its fragment; only `ref` goes", async ({ page }) => {
  const counted = page.waitForRequest(isRef);
  await page.goto("/credits?a=1&ref=reddit-geography#top");
  expect((await counted).postDataJSON()).toEqual({ tag: "reddit-geography" });
  await expect.poll(() => new URL(page.url()).search).toBe("?a=1");
  expect(new URL(page.url()).hash).toBe("#top");
});

test("a `ref` that is not a tag is taken out of the address and not sent", async ({ page }) => {
  const sent = refsSent(page);
  await page.goto("/credits?ref=HN");
  await expect.poll(() => new URL(page.url()).search).toBe("");
  await page.waitForLoadState("networkidle");
  expect(sent).toHaveLength(0);
});

test("a page with no `ref` sends nothing", async ({ page }) => {
  const sent = refsSent(page);
  await page.goto("/credits?a=1");
  await page.waitForLoadState("networkidle");
  expect(sent).toHaveLength(0);
  expect(new URL(page.url()).search).toBe("?a=1");
});

test("POST /api/ref answers 204 with no cookie, and 400 for anything but a tag", async ({ request }) => {
  const counted = await request.post("/api/ref", { data: { tag: "e2e" } });
  expect(counted.status()).toBe(204);
  expect(counted.headers()["cache-control"]).toBe("private, no-store");
  expect(counted.headers()["set-cookie"]).toBeUndefined();
  const refused = await request.post("/api/ref", { data: { tag: "Not a tag" } });
  expect(refused.status()).toBe(400);
  expect((await refused.json()).code).toBe("bad_request");
});
