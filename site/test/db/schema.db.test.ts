// The database schema (src/server/db/schema.ts and its migration in drizzle/) against a real Postgres, each test in a
// database of its own (test/db/helpers.ts), and the shared client in src/server/db/client.ts.
// Needs Postgres: `docker compose up -d --wait` in site/.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { Db } from "../../src/server/db/client";
import { CATALOGUE_ERAS } from "../../src/server/catalogue-schema";
import { allErasRound, daily, dayRound, eraDaily, player, puzzle, randomSet, result } from "../../src/server/db/schema";
import { MIGRATIONS, olderMigrations, requireDatabase, testTarget, withDb } from "./helpers";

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
  test("have the planned columns, types and nullability: only the seven optional puzzle columns, a result's spread key and a code's use may be null", async () => {
    const columns = await withDb(async (db) => {
      const rows = await db.execute<{ table_name: string; column_name: string; data_type: string; is_nullable: string }>(
        sql`select table_name, column_name, data_type, is_nullable from information_schema.columns
            where table_schema = 'public' order by table_name, ordinal_position`,
      );
      return rows.map((r) => `${r.table_name}.${r.column_name} ${r.data_type}${r.is_nullable === "YES" ? " null" : ""}`);
    });
    expect(columns).toEqual([
      "account.id uuid",
      "account.player_id uuid",
      "account.email text",
      "account.created_at timestamp with time zone",
      "all_eras_round.number integer",
      "all_eras_round.round_no integer",
      "all_eras_round.era text",
      "all_eras_round.map_id text",
      "all_eras_round.year integer",
      "all_eras_round.view_lon real",
      "all_eras_round.view_lat real",
      "auth_limit.key text",
      "auth_limit.window_start timestamp with time zone",
      "auth_limit.expires_at timestamp with time zone",
      "auth_limit.count integer",
      "daily.number integer",
      "daily.map_id text",
      "daily.year integer",
      "daily.view_lon real",
      "daily.view_lat real",
      "day_round.era text",
      "day_round.number integer",
      "day_round.round_no integer",
      "day_round.map_id text",
      "day_round.year integer",
      "day_round.view_lon real",
      "day_round.view_lat real",
      "era_daily.era text",
      "era_daily.number integer",
      "era_daily.map_id text",
      "era_daily.year integer",
      "era_daily.view_lon real",
      "era_daily.view_lat real",
      "login_code.email text",
      "login_code.purpose text",
      "login_code.code_hash text",
      "login_code.created_at timestamp with time zone",
      "login_code.expires_at timestamp with time zone",
      "login_code.attempts integer",
      "login_code.used_at timestamp with time zone null",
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
      "puzzle.era text",
      "puzzle.era_day integer null",
      "puzzle.round_day integer null",
      "puzzle.round_no integer null",
      "puzzle.set_id uuid null",
      "puzzle.all_eras_day integer null",
      "random_set.id uuid",
      "random_set.player_id uuid",
      "random_set.era text",
      "random_set.created_at timestamp with time zone",
      "referral_count.day date",
      "referral_count.tag text",
      "referral_count.visits integer",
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
      "session.id text",
      "session.account_id uuid",
      "session.created_at timestamp with time zone",
      "session.last_used_at timestamp with time zone",
      "session.expires_at timestamp with time zone",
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
      where table_name in ('account', 'auth_limit', 'login_code', 'player', 'daily', 'puzzle', 'result', 'session', '__drizzle_migrations') order by 1, 2`;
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
        expect(tables.map((t) => t.table_name)).toEqual(["account", "all_eras_round", "auth_limit", "daily", "day_round", "era_daily", "login_code", "player", "puzzle", "random_set", "referral_count", "result", "session"]);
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

/** How many committed migrations come before the one named `name` (its tag without the number), as olderMigrations counts. */
async function migrationsBefore(name: string): Promise<number> {
  const journal = JSON.parse(await readFile(join(MIGRATIONS, "meta", "_journal.json"), "utf8")) as { entries: Array<{ tag: string }> };
  const index = journal.entries.findIndex((e) => e.tag.replace(/^\d+_/, "") === name);
  if (index < 0) throw new Error(`no committed migration named ${name}`);
  return index;
}

describe("player", () => {
  test("deleting a player deletes their results and nobody else's; their random puzzles stay, with no owner", async () => {
    await withDb(async (db) => {
      const [a, b] = [await newPlayer(db), await newPlayer(db)];
      await newDay(db, 1);
      const shared = await newPuzzle(db, dailyPuzzle(1));
      const mine = await newPuzzle(db, randomPuzzle(a));
      const theirs = await newPuzzle(db, randomPuzzle(b));
      // b also played a's random puzzle (a round is found by its puzzle id): b's result must outlive a
      await db
        .insert(result)
        .values([aResult(a, shared), aResult(a, mine), aResult(b, shared), aResult(b, theirs), aResult(b, mine)]);

      await db.delete(player).where(eq(player.id, a));

      expect(await db.select({ id: player.id }).from(player)).toEqual([{ id: b }]);
      const puzzles = await db.select({ id: puzzle.id, playerId: puzzle.playerId }).from(puzzle);
      expect(puzzles.map((p) => `${p.id} ${p.playerId}`).sort()).toEqual(
        [`${shared} null`, `${mine} null`, `${theirs} ${b}`].sort(),
      );
      const results = await db.select({ playerId: result.playerId, puzzleId: result.puzzleId }).from(result);
      expect(results.map((r) => `${r.playerId} ${r.puzzleId}`).sort()).toEqual(
        [`${b} ${shared}`, `${b} ${theirs}`, `${b} ${mine}`].sort(),
      );
      expect(await db.select().from(daily)).toHaveLength(1);
    });
  });

  test("deleting a player deletes their daily results; the daily puzzles and other players' daily results stay", async () => {
    await withDb(async (db) => {
      const [a, b] = [await newPlayer(db), await newPlayer(db)];
      await newDay(db, 1);
      await newDay(db, 2);
      const [day1, day2] = [await newPuzzle(db, dailyPuzzle(1)), await newPuzzle(db, dailyPuzzle(2))];
      await db.insert(result).values([aResult(a, day1), aResult(a, day2), aResult(b, day1)]);

      await db.delete(player).where(eq(player.id, a));

      const puzzles = await db.select({ id: puzzle.id, playerId: puzzle.playerId }).from(puzzle);
      expect(puzzles.map((p) => p.id).sort()).toEqual([day1, day2].sort());
      expect(puzzles.every((p) => p.playerId === null)).toBe(true);
      const results = await db.select({ playerId: result.playerId, puzzleId: result.puzzleId }).from(result);
      expect(results).toEqual([{ playerId: b, puzzleId: day1 }]);
      expect(await db.select().from(daily)).toHaveLength(2);
    });
  });

  test("a database migrated from the previous version keeps other players' results when a player is deleted", async () => {
    const parent = await mkdtemp(join(tmpdir(), "globeyear-migrations-"));
    try {
      // the tables as the previous version had them: migrations 0000 to 0002, where the delete cascaded
      await withDb(async (db) => {
        const [{ id: a }] = await db.execute<{ id: string }>(sql`insert into player default values returning id`);
        const [{ id: b }] = await db.execute<{ id: string }>(sql`insert into player default values returning id`);
        const [{ id: mine }] = await db.execute<{ id: string }>(
          sql`insert into puzzle (kind, map_id, year, view_lon, view_lat, player_id) values ('random', ${MAP}, 1950, 1, 2, ${a}) returning id`,
        );
        await db.insert(result).values([aResult(a, mine), aResult(b, mine)]);

        await migrate(db, { migrationsFolder: MIGRATIONS });
        await db.delete(player).where(eq(player.id, a));

        expect(await db.select({ playerId: puzzle.playerId }).from(puzzle)).toEqual([{ playerId: null }]);
        expect(await db.select({ playerId: result.playerId }).from(result)).toEqual([{ playerId: b }]);
      }, await olderMigrations(parent, await migrationsBefore("random-owner-set-null")));
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  });
});

describe("puzzle", () => {
  test("a kind other than daily, random, day_round or all_eras_round is refused", async () => {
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

  test("a random puzzle names no day, and may have no owner (its player was deleted)", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      await newDay(db, 1);
      // the state a deleted owner leaves (on delete set null); the site itself always gives one (newRandom)
      await newPuzzle(db, { ...randomPuzzle(p), playerId: null });
      await refused(
        db.insert(puzzle).values({ ...randomPuzzle(p), playerId: null, dailyNumber: 1 }),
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

// The older eras (migration 0002): an era on every puzzle, an older era's schedule in era_daily, and its daily puzzle
// naming its day in era_day. The modern rows and the previous version's statements must work as before.
const ERA_MAP = "ma00000000001";
const eraDay = (number: number, era: "classical-ancient" | "medieval" | "early-modern" = "medieval") =>
  ({ era, number, mapId: ERA_MAP, year: 1000, viewLon: 1, viewLat: 2 }) as const;
const eraDailyPuzzle = (day: number, era: "classical-ancient" | "medieval" | "early-modern" = "medieval") =>
  ({ kind: "daily", era, mapId: ERA_MAP, year: 1000, viewLon: 1, viewLat: 2, eraDay: day }) as const;

describe("the older eras", () => {
  test("a puzzle is modern unless it says otherwise, and its era is one of the four", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      await newDay(db, 1);
      const [modern] = await db.insert(puzzle).values(dailyPuzzle(1)).returning();
      expect([modern.era, modern.eraDay]).toEqual(["modern", null]);
      const [old] = await db.insert(puzzle).values({ ...randomPuzzle(p), era: "medieval" }).returning();
      expect(old.era).toBe("medieval");
      // the check, written out by hand, takes every era the catalogue names
      for (const era of CATALOGUE_ERAS) await newPuzzle(db, { ...randomPuzzle(p), era });
      await refused(db.insert(puzzle).values({ ...randomPuzzle(p), era: "renaissance" as "medieval" }), CHECK, "puzzle_era_check");
    });
  });

  test("an older era's daily names its day in era_day, which its schedule must hold, and never in daily_number", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      await newDay(db, 1);
      await db.insert(eraDaily).values(eraDay(1));
      await refused(db.insert(puzzle).values(eraDailyPuzzle(2)), FOREIGN_KEY, "puzzle_era_day_fk");
      // the day of another era's schedule is not this era's
      await refused(db.insert(puzzle).values(eraDailyPuzzle(1, "early-modern")), FOREIGN_KEY, "puzzle_era_day_fk");
      await refused(db.insert(puzzle).values({ ...eraDailyPuzzle(1), eraDay: null }), CHECK, "puzzle_daily_shape_check");
      await refused(db.insert(puzzle).values({ ...eraDailyPuzzle(1), dailyNumber: 1 }), CHECK, "puzzle_daily_shape_check");
      await refused(db.insert(puzzle).values({ ...eraDailyPuzzle(1), playerId: p }), CHECK, "puzzle_daily_shape_check");
      // a modern daily never has an era_day, and a random puzzle has neither
      await refused(db.insert(puzzle).values({ ...dailyPuzzle(1), eraDay: 1 }), CHECK, "puzzle_daily_shape_check");
      await refused(db.insert(puzzle).values({ ...randomPuzzle(p), era: "medieval", eraDay: 1 }), CHECK, "puzzle_era_day_check");
      await newPuzzle(db, eraDailyPuzzle(1));
    });
  });

  test("one daily per era and day: the modern daily and each era's of one day live side by side", async () => {
    await withDb(async (db) => {
      await newDay(db, 1);
      await db.insert(eraDaily).values([eraDay(1), eraDay(1, "classical-ancient")]);
      await newPuzzle(db, dailyPuzzle(1));
      await newPuzzle(db, eraDailyPuzzle(1));
      await newPuzzle(db, eraDailyPuzzle(1, "classical-ancient"));
      await refused(db.insert(puzzle).values(eraDailyPuzzle(1)), UNIQUE, "puzzle_era_day_unique");
      expect(await db.select().from(puzzle).where(eq(puzzle.kind, "daily"))).toHaveLength(3);
    });
  });

  test("era_daily: an older era only, days from 1, one row per era and day, no year 0, a map id of the catalogue's form", async () => {
    await withDb(async (db) => {
      await refused(db.insert(eraDaily).values({ ...eraDay(1), era: "modern" as "medieval" }), CHECK, "era_daily_era_check");
      await refused(db.insert(eraDaily).values(eraDay(0)), CHECK, "era_daily_number_check");
      await refused(db.insert(eraDaily).values({ ...eraDay(1, "classical-ancient"), year: 0 }), CHECK, "era_daily_year_check");
      await refused(db.insert(eraDaily).values({ ...eraDay(1), mapId: "M0" }), CHECK, "era_daily_map_id_check");
      await db.insert(eraDaily).values([eraDay(1), eraDay(1, "early-modern"), { ...eraDay(2, "classical-ancient"), year: -200 }]);
      await refused(db.insert(eraDaily).values(eraDay(1)), UNIQUE, "era_daily_pkey");
    });
  });

  test("the previous version's rows survive the migration, and its own statements still work after it", async () => {
    const parent = await mkdtemp(join(tmpdir(), "globeyear-migrations-"));
    try {
      // the tables as the previous version had them: migrations 0000 and 0001
      await withDb(async (db) => {
        // written as the previous version writes them, with only the columns it knows
        const [{ id: p }] = await db.execute<{ id: string }>(sql`insert into player default values returning id`);
        await db.execute(sql`insert into daily (number, map_id, year, view_lon, view_lat) values (1, ${MAP}, 1950, 1, 2)`);
        await db.execute(sql`insert into puzzle (kind, map_id, year, view_lon, view_lat, daily_number) values ('daily', ${MAP}, 1950, 1, 2, 1)`);
        await db.execute(sql`insert into puzzle (kind, map_id, year, view_lon, view_lat, player_id) values ('random', ${MAP}, 1950, 1, 2, ${p})`);

        await migrate(db, { migrationsFolder: MIGRATIONS });

        const rows = await db.select({ kind: puzzle.kind, era: puzzle.era, eraDay: puzzle.eraDay }).from(puzzle).orderBy(puzzle.kind);
        expect(rows).toEqual([
          { kind: "daily", era: "modern", eraDay: null },
          { kind: "random", era: "modern", eraDay: null },
        ]);
        // the previous version's daily insert: on conflict on the modern daily's index, which still takes it
        await db.execute(sql`insert into daily (number, map_id, year, view_lon, view_lat) values (2, ${MAP}, 1951, 1, 2)`);
        const insertDaily = (n: number) =>
          db.execute(
            sql`insert into puzzle (kind, map_id, year, view_lon, view_lat, daily_number) values ('daily', ${MAP}, 1951, 1, 2, ${n}) on conflict (daily_number) where kind = 'daily' do nothing`,
          );
        await insertDaily(2);
        await insertDaily(2);
        await insertDaily(1);
        // an older era's daily of day 2 is not the previous version's daily of day 2
        await db.insert(eraDaily).values(eraDay(2));
        await newPuzzle(db, eraDailyPuzzle(2));
        const day2 = await db.execute<{ era: string }>(sql`select * from puzzle where kind = 'daily' and daily_number = 2`);
        expect(day2.map((r) => r.era)).toEqual(["modern"]);
        await db.execute(sql`insert into puzzle (kind, map_id, year, view_lon, view_lat, player_id) values ('random', ${MAP}, 1951, 1, 2, ${p})`);
        expect(await db.select().from(puzzle)).toHaveLength(5);
      }, await olderMigrations(parent, 2));
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  });
});

// The five-map daily (migration 0004, docs/five-map-daily.md, section 3): each era's five-map days in day_round, and a
// round's puzzle of the new kind day_round naming its day and round in round_day and round_no, never in daily_number or
// era_day, so the one-a-day indexes and the previous version's statements see nothing new.
const dayRoundRow = (number: number, roundNo: number, era: (typeof CATALOGUE_ERAS)[number] = "modern") =>
  ({ era, number, roundNo, mapId: MAP, year: 1950, viewLon: 3, viewLat: 4 }) as const;
const roundPuzzle = (roundDay: number, roundNo: number, era: (typeof CATALOGUE_ERAS)[number] = "modern") =>
  ({ kind: "day_round", era, mapId: MAP, year: 1950, viewLon: 3, viewLat: 4, roundDay, roundNo }) as const;

describe("the five-map daily", () => {
  test("day_round: every era, days from 1, rounds 1 to 5, one row per era, day and round, no year 0, a map id of the catalogue's form", async () => {
    await withDb(async (db) => {
      for (const era of CATALOGUE_ERAS) await db.insert(dayRound).values(dayRoundRow(1, 1, era));
      await refused(db.insert(dayRound).values({ ...dayRoundRow(1, 2), era: "renaissance" as "modern" }), CHECK, "day_round_era_check");
      await refused(db.insert(dayRound).values(dayRoundRow(0, 1)), CHECK, "day_round_number_check");
      await refused(db.insert(dayRound).values(dayRoundRow(1, 0)), CHECK, "day_round_round_no_check");
      await refused(db.insert(dayRound).values(dayRoundRow(1, 6)), CHECK, "day_round_round_no_check");
      await refused(db.insert(dayRound).values({ ...dayRoundRow(1, 2), year: 0 }), CHECK, "day_round_year_check");
      await refused(db.insert(dayRound).values({ ...dayRoundRow(1, 2), mapId: "M0" }), CHECK, "day_round_map_id_check");
      await refused(db.insert(dayRound).values(dayRoundRow(1, 1)), UNIQUE, "day_round_pkey");
      await db.insert(dayRound).values([2, 3, 4, 5].map((r) => dayRoundRow(1, r)));
      await db.insert(dayRound).values({ ...dayRoundRow(1, 2, "classical-ancient"), year: -200 });
      expect(await db.select().from(dayRound)).toHaveLength(9);
    });
  });

  test("a round's puzzle names its era, day and round, which day_round must hold, and belongs to no player", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      await newDay(db, 1);
      await db.insert(eraDaily).values(eraDay(1));
      await db.insert(dayRound).values([dayRoundRow(1, 1), dayRoundRow(1, 2, "medieval")]);
      await refused(db.insert(puzzle).values(roundPuzzle(1, 2)), FOREIGN_KEY, "puzzle_day_round_fk");
      await refused(db.insert(puzzle).values(roundPuzzle(2, 1)), FOREIGN_KEY, "puzzle_day_round_fk");
      // the round of another era's day is not this era's
      await refused(db.insert(puzzle).values(roundPuzzle(1, 1, "medieval")), FOREIGN_KEY, "puzzle_day_round_fk");
      // A null in either would let the composite foreign key pass with no day_round row behind it.
      await refused(db.insert(puzzle).values({ ...roundPuzzle(1, 1), roundDay: null }), CHECK, "puzzle_day_round_shape_check");
      await refused(db.insert(puzzle).values({ ...roundPuzzle(1, 1), roundNo: null }), CHECK, "puzzle_day_round_shape_check");
      await refused(db.insert(puzzle).values({ ...roundPuzzle(1, 1), roundNo: 6 }), CHECK, "puzzle_day_round_shape_check");
      await refused(db.insert(puzzle).values({ ...roundPuzzle(1, 1), roundNo: 0 }), CHECK, "puzzle_day_round_shape_check");
      await refused(db.insert(puzzle).values({ ...roundPuzzle(1, 1), playerId: p }), CHECK, "puzzle_day_round_shape_check");
      await refused(db.insert(puzzle).values({ ...roundPuzzle(1, 1), dailyNumber: 1 }), CHECK, "puzzle_day_round_shape_check");
      await refused(db.insert(puzzle).values({ ...roundPuzzle(1, 2, "medieval"), eraDay: 1 }), CHECK, "puzzle_day_round_shape_check");
      const [row] = await db.insert(puzzle).values(roundPuzzle(1, 1)).returning();
      expect([row.kind, row.era, row.roundDay, row.roundNo, row.dailyNumber, row.eraDay, row.playerId]).toEqual(["day_round", "modern", 1, 1, null, null, null]);
      await newPuzzle(db, roundPuzzle(1, 2, "medieval"));
    });
  });

  test("a daily or random puzzle leaves round_day and round_no empty", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      await newDay(db, 1);
      await db.insert(eraDaily).values(eraDay(1));
      await db.insert(dayRound).values(dayRoundRow(1, 1));
      await refused(db.insert(puzzle).values({ ...dailyPuzzle(1), roundDay: 1 }), CHECK, "puzzle_round_day_check");
      await refused(db.insert(puzzle).values({ ...dailyPuzzle(1), roundNo: 1 }), CHECK, "puzzle_round_no_check");
      await refused(db.insert(puzzle).values({ ...eraDailyPuzzle(1), roundDay: 1, roundNo: 1 }), CHECK, "puzzle_round_day_check");
      await refused(db.insert(puzzle).values({ ...randomPuzzle(p), roundDay: 1 }), CHECK, "puzzle_round_day_check");
      await refused(db.insert(puzzle).values({ ...randomPuzzle(p), roundNo: 1 }), CHECK, "puzzle_round_no_check");
    });
  });

  test("one puzzle per era, day and round, beside the day's one-map dailies", async () => {
    await withDb(async (db) => {
      await newDay(db, 1);
      await db.insert(eraDaily).values(eraDay(1));
      await db.insert(dayRound).values([dayRoundRow(1, 1), dayRoundRow(1, 2), dayRoundRow(1, 1, "medieval")]);
      await newPuzzle(db, dailyPuzzle(1));
      await newPuzzle(db, eraDailyPuzzle(1));
      for (const values of [roundPuzzle(1, 1), roundPuzzle(1, 2), roundPuzzle(1, 1, "medieval")]) await newPuzzle(db, values);
      await refused(db.insert(puzzle).values(roundPuzzle(1, 1)), UNIQUE, "puzzle_day_round_unique");
      // the day's round puzzles are neither the modern daily of day 1 nor an era's
      const daily1 = await db.execute(sql`select * from puzzle where kind = 'daily' and daily_number = 1`);
      expect(daily1).toHaveLength(1);
      expect(await db.select().from(puzzle)).toHaveLength(5);
    });
  });

  test("the previous version's rows survive the migration, and its own statements still work after it", async () => {
    const parent = await mkdtemp(join(tmpdir(), "globeyear-migrations-"));
    try {
      // the tables as the previous version had them: migrations 0000 to 0003
      await withDb(async (db) => {
        // written as the previous version writes them, with only the columns it knows
        const [{ id: p }] = await db.execute<{ id: string }>(sql`insert into player default values returning id`);
        await db.execute(sql`insert into daily (number, map_id, year, view_lon, view_lat) values (1, ${MAP}, 1950, 1, 2)`);
        await db.execute(sql`insert into era_daily (era, number, map_id, year, view_lon, view_lat) values ('medieval', 1, ${ERA_MAP}, 1000, 1, 2)`);
        const [{ id: modern1 }] = await db.execute<{ id: string }>(
          sql`insert into puzzle (kind, map_id, year, view_lon, view_lat, daily_number) values ('daily', ${MAP}, 1950, 1, 2, 1) returning id`,
        );
        await db.execute(sql`insert into puzzle (kind, era, map_id, year, view_lon, view_lat, era_day) values ('daily', 'medieval', ${ERA_MAP}, 1000, 1, 2, 1)`);
        const [{ id: mine }] = await db.execute<{ id: string }>(
          sql`insert into puzzle (kind, map_id, year, view_lon, view_lat, player_id) values ('random', ${MAP}, 1950, 1, 2, ${p}) returning id`,
        );
        await db.insert(result).values([aResult(p, modern1), aResult(p, mine)]);

        await migrate(db, { migrationsFolder: MIGRATIONS });

        const rows = await db
          .select({ kind: puzzle.kind, era: puzzle.era, roundDay: puzzle.roundDay, roundNo: puzzle.roundNo })
          .from(puzzle)
          .orderBy(puzzle.kind, puzzle.era);
        expect(rows).toEqual([
          { kind: "daily", era: "medieval", roundDay: null, roundNo: null },
          { kind: "daily", era: "modern", roundDay: null, roundNo: null },
          { kind: "random", era: "modern", roundDay: null, roundNo: null },
        ]);

        // the new version's five-map day 2, written beside what the previous version writes for the same day
        await db.insert(dayRound).values([dayRoundRow(2, 1), dayRoundRow(2, 1, "medieval")]);
        await newPuzzle(db, roundPuzzle(2, 1));
        await newPuzzle(db, roundPuzzle(2, 1, "medieval"));

        // the previous version's daily inserts: on conflict on the one-a-day indexes, which still take them
        await db.execute(sql`insert into daily (number, map_id, year, view_lon, view_lat) values (2, ${MAP}, 1951, 1, 2)`);
        await db.execute(sql`insert into era_daily (era, number, map_id, year, view_lon, view_lat) values ('medieval', 2, ${ERA_MAP}, 1001, 1, 2)`);
        const insertDaily = (n: number) =>
          db.execute(
            sql`insert into puzzle (kind, map_id, year, view_lon, view_lat, daily_number) values ('daily', ${MAP}, 1951, 1, 2, ${n}) on conflict (daily_number) where kind = 'daily' do nothing`,
          );
        const insertEraDaily = (n: number) =>
          db.execute(
            sql`insert into puzzle (kind, era, map_id, year, view_lon, view_lat, era_day) values ('daily', 'medieval', ${ERA_MAP}, 1001, 1, 2, ${n}) on conflict (era, era_day) do nothing`,
          );
        for (const n of [2, 2, 1]) await insertDaily(n);
        for (const n of [2, 2, 1]) await insertEraDaily(n);
        // its reads of a day find its own one-map daily only, never a round of the five-map day
        const day2 = await db.execute<{ era: string }>(sql`select * from puzzle where kind = 'daily' and daily_number = 2`);
        expect(day2.map((r) => r.era)).toEqual(["modern"]);
        const eraDay2 = await db.execute<{ kind: string }>(sql`select * from puzzle where kind = 'daily' and era = 'medieval' and era_day = 2`);
        expect(eraDay2.map((r) => r.kind)).toEqual(["daily"]);
        await db.execute(sql`insert into puzzle (kind, map_id, year, view_lon, view_lat, player_id) values ('random', ${MAP}, 1951, 1, 2, ${p})`);
        const [{ count }] = await db.execute<{ count: number }>(sql`select count(*)::int as count from puzzle where kind in ('daily', 'random')`);
        expect(count).toBe(6);
        // and deleting a player still keeps their random puzzles, ownerless, as 0003 made it
        await db.execute(sql`delete from player where id = ${p}`);
        expect(await db.select().from(result)).toEqual([]);
        expect(await db.execute(sql`select 1 from puzzle where kind = 'random' and player_id is null`)).toHaveLength(2);
      }, await olderMigrations(parent, 4));
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  });
});

describe("random sets", () => {
  /** A set of `era` for `playerId`, and its id. */
  async function newSet(db: Db, playerId: string, era: (typeof CATALOGUE_ERAS)[number] = "modern"): Promise<string> {
    const [row] = await db.insert(randomSet).values({ playerId, era }).returning({ id: randomSet.id });
    return row.id;
  }
  const setRound = (playerId: string, setId: string, roundNo: number) => ({ ...randomPuzzle(playerId), setId, roundNo });

  test("random_set: a player and an era of the four, its id and creation time filled in by the database", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      for (const era of CATALOGUE_ERAS) await newSet(db, p, era);
      const rows = await db.select().from(randomSet);
      expect(rows).toHaveLength(4);
      expect(rows.every((r) => UUID.test(r.id) && r.createdAt instanceof Date)).toBe(true);
      await refused(db.execute(sql`insert into random_set (player_id, era) values (${p}, 'renaissance')`), CHECK, "random_set_era_check");
      await refused(
        db.insert(randomSet).values({ playerId: "00000000-0000-4000-8000-000000000000", era: "modern" }),
        FOREIGN_KEY,
        "random_set_player_id_player_id_fk",
      );
    });
  });

  test("a set's round is a random puzzle naming its set and its place, 1 to 5, once each", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      const s = await newSet(db, p);
      for (const k of [1, 2, 3, 4, 5]) await newPuzzle(db, setRound(p, s, k));
      await refused(db.insert(puzzle).values(setRound(p, s, 1)), UNIQUE, "puzzle_set_round_unique");
      const other = await newSet(db, p);
      await refused(db.insert(puzzle).values(setRound(p, other, 6)), CHECK, "puzzle_set_shape_check");
      await refused(db.insert(puzzle).values(setRound(p, other, 0)), CHECK, "puzzle_set_shape_check");
      // set_id and round_no come together
      await refused(db.insert(puzzle).values({ ...randomPuzzle(p), setId: other }), CHECK, "puzzle_set_shape_check");
      await refused(db.insert(puzzle).values({ ...randomPuzzle(p), roundNo: 1 }), CHECK, "puzzle_round_no_check");
      // only a random puzzle belongs to a set
      await newDay(db, 1);
      await refused(db.insert(puzzle).values({ ...dailyPuzzle(1), setId: other, roundNo: 1 }), CHECK, "puzzle_round_no_check");
      await refused(db.insert(puzzle).values({ ...dailyPuzzle(1), setId: other }), CHECK, "puzzle_set_shape_check");
      await db.insert(dayRound).values(dayRoundRow(1, 1));
      await refused(db.insert(puzzle).values({ ...roundPuzzle(1, 1), setId: other }), CHECK, "puzzle_set_shape_check");
      await refused(db.insert(puzzle).values(setRound(p, "00000000-0000-4000-8000-000000000000", 1)), FOREIGN_KEY, "puzzle_set_id_random_set_id_fk");
      // single random rounds name no set and repeat freely beside the set's
      await newPuzzle(db, randomPuzzle(p));
      await newPuzzle(db, randomPuzzle(p));
      expect(await db.select().from(puzzle)).toHaveLength(7);
    });
  });

  test("deleting a player deletes their sets with the sets' rounds and results; other puzzles stay as 0003 made them", async () => {
    await withDb(async (db) => {
      const [a, b] = [await newPlayer(db), await newPlayer(db)];
      const s = await newSet(db, a);
      const round = await newPuzzle(db, setRound(a, s, 1));
      const single = await newPuzzle(db, randomPuzzle(a));
      await db.insert(result).values([aResult(a, round), aResult(a, single), aResult(b, single)]);
      await db.delete(player).where(eq(player.id, a));
      expect(await db.select().from(randomSet)).toEqual([]);
      expect((await db.select({ id: puzzle.id, playerId: puzzle.playerId }).from(puzzle))).toEqual([{ id: single, playerId: null }]);
      expect(await db.select({ playerId: result.playerId }).from(result)).toEqual([{ playerId: b }]);
    });
  });

  test("the previous version's rows survive the migration, and its own statements still work after it", async () => {
    const parent = await mkdtemp(join(tmpdir(), "globeyear-migrations-"));
    try {
      // the tables as the previous version had them: every migration before random-sets (0000 to 0005)
      await withDb(async (db) => {
        const [{ id: p }] = await db.execute<{ id: string }>(sql`insert into player default values returning id`);
        const [{ id: mine }] = await db.execute<{ id: string }>(
          sql`insert into puzzle (kind, map_id, year, view_lon, view_lat, player_id) values ('random', ${MAP}, 1950, 1, 2, ${p}) returning id`,
        );
        await db.execute(sql`insert into day_round (era, number, round_no, map_id, year, view_lon, view_lat) values ('modern', 1, 1, ${MAP}, 1950, 1, 2)`);
        await db.execute(
          sql`insert into puzzle (kind, era, map_id, year, view_lon, view_lat, round_day, round_no) values ('day_round', 'modern', ${MAP}, 1950, 1, 2, 1, 1)`,
        );
        await db.insert(result).values(aResult(p, mine));

        await migrate(db, { migrationsFolder: MIGRATIONS });

        const rows = await db.select({ kind: puzzle.kind, setId: puzzle.setId, roundNo: puzzle.roundNo }).from(puzzle).orderBy(puzzle.kind);
        expect(rows).toEqual([
          { kind: "day_round", setId: null, roundNo: 1 },
          { kind: "random", setId: null, roundNo: null },
        ]);

        // the new version's set beside the previous version's single random rounds
        const s = await newSet(db, p);
        for (const k of [1, 2]) await newPuzzle(db, setRound(p, s, k));
        await db.execute(sql`insert into puzzle (kind, map_id, year, view_lon, view_lat, player_id) values ('random', ${MAP}, 1951, 1, 2, ${p})`);
        await db.execute(
          sql`insert into puzzle (kind, era, map_id, year, view_lon, view_lat, round_day, round_no) values ('day_round', 'modern', ${MAP}, 1950, 1, 2, 1, 1) on conflict (era, round_day, round_no) do nothing`,
        );
        // its own reads: a player's random rounds, the day's round by its index
        const [{ count }] = await db.execute<{ count: number }>(sql`select count(*)::int as count from puzzle where kind = 'random' and player_id = ${p}`);
        expect(count).toBe(4);
        expect(await db.execute(sql`select 1 from puzzle where kind = 'day_round' and era = 'modern' and round_day = 1 and round_no = 1`)).toHaveLength(1);
      }, await olderMigrations(parent, await migrationsBefore("random-sets")));
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  });
});

// The All eras daily (migration 0010, docs/all-eras-daily.md, section 3): its days in all_eras_round, each round naming
// its map's era, and a round's puzzle of the new kind all_eras_round naming its day in all_eras_day and its round in
// round_no, its era held to the round's by the foreign key, so the previous version's statements see nothing new.
const allErasRow = (number: number, roundNo: number, era: (typeof CATALOGUE_ERAS)[number] = "modern") =>
  ({ number, roundNo, era, mapId: MAP, year: era === "classical-ancient" ? -200 : 1950, viewLon: 3, viewLat: 4 }) as const;
const allErasPuzzle = (allErasDay: number, roundNo: number, era: (typeof CATALOGUE_ERAS)[number] = "modern") =>
  ({ kind: "all_eras_round", era, mapId: MAP, year: era === "classical-ancient" ? -200 : 1950, viewLon: 3, viewLat: 4, allErasDay, roundNo }) as const;

describe("the All eras daily", () => {
  test("all_eras_round: days from 1, rounds 1 to 5, one row per day and round, any of the four eras, no year 0, a map id of the catalogue's form", async () => {
    await withDb(async (db) => {
      await db.insert(allErasRound).values([allErasRow(1, 1, "classical-ancient"), allErasRow(1, 2, "medieval"), allErasRow(1, 3, "medieval")]);
      await db.insert(allErasRound).values([allErasRow(1, 4, "early-modern"), allErasRow(1, 5)]);
      await refused(db.insert(allErasRound).values(allErasRow(1, 1, "modern")), UNIQUE, "all_eras_round_pkey");
      await refused(db.insert(allErasRound).values({ ...allErasRow(2, 1), era: "renaissance" as "modern" }), CHECK, "all_eras_round_era_check");
      await refused(db.insert(allErasRound).values(allErasRow(0, 1)), CHECK, "all_eras_round_number_check");
      await refused(db.insert(allErasRound).values(allErasRow(2, 0)), CHECK, "all_eras_round_round_no_check");
      await refused(db.insert(allErasRound).values(allErasRow(2, 6)), CHECK, "all_eras_round_round_no_check");
      await refused(db.insert(allErasRound).values({ ...allErasRow(2, 1), year: 0 }), CHECK, "all_eras_round_year_check");
      await refused(db.insert(allErasRound).values({ ...allErasRow(2, 1), mapId: "M0" }), CHECK, "all_eras_round_map_id_check");
      expect(await db.select().from(allErasRound)).toHaveLength(5);
    });
  });

  test("a round's puzzle names its day and round, which all_eras_round must hold in the puzzle's own era, and belongs to no player or schedule", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      await newDay(db, 1);
      await db.insert(allErasRound).values([allErasRow(1, 1), allErasRow(1, 2, "medieval")]);
      await refused(db.insert(puzzle).values(allErasPuzzle(1, 3)), FOREIGN_KEY, "puzzle_all_eras_round_fk");
      await refused(db.insert(puzzle).values(allErasPuzzle(2, 1)), FOREIGN_KEY, "puzzle_all_eras_round_fk");
      // the round is medieval: a puzzle that says modern for it is refused, so a puzzle's era is always its round's
      await refused(db.insert(puzzle).values({ ...allErasPuzzle(1, 2), era: "modern" }), FOREIGN_KEY, "puzzle_all_eras_round_fk");
      // a null in either would let the composite foreign key pass with no all_eras_round row behind it
      await refused(db.insert(puzzle).values({ ...allErasPuzzle(1, 1), allErasDay: null }), CHECK, "puzzle_all_eras_shape_check");
      await refused(db.insert(puzzle).values({ ...allErasPuzzle(1, 1), roundNo: null }), CHECK, "puzzle_all_eras_shape_check");
      await refused(db.insert(puzzle).values({ ...allErasPuzzle(1, 1), roundNo: 6 }), CHECK, "puzzle_all_eras_shape_check");
      await refused(db.insert(puzzle).values({ ...allErasPuzzle(1, 1), playerId: p }), CHECK, "puzzle_all_eras_shape_check");
      await refused(db.insert(puzzle).values({ ...allErasPuzzle(1, 1), dailyNumber: 1 }), CHECK, "puzzle_all_eras_shape_check");
      await db.insert(dayRound).values(dayRoundRow(1, 1));
      await refused(db.insert(puzzle).values({ ...allErasPuzzle(1, 1), roundDay: 1 }), CHECK, "puzzle_all_eras_shape_check");
      const [row] = await db.insert(puzzle).values(allErasPuzzle(1, 2, "medieval")).returning();
      expect([row.kind, row.era, row.allErasDay, row.roundNo, row.roundDay, row.dailyNumber, row.eraDay, row.playerId, row.setId]).toEqual([
        "all_eras_round", "medieval", 1, 2, null, null, null, null, null,
      ]);
      // one puzzle per day and round
      await refused(db.insert(puzzle).values(allErasPuzzle(1, 2, "medieval")), UNIQUE, "puzzle_all_eras_round_unique");
      await newPuzzle(db, allErasPuzzle(1, 1));
    });
  });

  test("every other kind leaves all_eras_day empty, and a five-map round of the same day and number lives beside it", async () => {
    await withDb(async (db) => {
      const p = await newPlayer(db);
      await newDay(db, 1);
      await db.insert(allErasRound).values(allErasRow(1, 1));
      await db.insert(dayRound).values(dayRoundRow(1, 1));
      await refused(db.insert(puzzle).values({ ...dailyPuzzle(1), allErasDay: 1 }), CHECK, "puzzle_all_eras_day_check");
      await refused(db.insert(puzzle).values({ ...randomPuzzle(p), allErasDay: 1 }), CHECK, "puzzle_all_eras_day_check");
      await refused(db.insert(puzzle).values({ ...roundPuzzle(1, 1), allErasDay: 1 }), CHECK, "puzzle_all_eras_day_check");
      // the modern five-map round 1 of day 1 and the All eras round 1 of day 1 are two puzzles
      await newPuzzle(db, roundPuzzle(1, 1));
      await newPuzzle(db, allErasPuzzle(1, 1));
      expect(await db.select().from(puzzle)).toHaveLength(2);
    });
  });

  test("the previous version's rows survive the migration, and its own statements still work after it", async () => {
    const parent = await mkdtemp(join(tmpdir(), "globeyear-migrations-"));
    try {
      // the tables as the previous version has them: every migration before all-eras-daily (0000 to 0009)
      await withDb(async (db) => {
        // written as the previous version writes them, with only the columns it knows
        const [{ id: p }] = await db.execute<{ id: string }>(sql`insert into player default values returning id`);
        await db.execute(sql`insert into daily (number, map_id, year, view_lon, view_lat) values (1, ${MAP}, 1950, 1, 2)`);
        await db.execute(sql`insert into puzzle (kind, map_id, year, view_lon, view_lat, daily_number) values ('daily', ${MAP}, 1950, 1, 2, 1)`);
        await db.execute(sql`insert into day_round (era, number, round_no, map_id, year, view_lon, view_lat) values ('modern', 1, 1, ${MAP}, 1950, 1, 2)`);
        const [{ id: round }] = await db.execute<{ id: string }>(
          sql`insert into puzzle (kind, era, map_id, year, view_lon, view_lat, round_day, round_no) values ('day_round', 'modern', ${MAP}, 1950, 1, 2, 1, 1) returning id`,
        );
        const [{ id: s }] = await db.execute<{ id: string }>(sql`insert into random_set (player_id, era) values (${p}, 'modern') returning id`);
        await db.execute(
          sql`insert into puzzle (kind, map_id, year, view_lon, view_lat, player_id, set_id, round_no) values ('random', ${MAP}, 1950, 1, 2, ${p}, ${s}, 1)`,
        );
        const [{ id: guessed }] = await db.execute<{ id: string }>(
          sql`insert into result (player_id, puzzle_id, guess_year, distance, score, local_date, took_ms) values (${p}, ${round}, 1951, 1, 96, '2027-01-10', 5000) returning id`,
        );

        await migrate(db, { migrationsFolder: MIGRATIONS });

        // the guess written before the migration is there after it, as it was
        expect(await db.select({ id: result.id, playerId: result.playerId, puzzleId: result.puzzleId, guessYear: result.guessYear }).from(result)).toEqual([
          { id: guessed, playerId: p, puzzleId: round, guessYear: 1951 },
        ]);
        const rows = await db.select({ kind: puzzle.kind, allErasDay: puzzle.allErasDay, roundNo: puzzle.roundNo }).from(puzzle).orderBy(puzzle.kind);
        expect(rows).toEqual([
          { kind: "daily", allErasDay: null, roundNo: null },
          { kind: "day_round", allErasDay: null, roundNo: 1 },
          { kind: "random", allErasDay: null, roundNo: 1 },
        ]);

        // the new version's All eras day 1, written beside the previous version's day 1
        await db.insert(allErasRound).values([allErasRow(1, 1), allErasRow(1, 2, "medieval")]);
        await newPuzzle(db, allErasPuzzle(1, 1));
        await newPuzzle(db, allErasPuzzle(1, 2, "medieval"));

        // the previous version's own statements, as it runs them, still taken: replaced checks included
        await db.execute(sql`insert into day_round (era, number, round_no, map_id, year, view_lon, view_lat) values ('modern', 1, 2, ${MAP}, 1951, 1, 2)`);
        for (const k of [1, 2, 2]) {
          await db.execute(
            sql`insert into puzzle (kind, era, map_id, year, view_lon, view_lat, round_day, round_no) values ('day_round', 'modern', ${MAP}, 1950, 1, 2, 1, ${k}) on conflict (era, round_day, round_no) do nothing`,
          );
        }
        await db.execute(
          sql`insert into puzzle (kind, map_id, year, view_lon, view_lat, player_id, set_id, round_no) values ('random', ${MAP}, 1950, 1, 2, ${p}, ${s}, 2)`,
        );
        await db.execute(sql`insert into puzzle (kind, map_id, year, view_lon, view_lat, player_id) values ('random', ${MAP}, 1951, 1, 2, ${p})`);
        await db.execute(
          sql`insert into puzzle (kind, map_id, year, view_lon, view_lat, daily_number) values ('daily', ${MAP}, 1951, 1, 2, 1) on conflict (daily_number) where kind = 'daily' do nothing`,
        );
        // its reads, by kind: they never meet an All eras round
        const fiveMap = await db.execute<{ round_no: number }>(
          sql`select round_no from puzzle where kind = 'day_round' and era = 'modern' and round_day = 1 order by round_no`,
        );
        expect(fiveMap.map((r) => r.round_no)).toEqual([1, 2]);
        const [{ count }] = await db.execute<{ count: number }>(sql`select count(*)::int as count from puzzle where kind in ('daily', 'random', 'day_round')`);
        expect(count).toBe(6);
        const [{ rounds }] = await db.execute<{ rounds: number }>(sql`select count(*)::int as rounds from day_round where era = 'modern' and number = 1`);
        expect(rounds).toBe(2);
        // and deleting a player still takes their sets and results, as 0006 made it
        await db.execute(sql`delete from player where id = ${p}`);
        expect(await db.select().from(result)).toEqual([]);
        expect(await db.execute(sql`select 1 from puzzle where kind = 'all_eras_round'`)).toHaveLength(2);
      }, await olderMigrations(parent, await migrationsBefore("all-eras-daily")));
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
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
