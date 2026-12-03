// The one check on which database the tests may write to: the database tests (test/db/helpers.ts) and the browser
// tests (playwright.config.ts, whose server applies the migrations to it and whose tests store players, puzzles and
// results in it). Both only ever use a Postgres on this machine, so a production address left in the shell stops them
// before anything connects. Its own module, with no imports, so the Playwright config can load it without Drizzle.
//
// The address comes from DATABASE_URL. Outside CI it defaults to the local database from docker-compose.yml; in CI it
// must be set, so a missing variable fails there instead of quietly testing something else. It must name a Postgres on
// this machine (127.0.0.1, localhost or ::1), use the postgres: or postgresql: scheme, and leave postgres.js no other
// host to read: no host or port query parameter, no list of hosts and no #.

/** The local database from docker-compose.yml. Its password is for local use only. */
export const LOCAL_DATABASE_URL = "postgres://globeyear:globeyear@127.0.0.1:5433/globeyear";
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
/**
 * Query parameters postgres.js (4.2.0, parseOptions in its src/index.js) reads in place of the address's own host or
 * port: `host` replaces the host, and may be a list (a,b) or a unix socket directory; `port` replaces the port. Other
 * parameters, such as sslmode, change how it connects but not where.
 */
const REDIRECTING_PARAMS = ["host", "port"];

export type Target = { url: string; where: string };

/**
 * The database `who` ("the database tests", "the browser tests") may use, checked. Its errors never hold the address;
 * `where` is its host and port only.
 */
export function localTarget(env: Record<string, string | undefined>, who: string): Target {
  const fromEnv = env.DATABASE_URL === "" ? undefined : env.DATABASE_URL;
  if (fromEnv === undefined && env.CI) {
    throw new Error(`DATABASE_URL is not set: in CI ${who} need it and do not fall back to the local default`);
  }
  const url = fromEnv ?? LOCAL_DATABASE_URL;
  // URL ends the host at a #, while postgres.js reads on to the first / or ?, so after a # the two find different hosts.
  if (url.includes("#")) {
    throw new Error(`DATABASE_URL for ${who} may not hold a #: postgres.js would read another host from it`);
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`DATABASE_URL for ${who} is not a valid address`);
  }
  // Only Postgres's own schemes. For a scheme URL knows (http:, https: and the like) it ends the host at a backslash,
  // while postgres.js reads on to the last @: `http://127.0.0.1\@db.example.com/` is 127.0.0.1 to one, a remote host
  // to the other. postgres: and postgresql: are no special scheme to URL, so it reads the same host postgres.js does.
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(`DATABASE_URL for ${who} must start with postgres: or postgresql:`);
  }
  for (const name of REDIRECTING_PARAMS) {
    if (parsed.searchParams.has(name)) {
      throw new Error(
        `DATABASE_URL for ${who} may not set ${name} in its query: postgres.js would use it in place of ` +
          `the address's own ${name}`,
      );
    }
  }
  if (parsed.hostname.includes(",")) {
    throw new Error(`DATABASE_URL for ${who} must name one host, not a list`);
  }
  if (!LOCAL_HOSTS.has(parsed.hostname)) {
    const sentence = who.charAt(0).toUpperCase() + who.slice(1);
    throw new Error(`${sentence} only run against a Postgres on this machine (127.0.0.1, localhost or ::1)`);
  }
  return { url, where: `${parsed.hostname}:${parsed.port || "5432"}` };
}
