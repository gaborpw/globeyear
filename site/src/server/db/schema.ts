// The site's tables in Postgres, declared for Drizzle. `npm run db:generate` writes each change here as a migration in
// drizzle/, which is committed; `npm run db:migrate` applies the migrations to the database in DATABASE_URL.
// This file holds no data and no secret, so it does not import "server-only": Drizzle Kit loads it under plain Node to
// generate migrations, where that package throws on import. The connection lives in client.ts, which is server only.
//
// Every column is required unless it says otherwise; only a puzzle's daily_number, era_day, round_day, round_no, set_id,
// all_eras_day and player_id, and a result's spread_key, may be empty.
// `year` on daily, era_daily, day_round, all_eras_round and puzzle is the hidden answer year: it never leaves the server
// before the guess is stored.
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
// The five-map daily (migration 0004, docs/five-map-daily.md, section 3) is added the same way: each era's five-map
// days are a table of their own (day_round), and a round's puzzle is a new kind, day_round, that names its day and round
// in round_day and round_no, never in daily_number or era_day, so the one-a-day indexes and the previous version's
// statements see only the one-map dailies. The one change to an existing rule: puzzle_kind_check also takes day_round.
//
// Sign-in (docs/sign-in-design.md) adds an account, which owns exactly one player, and its sessions. A player that has an
// account is deleted only after the account; deleting an account deletes its sessions.
//
// Random sets (migration 0006, docs/five-map-daily.md, section 5, "Random sets") are added the same way: a set is a row
// of random_set, and its five rounds are random puzzles that name it in set_id and their place in it in round_no. A
// single random round names neither, so every statement of the previous version runs as before. The one change to an
// existing rule: puzzle_round_no_check also takes a round of a set. A set belongs to its player alone (only they may
// guess on its rounds, src/server/rounds.ts), so deleting the player deletes their sets, and with them the sets' rounds
// and results, which are only ever theirs.
//
// Migration 0008 changes no table: it deletes, once, the modern days of day_round and daily that nobody had opened, so
// they are drawn again with the maps data release v0.4.0 added (src/server/schedule.ts, the header).
//
// Migration 0009 changes no table either: it deletes, once, the modern days of day_round from day 8 (10 December 2026)
// on, played or not, with their rounds' puzzles and those puzzles' results, and the modern days of daily from day 8 on
// that nobody played, so they are drawn again at the modern gap of 8 places (src/server/five-map-schedule.ts, the
// header). Run from 12:00 UTC on 11 December 2026, it deletes no played day.
//
// The All eras daily (migration 0010, docs/all-eras-daily.md, section 3) is added the same way: its days are a table of
// their own (all_eras_round), each round naming the era of its map, and a round's puzzle is a new kind, all_eras_round,
// that names its day in all_eras_day and its round in round_no, never in daily_number, era_day or round_day. Its `era`
// is its map's own era, held to its round's by the foreign key on day, round and era, so scoring, the map files and the
// reveal work as for any puzzle of that era. Not a mode key in day_round: the previous version reads day_round by era
// alone, and would take a mixed day's rows for that era's. The changes to existing rules: puzzle_kind_check and
// puzzle_round_no_check also take all_eras_round. The server serves the new kind (SERVED_KINDS in src/server/rounds.ts)
// by the five-map day's rule: a round's map and names only for its player's next or played round. The builds between
// this migration and that server change answered not_found for it, as for any kind they did not know.
//
// Migration 0011 adds one table that nothing else reads or points at: referral_count, the daily visit totals per source
// tag (src/server/referral.ts, and the README's "Referral counts"). The previous version never touches it.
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
 * The five-map daily's schedule: round `round_no` (1 to 5) of day `number` of `era` shows this map, at this year and
 * view, to everyone. Every era's, the modern one's too; numbered as the one-map days (the epoch day is 1), and started
 * no earlier than FIVE_MAP_FROM's day (ensureDaySchedule, src/server/five-map-schedule.ts). The last day stored may hold
 * fewer than five rounds: the next cycle finishes it.
 */
