// Vitest settings: tests live in test/ and run in plain Node.
// Time limits: Vitest's default is 5 seconds a test, which a laptop meets and a GitHub runner does not. The first
// CI run took 151 seconds for the suite against 31 on a laptop, and one real-data test that loops over every map
// timed out at 5 seconds though nothing was wrong. A limit exists to catch a hang, not to fail a correct test on a
// slow machine, so the default is two minutes. Tests that need longer still say so themselves.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    testTimeout: 120_000,
    hookTimeout: 600_000,
  },
});
