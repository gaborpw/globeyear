// Helpers for the database tests in test/db/ (files named *.db.test.ts), which run against a real Postgres as part of
// `npm test`. Start it first with `docker compose up -d --wait` in site/.
//
// The address comes from DATABASE_URL, checked by test/db/target.ts (shared with the browser tests): outside CI it
// defaults to the local database from docker-compose.yml, in CI it must be set, and it must name a Postgres on this
// machine (127.0.0.1, localhost or ::1), because the tests create and drop databases.
//
// withDb(fn) gives each test a database of its own: a new one with a random name, the committed migrations in drizzle/
// applied to it by Drizzle's migrator exactly as they would be applied anywhere else, and a Drizzle client bound to it.
// The database is dropped afterwards, also when fn throws. Tests can therefore run side by side, and the database in
// DATABASE_URL is only used to create and drop the test databases: its `public` schema is never touched.
// A database is used rather than a schema because Drizzle Kit writes every foreign key with the schema spelled out
// (REFERENCES "public"."player"), so a migration applied with another schema on the search_path would still point
// its foreign keys at `public`.
import { randomBytes } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import type { Db } from "../../src/server/db/client";
import * as schema from "../../src/server/db/schema";
import { LOCAL_DATABASE_URL, localTarget } from "./target";
import type { Target } from "./target";

/** The committed migrations, applied to every test database unless a test asks for an older set. */
export const MIGRATIONS = fileURLToPath(new URL("../../drizzle", import.meta.url));
/** Seconds to wait for Postgres to answer before giving up, so a stopped database fails fast instead of hanging. */
const CONNECT_TIMEOUT = 5;
/** Connections per test database; a few, so parallel test files stay well under Postgres's default limit of 100. */
const POOL_SIZE = 4;

export { LOCAL_DATABASE_URL };

/** The database the tests may use, checked (test/db/target.ts). Its errors never hold the address. */
export function testTarget(env: Record<string, string | undefined> = process.env): Target {
  return localTarget(env, "the database tests");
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
 * `fn` returns or throws. Returns what `fn` returns. `migrations` is the folder of migrations to apply, MIGRATIONS
 * unless a test wants the tables as an earlier version had them (olderMigrations).
 */
export async function withDb<T>(fn: (db: Db, name: string) => Promise<T>, migrations: string = MIGRATIONS): Promise<T> {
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
        await migrate(db, { migrationsFolder: migrations });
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

/**
 * A folder holding only the first `count` committed migrations, as the site's previous versions had them, made under
 * `parent`: Drizzle's migrator reads only meta/_journal.json and the SQL files it names.
 */
export async function olderMigrations(parent: string, count: number): Promise<string> {
  const journal = JSON.parse(await readFile(join(MIGRATIONS, "meta", "_journal.json"), "utf8")) as { entries: Array<{ tag: string }> };
  const folder = join(parent, `migrations-${count}`);
  await mkdir(join(folder, "meta"), { recursive: true });
  const entries = journal.entries.slice(0, count);
  await writeFile(join(folder, "meta", "_journal.json"), JSON.stringify({ ...journal, entries }));
  for (const { tag } of entries) await copyFile(join(MIGRATIONS, `${tag}.sql`), join(folder, `${tag}.sql`));
  return folder;
}
