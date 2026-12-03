// Playwright settings: browser tests live in e2e/ and run in Chromium only.
// They run against the production build, so run `npm run build` first. The web server is `next start` on
// 127.0.0.1:3100 (not 3000, so a dev server on its usual port is never mistaken for it), or on the port in E2E_PORT,
// so two checkouts can run their browser tests at the same time without one testing the other's server.
// Outside CI a server already answering on that port is reused; in CI a fresh one is always started.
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
// A reused server never gets this environment, so e2e/global-setup.ts checks that it serves /dev/globe and otherwise
// stops the run with a message to stop that server.
import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { localTarget } from "./test/db/target";

const port = process.env.E2E_PORT ? Number(process.env.E2E_PORT) : 3100;
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`E2E_PORT must be a port number, not "${process.env.E2E_PORT}"`);
const baseURL = `http://127.0.0.1:${port}`;
/** The database the server and the tests use: DATABASE_URL, or the local one outside CI, only ever on this machine. */
const database = localTarget(process.env, "the browser tests");
const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `npm run db:migrate && npm run start -- --hostname 127.0.0.1 --port ${port}`,
    // Added to the environment Playwright passes on, not in place of it.
    env: {
      PLAYER_COOKIE_SECRET: process.env.PLAYER_COOKIE_SECRET || randomBytes(32).toString("base64url"),
      DAILY_EPOCH: process.env.DAILY_EPOCH || sevenDaysAgo,
      // Checked above: on this machine, and set in CI; outside CI an unset one is the local database.
      DATABASE_URL: database.url,
      GLOBEYEAR_DEV_PAGES: "1",
    },
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