export const dayRound = pgTable(
  "day_round",
  {
    era: text("era", { enum: ["modern", "classical-ancient", "medieval", "early-modern"] }).notNull(),
    number: integer("number").notNull(),
    roundNo: integer("round_no").notNull(),
    mapId: text("map_id").notNull(),
    year: integer("year").notNull(),
    viewLon: real("view_lon").notNull(),
    viewLat: real("view_lat").notNull(),
  },
  (t) => [
    primaryKey({ name: "day_round_pkey", columns: [t.era, t.number, t.roundNo] }),
    // every era, written out as CATALOGUE_ERAS in src/server/catalogue-schema.ts names them
    check("day_round_era_check", sql`${t.era} in ('modern', 'classical-ancient', 'medieval', 'early-modern')`),
    check("day_round_number_check", sql`${t.number} >= 1`),
    check("day_round_round_no_check", sql`${t.roundNo} between 1 and 5`),
    // there is no year 0 (src/game/years.ts)
    check("day_round_year_check", sql`${t.year} <> 0`),
    mapIdCheck("day_round_map_id_check", t.mapId),
  ],
);

/**
 * The All eras daily's schedule (docs/all-eras-daily.md): round `round_no` (1 to 5) of day `number` shows this map of
 * `era`, at this year and view, to everyone. Numbered as every daily (the epoch day is 1); each day written whole, its
 * five rounds in one insert, on its first request (ensureAllErasDay, src/server/all-eras-schedule.ts). At most two maps
 * of one era a day is the draw's rule (src/server/all-eras-day.ts), not the table's, so it can change with no migration.
 */
export const allErasRound = pgTable(
  "all_eras_round",
  {
    number: integer("number").notNull(),
    roundNo: integer("round_no").notNull(),
    era: text("era", { enum: ["modern", "classical-ancient", "medieval", "early-modern"] }).notNull(),
    mapId: text("map_id").notNull(),
    year: integer("year").notNull(),
    viewLon: real("view_lon").notNull(),
    viewLat: real("view_lat").notNull(),
  },
  (t) => [
    primaryKey({ name: "all_eras_round_pkey", columns: [t.number, t.roundNo] }),
    // what a round's puzzle refers to, so its era is always the round's (puzzle_all_eras_round_fk)
    unique("all_eras_round_era_unique").on(t.number, t.roundNo, t.era),
    // every era, written out as CATALOGUE_ERAS in src/server/catalogue-schema.ts names them
    check("all_eras_round_era_check", sql`${t.era} in ('modern', 'classical-ancient', 'medieval', 'early-modern')`),
    check("all_eras_round_number_check", sql`${t.number} >= 1`),
    check("all_eras_round_round_no_check", sql`${t.roundNo} between 1 and 5`),
    // there is no year 0 (src/game/years.ts)
    check("all_eras_round_year_check", sql`${t.year} <> 0`),
    mapIdCheck("all_eras_round_map_id_check", t.mapId),
  ],
);

/**
 * A random set (docs/five-map-daily.md, section 5): five random rounds of one era, played in order by the player it was
 * made for. Its rounds are the puzzles that name it (puzzle.set_id), all five written with it. Deleting the player
 * deletes their sets, and their sets' rounds with them (puzzle.set_id).
 */
export const randomSet = pgTable(
  "random_set",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => player.id, { onDelete: "cascade" }),
    // an era, or "all" for an All eras set, whose rounds each name their own era (docs/all-eras-daily.md, section 7)
    era: text("era", { enum: ["modern", "classical-ancient", "medieval", "early-modern", "all"] }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // every era, written out as CATALOGUE_ERAS in src/server/catalogue-schema.ts names them, and "all"
    check("random_set_era_check", sql`${t.era} in ('modern', 'classical-ancient', 'medieval', 'early-modern', 'all')`),
    // Finds a player's latest set of an era (GET /api/random/set), and their sets when the player is deleted.
    index("random_set_player_era_idx").on(t.playerId, t.era, t.createdAt),
  ],
);

