// Drizzle Kit's settings. `npm run db:generate` compares src/server/db/schema.ts with the snapshots in drizzle/meta and
// writes the difference as a new migration in drizzle/, which is committed and never edited by hand. Generating needs
// no database. The commands that do connect (such as `drizzle-kit studio`) use DATABASE_URL from the environment.
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
});
