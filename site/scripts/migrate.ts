// `npm run db:migrate`: applies the committed migrations in drizzle/ to the database in DATABASE_URL, with Drizzle's
// own migrator (drizzle-orm/postgres-js/migrator), the one the database tests use. It records what it applied in the
// table drizzle.__drizzle_migrations, as `drizzle-kit migrate` does, and skips what is already there.
// A script of our own rather than `drizzle-kit migrate`, which exits with status 1 and prints no reason when it cannot
// reach the database or log in. This one says why, and needs only the site's runtime packages, not Drizzle Kit.
// DATABASE_URL holds the database password, so it is never printed: messages name the host and port only.
// Run by Node's built-in TypeScript support, so it imports packages only. `npm run db:migrate` loads site/.env if there
// is one; real environment variables win.
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const MIGRATIONS = fileURLToPath(new URL("../drizzle", import.meta.url));

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** "host:port" from the address, or a stop if it is not one. URL's own error would print the address, so it is dropped. */
function whereOf(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") throw new Error("not postgres");
    return `${parsed.hostname}:${parsed.port || "5432"}`;
  } catch {
    return fail("DATABASE_URL is not a postgres:// or postgresql:// address");
  }
}

const url = process.env.DATABASE_URL || fail("DATABASE_URL is not set: copy .env.example to .env and fill it in");
const where = whereOf(url);
const client = postgres(url, { max: 1, connect_timeout: 10, onnotice: () => {} });
try {
  await migrate(drizzle({ client }), { migrationsFolder: MIGRATIONS });
  console.log(`The migrations in drizzle/ are applied to the database at ${where}.`);
} catch (e) {
  // Drizzle's error names the statement that failed; Postgres's, its cause, says why.
  const cause = e instanceof Error && e.cause instanceof Error ? e.cause : undefined;
  const why = cause ? `${(cause as { code?: string }).code ?? cause.name}: ${cause.message}` : String(e);
  console.error(`Could not migrate the database at ${where}. ${why}`);
  if (e instanceof Error && cause) console.error(e.message);
  process.exitCode = 1;
} finally {
  await client.end({ timeout: 5 });
}