/**
 * A round, under the random id the browser asks for. A daily puzzle is shared by everyone: it names its day in the
 * schedule and belongs to no player, so deleting a player never takes it, or anyone else's result, with them. A random
 * puzzle belongs to the player it was made for and names no day; once that player is deleted it has no owner and stays,
 * with anyone else's result on it. `era` is the era it is from: a modern daily names its
 * day in daily_number (the daily table), an older era's in era_day (that era's rows of era_daily). A round of a five-map
 * day (kind day_round) is shared as a daily is, and names its day and round in round_day and round_no (day_round). A
 * round of a random set is a random puzzle that names its set in set_id and its place in the set in round_no. A round of
 * an All eras day (kind all_eras_round) is shared as a daily is, and names its day in all_eras_day and its round in
 * round_no (all_eras_round); its era is its map's.
 */
export const puzzle = pgTable(
  "puzzle",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind", { enum: ["daily", "random", "day_round", "all_eras_round"] }).notNull(),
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
    roundDay: integer("round_day"),
    roundNo: integer("round_no"),
    // cascade: a set's rounds go with it, and only its own player ever has results on them
    setId: uuid("set_id").references(() => randomSet.id, { onDelete: "cascade" }),
    allErasDay: integer("all_eras_day"),
  },
  (t) => [
    check("puzzle_kind_check", sql`${t.kind} in ('daily', 'random', 'day_round', 'all_eras_round')`),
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
    // A round of a five-map day names both its day and its round (a null in either would let the foreign key below pass
    // with no day_round row behind it), and belongs to no player and to neither one-map schedule.
    check(
      "puzzle_day_round_shape_check",
      sql`${t.kind} <> 'day_round' or (${t.roundDay} is not null and ${t.roundNo} is not null and ${t.roundNo} between 1 and 5 and ${t.playerId} is null and ${t.dailyNumber} is null and ${t.eraDay} is null)`,
    ),
    // Every other kind leaves both empty, except that a round of a random set names its place in round_no, and so does a
    // round of an All eras day (with its day in all_eras_day).
    check("puzzle_round_day_check", sql`${t.roundDay} is null or ${t.kind} = 'day_round'`),
    check(
      "puzzle_round_no_check",
      sql`${t.roundNo} is null or ${t.kind} = 'day_round' or ${t.kind} = 'all_eras_round' or (${t.kind} = 'random' and ${t.setId} is not null)`,
    ),
    // A round of a random set is a random puzzle with its place in the set, 1 to 5; set_id and round_no come together on
    // a random puzzle (with puzzle_round_no_check above).
    check(
      "puzzle_set_shape_check",
      sql`${t.setId} is null or (${t.kind} = 'random' and ${t.roundNo} is not null and ${t.roundNo} between 1 and 5)`,
    ),
    // One puzzle per set and place; this index also finds a set's rounds. A row with no set is never a duplicate.
    uniqueIndex("puzzle_set_round_unique").on(t.setId, t.roundNo),
    foreignKey({
      name: "puzzle_day_round_fk",
      columns: [t.era, t.roundDay, t.roundNo],
      foreignColumns: [dayRound.era, dayRound.number, dayRound.roundNo],
    }),
    // One puzzle per era, day and round; this index also finds it by its round. A row with no round is never a duplicate.
    uniqueIndex("puzzle_day_round_unique").on(t.era, t.roundDay, t.roundNo),
    // A round of an All eras day names its day and its round (a null in either would let the foreign key below pass with
    // no all_eras_round row behind it), and belongs to no player, to no other schedule and to no set.
    check(
      "puzzle_all_eras_shape_check",
      sql`${t.kind} <> 'all_eras_round' or (${t.allErasDay} is not null and ${t.roundNo} is not null and ${t.roundNo} between 1 and 5 and ${t.playerId} is null and ${t.dailyNumber} is null and ${t.eraDay} is null and ${t.roundDay} is null and ${t.setId} is null)`,
    ),
    // Every other kind leaves all_eras_day empty.
    check("puzzle_all_eras_day_check", sql`${t.allErasDay} is null or ${t.kind} = 'all_eras_round'`),
    // The round's era is the puzzle's: the key takes the era too (all_eras_round_era_unique).
    foreignKey({
      name: "puzzle_all_eras_round_fk",
      columns: [t.allErasDay, t.roundNo, t.era],
      foreignColumns: [allErasRound.number, allErasRound.roundNo, allErasRound.era],
    }),
    // One puzzle per All eras day and round; this index also finds it by its round. A row with no day is never a duplicate.
    uniqueIndex("puzzle_all_eras_round_unique").on(t.allErasDay, t.roundNo),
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
    // 400 days as 9,600 hours: a day interval follows the connection's time zone across a clock change, hours do not
    check("session_expires_check", sql`${t.expiresAt} > ${t.createdAt} and ${t.expiresAt} <= ${t.createdAt} + interval '9600 hours'`),
    // Finds an account's sessions, to sign out everywhere, instead of reading the whole table.
    index("session_account_id_idx").on(t.accountId),
    // Finds the sessions that have ended, for the daily clean-up.
    index("session_expires_at_idx").on(t.expiresAt),
  ],
);

