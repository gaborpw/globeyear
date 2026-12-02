// Helpers for the database tests in test/db/ (files named *.db.test.ts), which run against a real Postgres as part of
// `npm test`. Start it first with `docker compose up -d --wait` in site/.
//
// The address comes from DATABASE_URL. Outside CI it defaults to the local database from docker-compose.yml; in CI it
// must be set, so a missing variable fails there instead of quietly testing something else. It must name a Postgres on
// this machine (127.0.0.1, localhost or ::1), because the tests create and drop databases. It must also leave postgres.js
// no other host to read: no host or port query parameter, no list of hosts and no #.
//
// withDb(fn) gives each test a database of its own: a new one with a random name, the committed migrations in drizzle/
// applied to it by Drizzle's migrator exactly as they would be applied anywhere else, and a Drizzle client bound to it.
// The database is dropped afterwards, also when fn throws. Tests can therefore run side by side, and the database in
// DATABASE_URL is only used to create and drop the test databases: its `public` schema is never touched.
// A database is used rather than a schema because Drizzle Kit writes every foreign key with the schema spelled out
// (REFERENCES "public"."player"), so a migration applied with another schema on the search_path would still point
// its foreign keys at `public`.
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import type { Db } from "../../src/server/db/client";
import * as schema from "../../src/server/db/schema";

/** The local database from docker-compose.yml. Its password is for local use only. */
export const LOCAL_DATABASE_URL = "postgres://globeyear:globeyear@127.0.0.1:5433/globeyear";
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
/**
 * Query parameters postgres.js (4.2.0, parseOptions in its src/index.js) reads in place of the address's own host or
 * port: `host` replaces the host, and may be a list (a,b) or a unix socket directory; `port` replaces the port. Other
 * parameters, such as sslmode, change how it connects but not where.
 */
const REDIRECTING_PARAMS = ["host", "port"];
const MIGRATIONS = fileURLToPath(new URL("../../drizzle", import.meta.url));
/** Seconds to wait for Postgres to answer before giving up, so a stopped database fails fast instead of hanging. */
const CONNECT_TIMEOUT = 5;
/** Connections per test database; a few, so parallel test files stay well under Postgres's default limit of 100. */
const POOL_SIZE = 4;

type Target = { url: string; where: string };

/** The database the tests may use, checked. Its errors never hold the address; `where` is its host and port only. */
export function testTarget(env: Record<string, string | undefined> = process.env): Target {
  const fromEnv = env.DATABASE_URL === "" ? undefined : env.DATABASE_URL;
  if (fromEnv === undefined && env.CI) {
    throw new Error("DATABASE_URL is not set: in CI the database tests need it and do not fall back to the local default");
  }
  const url = fromEnv ?? LOCAL_DATABASE_URL;
  // URL ends the host at a #, while postgres.js reads on to the first / or ?, so after a # the two find different hosts.
  if (url.includes("#")) {
    throw new Error("DATABASE_URL for the database tests may not hold a #: postgres.js would read another host from it");
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("DATABASE_URL is not a valid address");
  }
  for (const name of REDIRECTING_PARAMS) {
    if (parsed.searchParams.has(name)) {
      throw new Error(
        `DATABASE_URL for the database tests may not set ${name} in its query: postgres.js would use it in place of ` +
          `the address's own ${name}`,
      );
    }
  }
  if (parsed.hostname.includes(",")) {
    throw new Error("DATABASE_URL for the database tests must name one host, not a list");
  }
  if (!LOCAL_HOSTS.has(parsed.hostname)) {
    throw new Error("The database tests only run against a Postgres on this machine (127.0.0.1, localhost or ::1)");
  }
  return { url, where: `${parsed.hostname}:${parsed.port || "5432"}` };
}

/** A connection to the database DATABASE_URL names, quiet about Postgres notices. */
function connect(target: Target, options: postgres.Options<Record<string, postgres.PostgresType>> = {}) {
  return postgres(target.url, { connect_timeout: CONNECT_TIMEOUT, onnotice: () => {}, ...options });
}

/** An error that says where Postgres was looked for and how to start it, without the address's user or password. */
function unreachable(target: Target, e: unknown): Error {
  const reason = e instanceof Error ? `${(e as { code?: string }).code ?? e.name}: ${e.message}` : String(e);
  return new Error(
    `Cannot use Postgres at ${target.where} (${reason}). Start it with \`docker compose up -d --wait\` in site/, ` +
      "or set DATABASE_URL to a local Postgres.",
  );
}

/** Checks once that Postgres answers, so a stopped database gives one clear message. Use as `beforeAll(requireDatabase)`. */
export async function requireDatabase(): Promise<void> {
  const target = testTarget();
  const sql = connect(target, { max: 1 });
  try {
    await sql`select 1`;
  } catch (e) {
    throw unreachable(target, e);
  } finally {
    await sql.end({ timeout: 1 });
  }
}

/**
 * Runs `fn` with a Drizzle client on a new database holding the migrated tables, then drops that database, whether
 * `fn` returns or throws. Returns what `fn` returns.
 */
export async function withDb<T>(fn: (db: Db, name: string) => Promise<T>): Promise<T> {
  const target = testTarget();
  const name = `globeyear_test_${randomBytes(6).toString("hex")}`;
  const admin = connect(target, { max: 1 });
  try {
    try {
      // template0 is Postgres's untouched template, so nothing added to template1 on this machine leaks in.
      await admin`create database ${admin(name)} template template0`;
    } catch (e) {
      throw unreachable(target, e);
    }
    try {
      const client = connect(target, { database: name, max: POOL_SIZE });
      try {
        const db = drizzle({ client, schema });
        await migrate(db, { migrationsFolder: MIGRATIONS });
        return await fn(db, name);
      } finally {
        await client.end({ timeout: 5 });
      }
    } finally {
      // force: ends any connection still open on it, so a test that leaked one cannot keep its database alive.
      await admin`drop database if exists ${admin(name)} with (force)`;
    }
  } finally {
    await admin.end({ timeout: 1 });
  }
}
