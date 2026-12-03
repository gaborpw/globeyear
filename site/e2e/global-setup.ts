// Runs once before the browser tests, after Playwright has started the web server or found one already running
// (playwright.config.ts). Outside CI a server already on the port is reused, and Playwright cannot give a reused server
// GLOBEYEAR_DEV_PAGES=1: a server started by hand without it answers /dev/globe with the not-found page (404, from the
// proxy, src/proxy.ts), so every globe test would wait out its 30 second timeout for a canvas that never comes. This
// stops the run at once instead, and says what to do.
import type { FullConfig } from "@playwright/test";

export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0]?.use.baseURL;
  if (!baseURL) return;
  const page = await fetch(new URL("/dev/globe", baseURL)).then((r) => r.text());
  if (!page.includes("<canvas")) {
    throw new Error(
      `The server at ${baseURL} does not serve the globe's development page (/dev/globe), so it was started without ` +
      "GLOBEYEAR_DEV_PAGES=1. Outside CI Playwright reuses a server already on that port and cannot set its " +
      "environment. Stop that server and run the tests again: Playwright then starts its own, with the flag.",
    );
  }
}
