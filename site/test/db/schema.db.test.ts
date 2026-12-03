// The database schema (src/server/db/schema.ts and its migration in drizzle/) against a real Postgres, each test in a
// database of its own (test/db/helpers.ts), and the shared client in src/server/db/client.ts.
// Needs Postgres: `docker compose up -d --wait` in site/.
import { eq, sql } from "drizzle-orm";
import postgres from "postgres";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { Db } from "../../src/server/db/client";
import { daily, player, puzzle, result } from "../../src/server/db/schema";
import { requireDatabase, testTarget, withDb } from "./helpers";

beforeAll(requireDatabase);

const MAP = "m0f3a5c7e9b1d";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function newPlayer(db: Db): Promise<string> {
  const [row] = await db.insert(player).values({}).returning({ id: player.id });
  return row.id;
}

/** The daily schedule's row for `number`. */
async function newDay(db: Db, number: number): Promise<void> {
  await db.insert(daily).values({ number, mapId: MAP, year: 1950, viewLon: 10.5, viewLat: 20.25 });
}

const dailyPuzzle = (dailyNumber: number) =>
  ({ kind: "daily", mapId: MAP, year: 1950, viewLon: 10.5, viewLat: 20.25, dailyNumber }) as const;
const randomPuzzle = (playerId: string) =>
  ({ kind: "random", mapId: MAP, year: 1962, viewLon: -40, viewLat: 5, playerId }) as const;

async function newPuzzle(db: Db, values: typeof puzzle.$inferInsert): Promise<string> {
  const [row] = await db.insert(puzzle).values(values).returning({ id: puzzle.id });
  return row.id;
}

const aResult = (playerId: string, puzzleId: string, over: Partial<typeof result.$inferInsert> = {}) => ({
  playerId,
  puzzleId,
  guessYear: 1951,
  distance: 1,
  score: 96,
  localDate: "2027-01-10",
  tookMs: 5000,
  ...over,
});

/** Expects `query` to be refused by Postgres with this SQLSTATE `code` and this constraint's name. */
async function refused(query: PromiseLike<unknown>, code: string, constraint: string): Promise<void> {
  const error = await Promise.resolve(query).then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error, `expected ${constraint} to refuse it`).toBeInstanceOf(Error);
  // Drizzle wraps the driver's error in its own ("Failed query: ..."), with Postgres's error as the cause.
  const cause = (error as Error).cause;
  expect(cause).toBeInstanceOf(postgres.PostgresError);
  expect(cause).toMatchObject({ code, constraint_name: constraint });
  expect((cause as Error).message).toContain(constraint);
}
const UNIQUE = "23505";
const CHECK = "23514";
const FOREIGN_KEY = "23503";

