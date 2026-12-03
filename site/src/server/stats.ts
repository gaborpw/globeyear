// A player's personal stats (design section 10, personal stats only; Task 10 of the site plan): for the daily, games
// played, the current and best streak, the average and best score, the spread of scores and the days played (for the
// Stats sheet's calendar, Task 10b); for random rounds, games played and the average, counted on their own. Server
// only: it reads the results table.
//
// Where the numbers come from. A player's results are the rows of `result` whose player_id is theirs: the player who
// guessed, which for a random puzzle may not be the player it was made for (puzzle.player_id is never read here).
// Each result is joined to its puzzle (result.puzzle_id = puzzle.id, an inner join: every result has its puzzle, by
// the foreign key) for the puzzle's kind, and for a daily its day number (puzzle.daily_number), from which the
// streaks are counted. Only the day number, the kind, the score, the distance, the result's local date and counts are
// read: never a puzzle's year, map id or view, so nothing here can carry an answer, and nothing from another player's
// rows. A day of the calendar is the result's stored local_date (the player's own date when they guessed), its score
// and how far off it was: a distance is not an answer.
//
// Each era has stats of its own: a request names its era (the modern one unless it does), and only the results of that
// era's puzzles are counted. An older era's daily names its day in puzzle.era_day (src/server/db/schema.ts); its days
// are numbered as the modern ones, so its streaks are counted the same way.
//
// The day that counts as today is the player's own date, checked as the daily's is (dayNumber in rounds.ts), so the
// streak follows the player's midnight, not the server's.
import "server-only";
import { and, asc, count, eq, sql } from "drizzle-orm";
import type { Era } from "../game/eras";
import { squares } from "../game/score";
import { streaks } from "../game/streak";
import { db as defaultDb } from "./db/client";
import { puzzle, result } from "./db/schema";
import { dayNumber } from "./rounds";
import type { RoundDeps } from "./rounds";

/** What GET /api/stats answers. An average is a whole number, or null when nothing is played. */
export type Stats = {
  daily: {
    played: number;
    current: number;
    best: number;
    average: number | null;
    /** The best daily score, or null when nothing is played. (`best` is the best streak, from Task 10.) */
    bestScore: number | null;
    /** buckets[i] counts the daily scores that fill i of the share text's ten squares (squares in score.ts). */
    buckets: number[];
    /** Each daily played, by the result's local date (YYYY-MM-DD), oldest first. */
    days: Array<{ date: string; score: number; distance: number }>;
  };
  random: { played: number; average: number | null };
};

/** What the stats work with; each defaults to the real one: the database, the clock and DAILY_EPOCH. */
export type StatsDeps = Pick<RoundDeps, "db" | "now" | "epoch">;

/** One bucket for each number of squares, 0 to 10. */
const BUCKETS = 11;

/** The mean of `played` scores adding up to `total`, rounded to a whole number; null when there are none. */
const averageOf = (total: number, played: number): number | null => (played === 0 ? null : Math.round(total / played));

/**
 * The stats of one player in `era` (the modern one unless named), with today taken from their local date
 * (YYYY-MM-DD). A player with no results gets zeros and null averages. bad_date when the date is not one the daily
 * would take (dayNumber in rounds.ts).
 */
export async function getStats(playerId: string, localDate: string, deps: StatsDeps = {}, era: Era = "modern"): Promise<Stats> {
  const today = dayNumber(localDate, deps);
  const database = deps.db ?? defaultDb();
  const theirs = (kind: "daily" | "random") => and(eq(result.playerId, playerId), eq(puzzle.kind, kind), eq(puzzle.era, era));
  // a daily's day, from either schedule: only one of the two is set (puzzle_daily_shape_check)
  const day = sql<number | null>`coalesce(${puzzle.dailyNumber}, ${puzzle.eraDay})`;

  const [dailies, [random]] = await Promise.all([
    // At most one result per player per puzzle, and one daily puzzle per era a day: one row per day played.
    database
      .select({ number: day, score: result.score, distance: result.distance, date: result.localDate })
      .from(result)
      .innerJoin(puzzle, eq(result.puzzleId, puzzle.id))
      .where(theirs("daily"))
      .orderBy(asc(result.localDate), asc(day)),
    // Random rounds have no limit, so they are counted in the database rather than read one by one.
    database
      .select({ played: count(), total: sql<number>`coalesce(sum(${result.score}), 0)`.mapWith(Number) })
      .from(result)
      .innerJoin(puzzle, eq(result.puzzleId, puzzle.id))
      .where(theirs("random")),
  ]);

  const buckets = Array<number>(BUCKETS).fill(0);
  let total = 0;
  let bestScore: number | null = null;
  for (const { score } of dailies) {
    buckets[squares(score)] += 1;
    total += score;
    bestScore = Math.max(bestScore ?? 0, score);
  }
  // A daily puzzle always has its day number (puzzle_daily_shape_check); the filter is for the type only.
  const days = dailies.flatMap(({ number }) => (number === null ? [] : [number]));

  return {
    daily: {
      played: dailies.length,
      ...streaks(days, today),
      average: averageOf(total, dailies.length),
      bestScore,
      buckets,
      // field by field, so nothing else a row may hold one day is passed on
      days: dailies.map(({ date, score, distance }) => ({ date, score, distance })),
    },
    random: { played: random.played, average: averageOf(random.total, random.played) },
  };
}
