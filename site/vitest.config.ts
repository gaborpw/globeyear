// Vitest settings: unit tests live in test/ and run in plain Node.
// The browser tests in e2e/ belong to Playwright, so only test/**/*.test.ts is picked up here.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
  },
});
