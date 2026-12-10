// The puzzle table as migrations 0000 to 0009 left it, before 0010 (the All eras daily) added all_eras_day, for the
// tests of migrations 0008 and 0009. They write and read puzzles on a database that stops before 0010, and Drizzle names
// every column of the table it is given in an insert, and in a select with no fields, so src/server/db/schema.ts's
// puzzle, with all_eras_day, would ask that database for a column it does not have. Columns only: the database holds
// the table's keys, indexes and checks, made by the migrations themselves.
import { integer, pgTable, real, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const puzzleBefore0010 = pgTable("puzzle", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: text("kind", { enum: ["daily", "random", "day_round"] }).notNull(),
  mapId: text("map_id").notNull(),
  year: integer("year").notNull(),
  viewLon: real("view_lon").notNull(),
  viewLat: real("view_lat").notNull(),
  dailyNumber: integer("daily_number"),
  playerId: uuid("player_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  era: text("era", { enum: ["modern", "classical-ancient", "medieval", "early-modern"] }).notNull().default("modern"),
  eraDay: integer("era_day"),
  roundDay: integer("round_day"),
  roundNo: integer("round_no"),
  setId: uuid("set_id"),
});
