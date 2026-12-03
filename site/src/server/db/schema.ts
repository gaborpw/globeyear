// The site's tables in Postgres, declared for Drizzle. `npm run db:generate` writes each change here as a migration in
// drizzle/, which is committed; `npm run db:migrate` applies the migrations to the database in DATABASE_URL.
// This file holds no data and no secret, so it does not import "server-only": Drizzle Kit loads it under plain Node to
// generate migrations, where that package throws on import. The connection lives in client.ts, which is server only.
//
// Every column is required unless it says otherwise; only a puzzle's daily_number and player_id, and a result's
// spread_key, may be empty.
// `year` on daily and puzzle is the hidden answer year: it never leaves the server before the guess is stored.
import { sql } from "drizzle-orm";
import { check, date, index, integer, pgTable, real, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { MAP_ID } from "../catalogue-schema";

/** A map id has the catalogue's form (MAP_ID, "m" and twelve lower-case hex digits), checked by the database too. */
const mapIdCheck = (name: string, column: AnyPgColumn) =>
  check(name, sql`${column} ~ ${sql.raw(`'${MAP_ID.source}'`)}`);

/** The longest a round may take, in milliseconds: one day, as the guess API allows. */
const MAX_TOOK_MS = 86_400_000;

/** An anonymous player, known by the id in their signed cookie. */
export const player = pgTable("player", {
  id: uuid("id").primaryKey().defaultRandom(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** The daily schedule: day `number` (the epoch day is 1) shows this map, at this year and view, to everyone. */
export const daily = pgTable(
  "daily",
  {
    number: integer("number").primaryKey(),
    mapId: text("map_id").notNull(),
    year: integer("year").notNull(),
    viewLon: real("view_lon").notNull(),
    viewLat: real("view_lat").notNull(),
  },
  (t) => [check("daily_number_check", sql`${t.number} >= 1`), mapIdCheck("daily_map_id_check", t.mapId)],
);

/**
 * A round, under the random id the browser asks for. A daily puzzle is shared by everyone: it names its day in the
 * schedule and belongs to no player, so deleting a player never takes it, or anyone else's result, with them. A random
 * puzzle belongs to the player it was made for and names no day.
 */
export const puzzle = pgTable(
  "puzzle",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind", { enum: ["daily", "random"] }).notNull(),
    mapId: text("map_id").notNull(),
    year: integer("year").notNull(),
    viewLon: real("view_lon").notNull(),
    viewLat: real("view_lat").notNull(),
    dailyNumber: integer("daily_number").references(() => daily.number),
    playerId: uuid("player_id").references(() => player.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("puzzle_kind_check", sql`${t.kind} in ('daily', 'random')`),
    // Written as "if this kind, then", so a row of any other kind fails only puzzle_kind_check above.
    check("puzzle_daily_shape_check", sql`${t.kind} <> 'daily' or (${t.dailyNumber} is not null and ${t.playerId} is null)`),
    check("puzzle_random_shape_check", sql`${t.kind} <> 'random' or (${t.dailyNumber} is null and ${t.playerId} is not null)`),
    mapIdCheck("puzzle_map_id_check", t.mapId),
    // One daily puzzle per day; this index also finds it by its day.
    uniqueIndex("puzzle_daily_number_unique").on(t.dailyNumber).where(sql`${t.kind} = 'daily'`),
    // Finds a player's random puzzles when the player is deleted, instead of reading the whole table.
    index("puzzle_player_id_idx").on(t.playerId),
  ],
);

/** A player's one guess at a puzzle, scored. `local_date` is the player's own date when they guessed, for every kind. */
export const result = pgTable(
  "result",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => player.id, { onDelete: "cascade" }),
    puzzleId: uuid("puzzle_id")
      .notNull()
      .references(() => puzzle.id, { onDelete: "cascade" }),
    guessYear: integer("guess_year").notNull(),
    distance: integer("distance").notNull(),
    score: integer("score").notNull(),
    localDate: date("local_date", { mode: "string" }).notNull(),
    tookMs: integer("took_ms").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Set only on a daily result that today's spread counts (src/server/spread.ts): a guess whose browser sent its
    // player cookie back, and one of the first SPREAD_PER_ADDRESS from its address on that daily. It is a keyed hash of
    // the puzzle and the address (spreadKey), never the address itself; null for every other result.
    spreadKey: text("spread_key"),
  },
  (t) => [
    // One result per player per puzzle; this index also finds a player's results.
    unique("result_player_puzzle_unique").on(t.playerId, t.puzzleId),
    // Finds the counted results of a daily: the spread's own count, and the cap per address.
    index("result_puzzle_spread_key_idx").on(t.puzzleId, t.spreadKey).where(sql`${t.spreadKey} is not null`),
    // Finds a puzzle's results when the puzzle is deleted (with its player), instead of reading the whole table.
    index("result_puzzle_id_idx").on(t.puzzleId),
    check("result_distance_check", sql`${t.distance} >= 0`),
    check("result_score_check", sql`${t.score} between 0 and 100`),
    check("result_took_ms_check", sql`${t.tookMs} between 0 and ${sql.raw(String(MAX_TOOK_MS))}`),
    // A spread key is an HMAC-SHA256 in base64url, 43 characters, so an address can never be stored in its place.
    check("result_spread_key_check", sql`${t.spreadKey} is null or ${t.spreadKey} ~ '^[A-Za-z0-9_-]{43}$'`),
  ],
);