/**
 * An emailed sign-in code (docs/sign-in-design.md, section 3.1): at most one per address, the newest, so a new code
 * ends the old one. `code_hash` is an HMAC of the address and the code under the server's secret, never the code, and
 * binds the code to the address it was sent to. It is good for 10 minutes and 5 tries, both counted and spent in the
 * one UPDATE that checks it (src/server/login-code.ts). Removed 24 hours after it was made.
 */
export const loginCode = pgTable(
  "login_code",
  {
    email: text("email").notNull(),
    // what the code is for (CodePurpose in src/server/login-code.ts): one code per address and purpose, so asking for
    // a sign-in code never ends a deletion code on its way, or the other way round
    purpose: text("purpose", { enum: ["sign-in", "delete"] }).notNull(),
    codeHash: text("code_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ name: "login_code_pkey", columns: [t.email, t.purpose] }),
    check("login_code_purpose_check", sql`${t.purpose} in ('sign-in', 'delete')`),
    // as the account's email: lower-cased, one @, no white space, 254 at most
    check(
      "login_code_email_check",
      sql`${t.email} = lower(${t.email}) and length(${t.email}) <= 254 and ${t.email} ~ '^[^@[:space:]]+@[^@[:space:]]+$'`,
    ),
    // an HMAC-SHA256 in base64url, so a code can never be stored in its place
    check("login_code_hash_check", sql`${t.codeHash} ~ '^[A-Za-z0-9_-]{43}$'`),
    check("login_code_attempts_check", sql`${t.attempts} between 0 and 5`),
    check("login_code_expires_check", sql`${t.expiresAt} > ${t.createdAt} and ${t.expiresAt} <= ${t.createdAt} + interval '10 minutes'`),
    // Finds the codes to remove, for the clean-up.
    index("login_code_created_at_idx").on(t.createdAt),
  ],
);

/**
 * The sign-in rate limits' counters (docs/sign-in-design.md, section 5), kept in Postgres so a restart or two requests
 * at once cannot get past them: one row per limit and window. `key` is an HMAC of the limit and what it counts (an
 * address, a client's network, the whole site) under the server's secret, never the address itself. Removed once its
 * window has ended.
 */
export const authLimit = pgTable(
  "auth_limit",
  {
    key: text("key").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    count: integer("count").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.key, t.windowStart] }),
    check("auth_limit_key_check", sql`${t.key} ~ '^[A-Za-z0-9_-]{43}$'`),
    check("auth_limit_count_check", sql`${t.count} >= 1`),
    check("auth_limit_window_check", sql`${t.expiresAt} > ${t.windowStart}`),
    // Finds the counters whose window has ended, for the clean-up.
    index("auth_limit_expires_at_idx").on(t.expiresAt),
  ],
);

/**
 * How many visits came from links carrying each source tag, per day (src/server/referral.ts): one row per UTC day and
 * tag, and nothing else. No cookie, address, player or time of day is kept with it, so a row cannot be linked to
 * anyone. A tag is what REF_TAG in src/lib/referral.ts takes, checked by the database too.
 */
export const referralCount = pgTable(
  "referral_count",
  {
    day: date("day").notNull(),
    tag: text("tag").notNull(),
    visits: integer("visits").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.tag] }),
    check("referral_count_tag_check", sql`${t.tag} ~ '^[a-z0-9-]{1,24}$'`),
    check("referral_count_visits_check", sql`${t.visits} >= 1`),
  ],
);