describe("tables", () => {
  test("have the planned columns, types and nullability: only the two optional puzzle columns and a result's spread key may be null", async () => {
    const columns = await withDb(async (db) => {
      const rows = await db.execute<{ table_name: string; column_name: string; data_type: string; is_nullable: string }>(
        sql`select table_name, column_name, data_type, is_nullable from information_schema.columns
            where table_schema = 'public' order by table_name, ordinal_position`,
      );
      return rows.map((r) => `${r.table_name}.${r.column_name} ${r.data_type}${r.is_nullable === "YES" ? " null" : ""}`);
    });
    expect(columns).toEqual([
      "daily.number integer",
      "daily.map_id text",
      "daily.year integer",
      "daily.view_lon real",
      "daily.view_lat real",
      "player.id uuid",
      "player.created_at timestamp with time zone",
      "puzzle.id uuid",
      "puzzle.kind text",
      "puzzle.map_id text",
      "puzzle.year integer",
      "puzzle.view_lon real",
      "puzzle.view_lat real",
      "puzzle.daily_number integer null",
      "puzzle.player_id uuid null",
      "puzzle.created_at timestamp with time zone",
      "result.id uuid",
      "result.player_id uuid",
      "result.puzzle_id uuid",
      "result.guess_year integer",
      "result.distance integer",
      "result.score integer",
      "result.local_date date",
      "result.took_ms integer",
      "result.created_at timestamp with time zone",
      "result.spread_key text null",
    ]);
  });

  test("ids and creation times are filled in by the database", async () => {
    await withDb(async (db) => {
      const before = Date.now();
      const [row] = await db.insert(player).values({}).returning();
      expect(row.id).toMatch(UUID);
      expect(row.createdAt).toBeInstanceOf(Date);
      expect(Math.abs(row.createdAt.getTime() - before)).toBeLessThan(60_000);
      await newDay(db, 1);
      const puzzleId = await newPuzzle(db, dailyPuzzle(1));
      const [stored] = await db.insert(result).values(aResult(row.id, puzzleId)).returning();
      expect([puzzleId, stored.id]).toEqual([expect.stringMatching(UUID), expect.stringMatching(UUID)]);
      expect(stored.localDate).toBe("2027-01-10");
    });
  });

  test("are made in the test's own database, and the database in DATABASE_URL is left as it was", async () => {
    const main = postgres(testTarget().url, { max: 1, onnotice: () => {} });
    const ours = () => main`select table_schema, table_name from information_schema.tables
      where table_name in ('player', 'daily', 'puzzle', 'result', '__drizzle_migrations') order by 1, 2`;
    try {
      const before = await ours();
      // CI starts from an empty database, so there `public` must hold none of the tables, before or after.
      if (process.env.CI) expect(before).toEqual([]);
      const name = await withDb(async (db, name) => {
        const [here] = await db.execute<{ db: string }>(sql`select current_database() as db`);
        expect(here.db).toBe(name);
        const tables = await db.execute<{ table_name: string }>(
          sql`select table_name from information_schema.tables where table_schema = 'public' order by 1`,
        );
        expect(tables.map((t) => t.table_name)).toEqual(["daily", "player", "puzzle", "result"]);
        await newPlayer(db);
        return name;
      });
      expect(await main`select 1 from pg_database where datname = ${name}`).toHaveLength(0);
      expect(await ours()).toEqual(before);
    } finally {
      await main.end();
    }
  });

  test("the test database is dropped even when the test throws", async () => {
    let name = "";
    await expect(
      withDb(async (_db, n) => {
        name = n;
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    const main = postgres(testTarget().url, { max: 1, onnotice: () => {} });
    try {
      expect(name).toMatch(/^globeyear_test_[0-9a-f]{12}$/);
      expect(await main`select 1 from pg_database where datname = ${name}`).toHaveLength(0);
    } finally {
      await main.end();
    }
  });
});

describe("result", () => {
  test("a player has one result per puzzle", async () => {
    await withDb(async (db) => {
      const [a, b] = [await newPlayer(db), await newPlayer(db)];
      await newDay(db, 1);
      const puzzleId = await newPuzzle(db, dailyPuzzle(1));
      await db.insert(result).values(aResult(a, puzzleId));
      await refused(
        db.insert(result).values(aResult(a, puzzleId, { guessYear: 1990, distance: 40, score: 19 })),
        UNIQUE,
        "result_player_puzzle_unique",
      );
      await db.insert(result).values(aResult(b, puzzleId)); // another player may answer the same puzzle
      const rows = await db.select().from(result).where(eq(result.puzzleId, puzzleId));
      expect(rows.map((r) => [r.playerId, r.guessYear]).sort()).toEqual([[a, 1951], [b, 1951]].sort());
    });
  });

  test("a score is from 0 to 100", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      const ids = [await newPuzzle(db, randomPuzzle(p)), await newPuzzle(db, randomPuzzle(p))];
      await refused(db.insert(result).values(aResult(p, ids[0], { score: -1 })), CHECK, "result_score_check");
      await refused(db.insert(result).values(aResult(p, ids[0], { score: 101 })), CHECK, "result_score_check");
      await db.insert(result).values([aResult(p, ids[0], { score: 0 }), aResult(p, ids[1], { score: 100 })]);
    });
  });

  test("a distance is never negative", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      const id = await newPuzzle(db, randomPuzzle(p));
      await refused(db.insert(result).values(aResult(p, id, { distance: -1 })), CHECK, "result_distance_check");
      await db.insert(result).values(aResult(p, id, { distance: 0, score: 100 }));
    });
  });

  test("the time taken is from 0 to 24 hours in milliseconds", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      const ids = [await newPuzzle(db, randomPuzzle(p)), await newPuzzle(db, randomPuzzle(p))];
      await refused(db.insert(result).values(aResult(p, ids[0], { tookMs: -1 })), CHECK, "result_took_ms_check");
      await refused(
        db.insert(result).values(aResult(p, ids[0], { tookMs: 86_400_001 })),
        CHECK,
        "result_took_ms_check",
      );
      await db.insert(result).values([aResult(p, ids[0], { tookMs: 0 }), aResult(p, ids[1], { tookMs: 86_400_000 })]);
    });
  });

  test("a spread key is empty or 43 base64url characters, so an address cannot be stored in its place", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      const ids = [await newPuzzle(db, randomPuzzle(p)), await newPuzzle(db, randomPuzzle(p))];
      for (const spreadKey of ["203.0.113.5", "2001:db8::/64", "a".repeat(42), "a".repeat(44), "a".repeat(42) + "="]) {
        await refused(db.insert(result).values(aResult(p, ids[0], { spreadKey })), CHECK, "result_spread_key_check");
      }
      await db.insert(result).values([aResult(p, ids[0], { spreadKey: "A-z_9".repeat(8) + "abc" }), aResult(p, ids[1], { spreadKey: null })]);
    });
  });
});

