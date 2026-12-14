// Playwright settings: browser tests live in e2e/ and run in Chromium only.
// They run against the production build, so run `npm run build` first. The web server is `next start` on
// 127.0.0.1:3100 (not 3000, so a dev server on its usual port is never mistaken for it), or on the port in E2E_PORT,
// so two checkouts can run their browser tests at the same time without one testing the other's server.
// A server already answering on that port is never reused, in CI or not: Playwright cannot see its environment, so it
// could use any database and lack the settings below. The run stops at once instead (Playwright says the port is used).
// The server answers no request without PLAYER_COOKIE_SECRET and DAILY_EPOCH (src/instrumentation.ts), so the one
// Playwright starts is given them from the environment, or else made for this run: a random secret (it only signs the
// cookies of the players the tests make, so nothing needs to know it, and no secret is written in the repository), and
// an epoch seven days before today in UTC, so today's daily is number 8 and every date the server takes is after it.
// The game API's tests (e2e/api.spec.ts) need the database: DATABASE_URL from the environment (CI sets it), or else
// the local one from docker-compose.yml, as the database tests do. Its migrations are applied before the server starts
// (`npm run db:migrate`, which changes nothing when they are already there). Those tests write players, puzzles and
// results to that database, like any player would. So the address is checked as the database tests' is
// (test/db/target.ts): one that is not a Postgres on this machine (127.0.0.1, localhost or ::1) stops the run here,
// before anything is migrated or started, and so does a missing one in CI.
// The globe's tests (e2e/globe.spec.ts) use the development page /dev/globe, which a production build serves only with
// GLOBEYEAR_DEV_PAGES=1 (src/server/devpages.ts), so the server started here is given it. A deployed site never is.
// The five-map daily (docs/five-map-daily.md) is the default: unset, FIVE_MAP_FROM makes every day five maps, and
// random play is in sets of five. Every spec but the five-map ones was written for the one-map daily and single random
// rounds, and runs against a server with FIVE_MAP_FROM=off. Their own specs (e2e/five-map.spec.ts, and random sets in
// e2e/random-set.spec.ts) run in a project of their own against a second server, the same build on the same database
// one port up (or on E2E_FIVE_PORT), whose FIVE_MAP_FROM is today's UTC date, so today is a five-map day there,
// yesterday a one-map day, and random play is in sets of five.
// Sign-in (docs/sign-in-design.md) is switched off on those two (SIGN_IN=off, as a deployed site can be;
// e2e/sign-in-dark.spec.ts). Its own spec (e2e/sign-in.spec.ts) runs against a third server, two ports up (or on
// E2E_SIGN_IN_PORT), with SIGN_IN=on and RESEND_API_KEY set to DEV_OUTBOX_KEY, so its emails stay in that server's
// memory for /dev/outbox (src/server/dev-outbox.ts) instead of going to Resend.
import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { DEV_OUTBOX_KEY } from "./src/server/devflag";
import { localTarget } from "./test/db/target";

const port = process.env.E2E_PORT ? Number(process.env.E2E_PORT) : 3100;
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`E2E_PORT must be a port number, not "${process.env.E2E_PORT}"`);
const baseURL = `http://127.0.0.1:${port}`;
const fivePort = process.env.E2E_FIVE_PORT ? Number(process.env.E2E_FIVE_PORT) : port + 1;
if (!Number.isInteger(fivePort) || fivePort < 1 || fivePort > 65535 || fivePort === port) {
  throw new Error(`E2E_FIVE_PORT must be a port number other than E2E_PORT's, not "${process.env.E2E_FIVE_PORT}"`);
}
/** The second server's address: the five-map daily's (FIVE_MAP_FROM set). */
export const fiveMapURL = `http://127.0.0.1:${fivePort}`;
const signInPort = process.env.E2E_SIGN_IN_PORT ? Number(process.env.E2E_SIGN_IN_PORT) : port + 2;
if (!Number.isInteger(signInPort) || signInPort < 1 || signInPort > 65535 || signInPort === port || signInPort === fivePort) {
  throw new Error(`E2E_SIGN_IN_PORT must be a port number other than the other servers', not "${process.env.E2E_SIGN_IN_PORT}"`);
}
/** The third server's address: sign-in on, with the development mailbox. */
export const signInURL = `http://127.0.0.1:${signInPort}`;
/** The database the server and the tests use: DATABASE_URL, or the local one outside CI, only ever on this machine. */
const database = localTarget(process.env, "the browser tests");
const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
const today = new Date().toISOString().slice(0, 10);
/** What both servers are given, added to the environment Playwright passes on, not in place of it. */
const serverEnv = {
  PLAYER_COOKIE_SECRET: process.env.PLAYER_COOKIE_SECRET || randomBytes(32).toString("base64url"),
  DAILY_EPOCH: process.env.DAILY_EPOCH || sevenDaysAgo,
  // Checked above: on this machine, and set in CI; outside CI an unset one is the local database.
  DATABASE_URL: database.url,
  GLOBEYEAR_DEV_PAGES: "1",
};
/** The specs that play the five-map daily and random sets, against the second server only. */
const FIVE_MAP_SPEC = /(five-map|random-set)\.spec\.ts$/;
/** The spec that signs in, against the third server only. */
const SIGN_IN_SPEC = /\/sign-in\.spec\.ts$/;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    // Today's All eras day, written with an Ancient map in it before any spec asks for it (e2e/all-eras.setup.ts), so
    // the All eras specs meet BC years on the slider every run.
    {
      name: "all-eras-day",
      testMatch: /all-eras\.setup\.ts$/,
    },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: [FIVE_MAP_SPEC, SIGN_IN_SPEC],
      dependencies: ["all-eras-day"],
    },
    {
      name: "five-map",
      use: { ...devices["Desktop Chrome"], baseURL: fiveMapURL },
      testMatch: FIVE_MAP_SPEC,
      dependencies: ["all-eras-day"],
    },
    {
      name: "sign-in",
      use: { ...devices["Desktop Chrome"], baseURL: signInURL },
      testMatch: SIGN_IN_SPEC,
      dependencies: ["all-eras-day"],
    },
  ],
  webServer: [
    {
      command: `npm run db:migrate && npm run start -- --hostname 127.0.0.1 --port ${port}`,
      // Playwright passes its own environment on first, so a FIVE_MAP_FROM there is replaced: off is one map a day.
      // SIGN_IN off: sign-in switched off here, whatever the environment says (e2e/sign-in-dark.spec.ts)
      env: { ...serverEnv, FIVE_MAP_FROM: "off", SIGN_IN: "off" },
      url: baseURL,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      // No migration of its own: the tests start once both servers answer, so the first one's has run by then.
      command: `npm run start -- --hostname 127.0.0.1 --port ${fivePort}`,
      env: { ...serverEnv, FIVE_MAP_FROM: today, SIGN_IN: "off" },
      url: fiveMapURL,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `npm run start -- --hostname 127.0.0.1 --port ${signInPort}`,
      env: { ...serverEnv, FIVE_MAP_FROM: "off", SIGN_IN: "on", RESEND_API_KEY: DEV_OUTBOX_KEY },
      url: signInURL,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
