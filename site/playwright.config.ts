// Playwright settings: browser tests live in e2e/ and run in Chromium only.
// They run against the production build, so run `npm run build` first. The web server is `next start` on
// 127.0.0.1:3100 (not 3000, so a dev server on its usual port is never mistaken for it).
// Outside CI a server already answering on that port is reused; in CI a fresh one is always started.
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
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
