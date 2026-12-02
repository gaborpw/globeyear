// Playwright settings: browser tests live in e2e/ and run in Chromium only.
// They run against the production build, so run `npm run build` first. The web server is `next start` on
// 127.0.0.1:3100 (not 3000, so a dev server on its usual port is never mistaken for it).
// Outside CI a server already answering on that port is reused; in CI a fresh one is always started.
// The server answers no request without PLAYER_COOKIE_SECRET (src/instrumentation.ts), so the one Playwright starts is
// given the secret from the environment, or else a random one made for this run. It only signs the cookies of the
// players the tests make, so nothing needs to know it, and no secret is written in the repository.
import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

const port = 3100;
const baseURL = `http://127.0.0.1:${port}`;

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
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `npm run start -- --hostname 127.0.0.1 --port ${port}`,
    // Added to the environment Playwright passes on, not in place of it.
    env: { PLAYER_COOKIE_SECRET: process.env.PLAYER_COOKIE_SECRET || randomBytes(32).toString("base64url") },
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