describe("player", () => {
  test("deleting a player deletes their results and their random puzzles, and nobody else's", async () => {
    await withDb(async (db) => {
      const [a, b] = [await newPlayer(db), await newPlayer(db)];
      await newDay(db, 1);
      const shared = await newPuzzle(db, dailyPuzzle(1));
      const mine = await newPuzzle(db, randomPuzzle(a));
      const theirs = await newPuzzle(db, randomPuzzle(b));
      await db.insert(result).values([aResult(a, shared), aResult(a, mine), aResult(b, shared), aResult(b, theirs)]);

      await db.delete(player).where(eq(player.id, a));

      expect(await db.select({ id: player.id }).from(player)).toEqual([{ id: b }]);
      const puzzles = await db.select({ id: puzzle.id }).from(puzzle);
      expect(puzzles.map((p) => p.id).sort()).toEqual([shared, theirs].sort());
      const results = await db.select({ playerId: result.playerId, puzzleId: result.puzzleId }).from(result);
      expect(results.map((r) => `${r.playerId} ${r.puzzleId}`).sort()).toEqual(
        [`${b} ${shared}`, `${b} ${theirs}`].sort(),
      );
      expect(await db.select().from(daily)).toHaveLength(1);
    });
  });
});

describe("puzzle", () => {
  test("a kind other than daily or random is refused", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      // The cast gets 'weekly' past the type, as a hand-written query could; the database must still refuse it.
      const weekly = { ...randomPuzzle(p), kind: "weekly" as "random" };
      await refused(db.insert(puzzle).values(weekly), CHECK, "puzzle_kind_check");
    });
  });

  test("a daily puzzle names its day in the schedule and belongs to no player", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      await newDay(db, 1);
      await refused(
        db.insert(puzzle).values({ ...dailyPuzzle(1), dailyNumber: null }),
        CHECK,
        "puzzle_daily_shape_check",
      );
      await refused(db.insert(puzzle).values({ ...dailyPuzzle(1), playerId: p }), CHECK, "puzzle_daily_shape_check");
      await refused(db.insert(puzzle).values(dailyPuzzle(2)), FOREIGN_KEY, "puzzle_daily_number_daily_number_fk");
      await newPuzzle(db, dailyPuzzle(1));
    });
  });

  test("a random puzzle belongs to a player and names no day", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      await newDay(db, 1);
      await refused(
        db.insert(puzzle).values({ ...randomPuzzle(p), playerId: null }),
        CHECK,
        "puzzle_random_shape_check",
      );
      await refused(
        db.insert(puzzle).values({ ...randomPuzzle(p), dailyNumber: 1 }),
        CHECK,
        "puzzle_random_shape_check",
      );
      await newPuzzle(db, randomPuzzle(p));
    });
  });

  test("two daily puzzles cannot share a day, while random puzzles may repeat", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      await newDay(db, 1);
      await newPuzzle(db, dailyPuzzle(1));
      await refused(db.insert(puzzle).values(dailyPuzzle(1)), UNIQUE, "puzzle_daily_number_unique");
      await newPuzzle(db, randomPuzzle(p));
      await newPuzzle(db, randomPuzzle(p));
      expect(await db.select().from(puzzle).where(eq(puzzle.kind, "random"))).toHaveLength(2);
    });
  });

  test("a map id has the catalogue's form", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      for (const mapId of ["", "m0f3a5c7e9b1", "m0f3a5c7e9b1dd", "M0F3A5C7E9B1D", "m0f3a5c7e9b1g", "../etc/passwd"]) {
        await refused(db.insert(puzzle).values({ ...randomPuzzle(p), mapId }), CHECK, "puzzle_map_id_check");
      }
    });
  });
});

describe("daily", () => {
  test("a map id has the catalogue's form", async () => {
    await withDb(async (db) => {
      for (const mapId of ["", "m0f3a5c7e9b1", "M0F3A5C7E9B1D", "x0f3a5c7e9b1d"]) {
        await refused(
          db.insert(daily).values({ number: 1, mapId, year: 1950, viewLon: 0, viewLat: 0 }),
          CHECK,
          "daily_map_id_check",
        );
      }
    });
  });

  test("numbers start at 1", async () => {
    await withDb(async (db) => {
      await refused(
        db.insert(daily).values({ number: 0, mapId: MAP, year: 1950, viewLon: 0, viewLat: 0 }),
        CHECK,
        "daily_number_check",
      );
      await newDay(db, 1);
      await refused(
        db.insert(daily).values({ number: 1, mapId: MAP, year: 1951, viewLon: 0, viewLat: 0 }),
        UNIQUE,
        "daily_pkey",
      );
    });
  });
});

