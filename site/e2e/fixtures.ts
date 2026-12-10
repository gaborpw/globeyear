// Why this file exists: the server limits new puzzles (and guesses) per client address (src/server/ratelimit.ts), and
// takes the client's address from the second X-Forwarded-For entry from the right, the one before Railway's edge
// (clientIp and TRUSTED_PROXY_HOPS in src/server/http.ts). Every browser test runs on this machine, so without this
// file every test came from one address and the whole suite shared one budget of 60 new puzzles a minute (an
// address's limit then; 300 since 10 December 2026), which failed once the suite grew. The limits stay as they are;
// instead each test gets an address of its own and sends it in X-Forwarded-For the way Railway's edge writes the
// header, "<client>, <edge>" (forwardedFor below). `next start` with no proxy in front keeps an X-Forwarded-For header
// the client sends (it only fills one in when there is none, and that one entry alone is a key shared by every such
// request), so the server counts each test on its own.
//
// Every spec in e2e/ imports `test` and `expect` from here, not from @playwright/test. The address goes on:
// - the test's browser context (so its pages, and the API calls those pages make),
// - the test's `request` context,
// - Node's own fetch, for requests to the server under test, while the test runs.
// A header a test sets itself wins in all three: a request's own headers win over the context's in Playwright, and
// the fetch wrapper adds the address only when the request has no X-Forwarded-For. A test that sets
// `extraHTTPHeaders` with test.use replaces this file's value, and so sends no address unless it adds one.
//
// The address is 10.<worker>.<n>.<m>, inside 10.0.0.0/8, a private range no real client of the site could have here.
// <worker> is Playwright's worker index, which is new for every worker process in a run, a retry's included (a worker
// whose test failed is replaced). <n>.<m> counts the tests that worker has run. So no two tests, and no two tries of
// one test, share an address in a run.
import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";
import { expect, test as base } from "@playwright/test";

/**
 * The modern era's years in the data the servers serve: data/index.json's firstYear and lastYear. 1945 to 2025 in
 * today's data, 1880 to 2025 once the 1880 to 1944 rows are released (docs/1880-1944-plan.md, section 7), so the specs
 * that draw the era's line follow the data rather than a fixed 1945.
 */
export function modernRange(): { min: number; max: number } {
  const index = JSON.parse(readFileSync(join(process.cwd(), "data", "index.json"), "utf8")) as { firstYear: number; lastYear: number };
  return { min: index.firstYear, max: index.lastYear };
}

/** The stand-in for Railway's edge address, the right-most entry, which the server skips. */
export const EDGE_ADDRESS = "127.0.0.1";

/** X-Forwarded-For as Railway's edge writes it for a request from `address`. */
export function forwardedFor(address: string): string {
  return `${address}, ${EDGE_ADDRESS}`;
}

/** Tests this worker process has given an address to so far. */
let given = 0;

/** A new address for a test in worker `workerIndex`: 10.<worker>.<n>.<m>, where <n>.<m> counts from 0.1. */
function nextAddress(workerIndex: number): string {
  given += 1;
  if (workerIndex > 255 || given > 65_535) {
    throw new Error(`no address left for worker ${workerIndex}, test ${given}: 10.<worker>.<n>.<m> holds 256 workers of 65,535 tests`);
  }
  const address = `10.${workerIndex}.${given >> 8}.${given & 255}`;
  if (isIP(address) !== 4) throw new Error(`${address} is not an IPv4 address`);
  return address;
}

/** Node's own fetch, as the tests found it. */
const nodeFetch = globalThis.fetch;

// Playwright's docs call each fixture's second argument `use`. It is `provide` here, because the React hooks lint rule
// takes any call to a function named `use` for React's use().
export const test = base.extend<{ clientAddress: string; clientAddressOnFetch: void }>({
  /** This test's client address, which the server reads from X-Forwarded-For (sent as `forwardedFor` writes it). */
  clientAddress: async ({}, provide, testInfo) => {
    await provide(nextAddress(testInfo.workerIndex));
  },

  // The browser context and the `request` context both take their extra headers from this option. Headers the
  // config's `use` gives are kept, and win if one of them is an X-Forwarded-For.
  extraHTTPHeaders: async ({ extraHTTPHeaders, clientAddress }, provide) => {
    await provide({ "X-Forwarded-For": forwardedFor(clientAddress), ...extraHTTPHeaders });
  },

  // Some tests call the API with Node's fetch, which keeps no cookies. While a test runs, its requests to the server
  // under test carry the test's address too, unless the request already has an X-Forwarded-For of its own. Requests
  // to any other server (headers.spec.ts starts a second one) go out as they are.
  clientAddressOnFetch: [async ({ baseURL, clientAddress }, provide) => {
    const site = baseURL === undefined ? undefined : new URL(baseURL).origin;
    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (site === undefined || new URL(url).origin !== site) return nodeFetch(input, init);
      const headers = new Headers(input instanceof Request ? input.headers : undefined);
      new Headers(init?.headers).forEach((value, name) => headers.set(name, value));
      if (!headers.has("x-forwarded-for")) headers.set("x-forwarded-for", forwardedFor(clientAddress));
      return nodeFetch(input, { ...init, headers });
    };
    try {
      await provide();
    } finally {
      globalThis.fetch = nodeFetch;
    }
  }, { auto: true }],
});

export { expect };
