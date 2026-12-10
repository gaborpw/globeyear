// Proof that e2e/fixtures.ts works: each browser test has a client address of its own, so one test's use of the
// server's per-address rate limit leaves the next test's budget whole. The first test below spends its address's
// whole budget of new puzzles; the second, run right after it in the same worker and the same minute, still gets
// puzzles, from its requests, from Node's fetch and from its page. Without the fixture both tests share one address,
// the server counts them together, and the second test's first request is refused (too_many).
//
// The second test also checks that a header a test sets itself is the one the server reads: a request that names the
// first test's address is refused, since that address's budget is spent.
//
// These tests are meant to be refused three times between them, so each run's server log holds three too_many lines
// from this file. Each refusal's request id is printed, so they can be told from any other.
import { isIP } from "node:net";
import { expect, forwardedFor, test } from "./fixtures";

/**
 * New puzzles one address may ask for in a minute: PUZZLE_ADDRESS_LIMIT.max in src/server/ratelimit.ts, a server-only
 * module. Five times a player's 60 (Peter, 10 December 2026), so a classroom on one network can play together.
 */
const PUZZLE_ADDRESS_LIMIT = 300;

/** Today's date in UTC as YYYY-MM-DD: the server takes it whatever the test machine's zone. */
const today = () => new Date().toISOString().slice(0, 10);

test.describe("each test's own client address", () => {
  test.describe.configure({ mode: "serial" });

  /** The first test's address, once its budget is spent. */
  let spent: string | undefined;

  test("one test can spend its address's whole budget of new puzzles", async ({ baseURL, request, clientAddress }) => {
    expect(isIP(clientAddress)).toBe(4);
    expect(clientAddress).toMatch(/^10\.[0-9]+\.[0-9]+\.[0-9]+$/);
    const daily = `${baseURL}/api/daily?date=${today()}`;
    // Node's fetch spends the budget, 30 at a time as a class might, and the request context finds it empty: both
    // carry the same address. Node's fetch keeps no cookie, so each request is a new player, under a player's 60.
    const statuses: number[] = [];
    for (let sent = 0; sent < PUZZLE_ADDRESS_LIMIT; sent += 30) {
      statuses.push(...(await Promise.all(Array.from({ length: 30 }, () => fetch(daily).then((r) => r.status)))));
    }
    expect(statuses.length).toBe(PUZZLE_ADDRESS_LIMIT);
    expect(statuses.every((s) => s === 200), `${PUZZLE_ADDRESS_LIMIT} puzzles`).toBe(true);
    const refused = await request.get(daily);
    expect(refused.status()).toBe(429);
    const { code, requestId } = await refused.json();
    expect(code).toBe("too_many");
    console.log(`client-address.spec.ts: too_many as meant, for ${clientAddress}, request id ${requestId}`);
    spent = clientAddress;
  });

  test("the next test has a budget of its own, and a header a test sets itself is kept", async ({ baseURL, page, request, clientAddress }) => {
    expect(spent, "the first test spent its budget").toBeDefined();
    expect(isIP(clientAddress)).toBe(4);
    expect(clientAddress).not.toBe(spent);
    const daily = `${baseURL}/api/daily?date=${today()}`;

    expect((await request.get(daily)).status()).toBe(200);
    expect((await fetch(daily)).status).toBe(200);

    // The page's own call for the daily puzzle carries this test's address, and is answered.
    const puzzle = page.waitForResponse((r) => r.url().includes("/api/daily?"));
    // the Modern daily's own page, which asks /api/daily (the home page, All eras, asks /api/day)
    await page.goto("/era/modern");
    const answer = await puzzle;
    expect(answer.status()).toBe(200);
    expect(await answer.request().headerValue("x-forwarded-for")).toBe(forwardedFor(clientAddress));

    // A test's own X-Forwarded-For wins over the fixture's: the server reads the first test's address and refuses.
    const own = await request.get(daily, { headers: { "X-Forwarded-For": forwardedFor(spent!) } });
    expect(own.status()).toBe(429);
    const ownBody = await own.json();
    expect(ownBody.code).toBe("too_many");
    console.log(`client-address.spec.ts: too_many as meant, for ${spent} from the request context, request id ${ownBody.requestId}`);
    const ownFetch = await fetch(daily, { headers: { "x-forwarded-for": forwardedFor(spent!) } });
    expect(ownFetch.status).toBe(429);
    const ownFetchBody = await ownFetch.json();
    expect(ownFetchBody.code).toBe("too_many");
    console.log(`client-address.spec.ts: too_many as meant, for ${spent} from Node's fetch, request id ${ownFetchBody.requestId}`);
  });
});
