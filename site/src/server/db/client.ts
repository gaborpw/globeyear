// The site's connection to Postgres: a Drizzle client over a postgres.js pool, from DATABASE_URL. Server only: the
// database holds every puzzle's answer year, so importing this from a client component fails the build.
//
// The pool is made on the first call to db(), not when the module loads, so the build and the tests can import this
// file without DATABASE_URL. There is one pool per process: it is kept on globalThis, which `next dev` keeps across
// hot reloads, so a reload that runs this module again reuses the pool instead of opening another.
// The address holds the database password. Nothing here prints it, and a missing or malformed one is reported by name.
import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

/** A Drizzle client for these tables; the database tests hand functions one bound to a test database. */
export type Db = PostgresJsDatabase<typeof schema> & { $client: postgres.Sql };

/** The client inside a transaction (`db().transaction(async (tx) => ...)`), which runs the same queries. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const store = globalThis as typeof globalThis & { globeyearDb?: Db };

/** The process's Drizzle client, made on first use. Throws if DATABASE_URL is missing or is not a Postgres address. */
export function db(): Db {
  if (store.globeyearDb) return store.globeyearDb;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set: copy .env.example to .env and fill it in");
  let protocol: string;
  try {
    protocol = new URL(url).protocol;
  } catch {
    // URL's own error carries the text it was given, so it is not passed on.
    throw new Error("DATABASE_URL is not a valid address");
  }
  if (protocol !== "postgres:" && protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must start with postgres:// or postgresql://");
  }
  store.globeyearDb = drizzle({ client: postgres(url), schema });
  return store.globeyearDb;
}