describe("client", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  test("loads without DATABASE_URL, and using it then says what is missing", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const { db } = await import("../../src/server/db/client");
    expect(() => db()).toThrow("DATABASE_URL is not set");
  });

  test("a malformed DATABASE_URL is refused without being printed", async () => {
    const secret = "s3cret-pw";
    for (const value of [`not a url ${secret}`, `mysql://user:${secret}@127.0.0.1/x`]) {
      vi.stubEnv("DATABASE_URL", value);
      const { db } = await import("../../src/server/db/client");
      const error = (() => {
        try {
          db();
        } catch (e) {
          return e as Error;
        }
      })();
      expect(error?.message).toMatch(/^DATABASE_URL /);
      expect(`${error?.message} ${String(error?.cause)}`).not.toContain(secret);
    }
  });

  test("connects with DATABASE_URL and keeps one pool for the process", async () => {
    vi.stubEnv("DATABASE_URL", testTarget().url);
    const { db } = await import("../../src/server/db/client");
    const first = db();
    try {
      expect(db()).toBe(first);
      vi.resetModules(); // what a hot reload in `next dev` does: the module runs again
      const again = await import("../../src/server/db/client");
      expect(again.db()).toBe(first);
      const [row] = await first.execute<{ one: number }>(sql`select 1 as one`);
      expect(row.one).toBe(1);
    } finally {
      await first.$client.end();
      delete (globalThis as { globeyearDb?: unknown }).globeyearDb; // where client.ts keeps the process's client
    }
  });
});

describe("testTarget", () => {
  const secret = "s3cret-pw";
  const local = `postgres://globeyear:${secret}@127.0.0.1:5433/globeyear`;

  /** The message testTarget refuses `url` with, checked to leave out the address's password. */
  function refusal(url: string): string {
    let error: unknown;
    try {
      testTarget({ DATABASE_URL: url });
    } catch (e) {
      error = e;
    }
    expect(error, `expected ${url} to be refused`).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).not.toContain(secret);
    return message;
  }

  test("a host query parameter is refused, because postgres.js would connect to that host instead", () => {
    expect(refusal(`${local}?host=192.0.2.10`)).toContain("host");
    expect(refusal(`${local}?sslmode=disable&host=/var/run/postgresql`)).toContain("host"); // a unix socket directory
  });

  test("a port query parameter is refused, because postgres.js would use it in place of the address's port", () => {
    expect(refusal(`${local}?port=5432`)).toContain("port");
  });

  test("a list of hosts is refused, in the query or in the address", () => {
    refusal(`${local}?host=localhost,192.0.2.10`);
    expect(refusal(`postgres://globeyear:${secret}@127.0.0.1,192.0.2.10:5433/globeyear`)).toContain("one host");
    // URL ends the host at the #, while postgres.js reads on to the first / and finds two hosts.
    refusal(`postgres://globeyear:${secret}@127.0.0.1:5433#,192.0.2.10/globeyear`);
  });

  test("a scheme other than postgres: or postgresql: is refused, because URL reads another host than postgres.js", () => {
    // For http: URL takes the backslash as the end of the host (127.0.0.1); postgres.js reads the host after the @.
    expect(refusal(`http://127.0.0.1\\@db.example.com/globeyear`)).toContain("postgres:");
    expect(refusal(`https://globeyear:${secret}@127.0.0.1:5433/globeyear`)).toContain("postgres:");
    expect(refusal(`mysql://globeyear:${secret}@127.0.0.1:5433/globeyear`)).toContain("postgres:");
    expect(testTarget({ DATABASE_URL: `postgresql://globeyear:${secret}@127.0.0.1:5433/globeyear` }).where).toBe("127.0.0.1:5433");
  });

  test("a # is refused, because postgres.js reads the host after it while URL reads the one before", () => {
    expect(refusal(`postgres://globeyear:${secret}@127.0.0.1:5433#@192.0.2.10/globeyear`)).toContain("#");
  });

  test("the local default and a local address with a harmless parameter are accepted, and postgres.js reads the same host", () => {
    const cases = [
      [{}, "127.0.0.1:5433"],
      [{ DATABASE_URL: `postgres://globeyear:${secret}@localhost:5433/globeyear?sslmode=disable` }, "localhost:5433"],
    ] as const;
    for (const [env, where] of cases) {
      const target = testTarget(env);
      expect(target.where).toBe(where);
      const { host, port } = postgres(target.url).options; // only parses the address; nothing connects
      expect(`${host.join(",")}:${port.join(",")}`).toBe(where);
    }
  });
});
