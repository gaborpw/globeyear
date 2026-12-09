// Vitest settings: unit tests live in test/ and run in plain Node.
// The browser tests in e2e/ belong to Playwright, so only test/**/*.test.ts is picked up here.
// "server-only" throws when it is imported outside React's server environment, which is what plain Node is. Next.js
// does not use the package's code at all (it handles the import itself), so the tests point it at the package's own
// empty module, the one React's server condition selects. Server modules can then be tested as they are.
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "server-only": fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url)),
    },
  },
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    // The unit and database tests were written for the one-map daily, with the five-map one switched on per test.
    // Unset, FIVE_MAP_FROM now means five maps from DAILY_EPOCH (src/server/env.ts), so the tests start from `off`.
    // Sign-in's tests run with sign-in on (SIGN_IN, src/server/signin-flag.ts), as the session tests were written; the
    // tests of the dark switch turn it off themselves (`signIn: false`, or their own env).
    env: { FIVE_MAP_FROM: "off", SIGN_IN: "on" },
  },
});
