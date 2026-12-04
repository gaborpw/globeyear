// The site's tables in Postgres, declared for Drizzle. `npm run db:generate` writes each change here as a migration in
// drizzle/, which is committed; `npm run db:migrate` applies the migrations to the database in DATABASE_URL.
// This file holds no data and no secret, so it does not import "server-only": Drizzle Kit loads it under plain Node to
// generate migrations, where that package throws on import. The connection lives in client.ts, which is server only.
//
// Every column is required unless it says otherwise; only a puzzle's daily_number, era_day and player_id, and a
// result's spread_key, may be empty.
// `year` on daily, era_daily and puzzle is the hidden answer year: it never leaves the server before the guess is stored.
//
// The older eras (migration 0002) were added without changing what the previous version reads or writes: a puzzle's
// `era` defaults to modern, an older era's schedule is a table of its own (era_daily), and its daily puzzle names its
// day in `era_day`, never in daily_number, so the modern daily's index and the previous version's queries see only
// modern dailies. The one change to an existing rule: puzzle_daily_shape_check now also takes an older era's daily.
//
// Deleting a player (migration 0003) deletes their results and leaves their random puzzles in place with no owner
// (player_id set to null), so another player's result on one of them is never deleted with it.
// An owner-less random puzzle that nobody's result points at is left in place too: it is a map, a year and a view,
// with nothing of the deleted player in it, and deleting it would need a sweep that buys nothing.
//
// Sign-in (docs/sign-in-design.md) adds an account, which owns exactly one player, and its sessions. A player that has an
// account is deleted only after the account; deleting an account deletes its sessions.
import { sql } from "drizzle-orm";
import { check, date, foreignKey, index, integer, pgTable, primaryKey, real, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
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
 * An older era's daily schedule: day `number` of `era` shows this map, at this year and view, to everyone. Numbered as
 * the modern days (the epoch day is 1), and started at the first day anyone played the era (src/server/schedule.ts).
 */
export const eraDaily = pgTable(
  "era_daily",
  {
    era: text("era", { enum: ["classical-ancient", "medieval", "early-modern"] }).notNull(),
    number: integer("number").notNull(),
    mapId: text("map_id").notNull(),
    year: integer("year").notNull(),
    viewLon: real("view_lon").notNull(),
    viewLat: real("view_lat").notNull(),
  },
  (t) => [
    primaryKey({ name: "era_daily_pkey", columns: [t.era, t.number] }),
    // the older eras, written out as CATALOGUE_ERAS in src/server/catalogue-schema.ts names them
    check("era_daily_era_check", sql`${t.era} in ('classical-ancient', 'medieval', 'early-modern')`),
    check("era_daily_number_check", sql`${t.number} >= 1`),
    // there is no year 0 (src/game/years.ts)
    check("era_daily_year_check", sql`${t.year} <> 0`),
    mapIdCheck("era_daily_map_id_check", t.mapId),
  ],
);

/**
 * A round, under the random id the browser asks for. A daily puzzle is shared by everyone: it names its day in the
 * schedule and belongs to no player, so deleting a player never takes it, or anyone else's result, with them. A random
 * puzzle belongs to the player it was made for and names no day; once that player is deleted it has no owner and stays,
 * with anyone else's result on it. `era` is the era it is from: a modern daily names its
 * day in daily_number (the daily table), an older era's in era_day (that era's rows of era_daily).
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
    // set null, not cascade: deleting a player must never take another player's result on their random puzzle
    playerId: uuid("player_id").references(() => player.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    era: text("era", { enum: ["modern", "classical-ancient", "medieval", "early-modern"] }).notNull().default("modern"),
    eraDay: integer("era_day"),
  },
  (t) => [
    check("puzzle_kind_check", sql`${t.kind} in ('daily', 'random')`),
    // every era, written out as CATALOGUE_ERAS in src/server/catalogue-schema.ts names them
    check("puzzle_era_check", sql`${t.era} in ('modern', 'classical-ancient', 'medieval', 'early-modern')`),
    // Written as "if this kind, then", so a row of any other kind fails only puzzle_kind_check above. A modern daily
    // names its day in daily_number, an older era's in era_day.
    check(
      "puzzle_daily_shape_check",
      sql`${t.kind} <> 'daily' or (${t.playerId} is null and ((${t.era} = 'modern' and ${t.dailyNumber} is not null and ${t.eraDay} is null) or (${t.era} <> 'modern' and ${t.dailyNumber} is null and ${t.eraDay} is not null)))`,
    ),
    // A random puzzle's owner is empty only once its player is deleted (player_id above); the site always gives one.
    check("puzzle_random_shape_check", sql`${t.kind} <> 'random' or ${t.dailyNumber} is null`),
    check("puzzle_era_day_check", sql`${t.eraDay} is null or ${t.kind} = 'daily'`),
    foreignKey({ name: "puzzle_era_day_fk", columns: [t.era, t.eraDay], foreignColumns: [eraDaily.era, eraDaily.number] }),
    // One daily puzzle per era and day; this index also finds it by its day. A row with no era_day is never a duplicate.
    uniqueIndex("puzzle_era_day_unique").on(t.era, t.eraDay),
    mapIdCheck("puzzle_map_id_check", t.mapId),
    // One modern daily puzzle per day (an older era's daily has no daily_number); this index also finds it by its day.
    uniqueIndex("puzzle_daily_number_unique").on(t.dailyNumber).where(sql`${t.kind} = 'daily'`),
    // Finds a player's random puzzles when the player is deleted (to empty their owner), instead of reading the whole table.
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
    // Finds a puzzle's results, and those to delete with it if a puzzle is ever deleted, instead of reading the whole table.
    index("result_puzzle_id_idx").on(t.puzzleId),
    check("result_distance_check", sql`${t.distance} >= 0`),
    check("result_score_check", sql`${t.score} between 0 and 100`),
    check("result_took_ms_check", sql`${t.tookMs} between 0 and ${sql.raw(String(MAX_TOOK_MS))}`),
    // A spread key is an HMAC-SHA256 in base64url, 43 characters, so an address can never be stored in its place.
    check("result_spread_key_check", sql`${t.spreadKey} is null or ${t.spreadKey} ~ '^[A-Za-z0-9_-]{43}$'`),
  ],
);

/**
 * A signed-in player's account (docs/sign-in-design.md, section 4): it owns exactly one player, whose results are its
 * stats, and is known by the email address it proved, lower-cased. Kept until the player deletes it (section 9).
 */
export const account = pgTable(
  "account",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // restrict: a player that has an account is deleted only after the account, never from under it
    playerId: uuid("player_id")
      .notNull()
      .references(() => player.id, { onDelete: "restrict" }),
    email: text("email").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("account_player_id_unique").on(t.playerId),
    unique("account_email_unique").on(t.email),
    // Lower-cased as proven, one @ with something on each side and no white space, and at most 254 characters, the
    // longest address SMTP carries (RFC 5321 and its errata). The sign-in code checks more; this keeps out the worst.
    check(
      "account_email_check",
      sql`${t.email} = lower(${t.email}) and length(${t.email}) <= 254 and ${t.email} ~ '^[^@[:space:]]+@[^@[:space:]]+$'`,
    ),
  ],
);

/**
 * A signed-in browser's session (src/server/session.ts): `id` is the SHA-256 of the token in its cookie, in hex, and
 * never the token. It ends at `expires_at`: 90 days after it was last used, and at most 400 days after sign-in.
 */
export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => account.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    // a SHA-256 in hex, so a token can never be stored in its place
    check("session_id_check", sql`${t.id} ~ '^[0-9a-f]{64}$'`),
    check("session_expires_check", sql`${t.expiresAt} > ${t.createdAt} and ${t.expiresAt} <= ${t.createdAt} + interval '400 days'`),
    // Finds an account's sessions, to sign out everywhere, instead of reading the whole table.
    index("session_account_id_idx").on(t.accountId),
    // Finds the sessions that have ended, for the daily clean-up.
    index("session_expires_at_idx").on(t.expiresAt),
  ],
);
