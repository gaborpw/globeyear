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
//
// The five-map daily (docs/five-map-daily.md, section 4; Peter's answers A1 and B1). A five-map day counts as played
// once all five of its rounds (puzzle kind day_round, its day in puzzle.round_day) have this player's results; an
// unfinished day is not played, so it neither counts nor keeps the streak. Its score is the mean of the five, rounded
// (dayScore), its distance the mean of the five distances, rounded, and its date the results' local date, the date it
// was started (guess in rounds.ts binds every round to its day's date, so one finished after midnight counts for the
// day it was started). A one-map day from before the switch is a played day whose score is its one score. The played
// count, the average, the best score, the buckets, the streaks and the calendar are all over days, both kinds
// together, so a streak runs across the switch. Should both exist for one day (a rollback past the switch date), the
// finished five-map day counts and the one-map result is left out.
//
// The All eras daily (docs/all-eras-daily.md, section 6) has stats of its own, asked for as the era "all": its days are
// counted as five-map days are (a day once all five of its rounds, puzzle kind all_eras_round with its day in
// puzzle.all_eras_day, have this player's results), whatever eras its maps are of, and no era's own stats count them.
// Its random line counts its own random sets (era "all" in random_set), as an era's counts the era's; each set counts
// under its own era only, so an All eras set's rounds are in no era's random line.
//
// Random play is counted in finished sets (docs/five-map-daily.md, section 5, "Random sets"): a set counts once all
// five of its rounds have this player's results, with the mean of its five scores, rounded (dayScore), and an
// unfinished set never counts. A single random round (POST /api/random, before the switch or from an old tab) is a
// one-map set with its one score, as a one-map day is for the daily.
import "server-only";
import { and, count, eq, isNull, min, sql } from "drizzle-orm";
import type { Era } from "../game/eras";
import { dayScore, squares } from "../game/score";
import { streaks } from "../game/streak";
import { db as defaultDb } from "./db/client";
import type { Db } from "./db/client";
import { puzzle, randomSet, result } from "./db/schema";
import { DAY_MAPS } from "./day-schedule";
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
    /**
     * Each day played, by the results' local date (YYYY-MM-DD), oldest first: its score and distance (on a five-map
     * day the means of its five, rounded), and `maps`, 5 for a five-map day and 1 for a one-map day.
     */
    days: Array<{ date: string; score: number; distance: number; maps: 1 | 5 }>;
  };
  /** Random sets finished, and single random rounds, each one played; the average is over their scores. */
  random: { played: number; average: number | null };
};

/** What the stats work with; each defaults to the real one: the database, the clock and DAILY_EPOCH. */
export type StatsDeps = Pick<RoundDeps, "db" | "now" | "epoch">;

/** One bucket for each number of squares, 0 to 10. */
const BUCKETS = 11;

/** The mean of `played` scores adding up to `total`, rounded to a whole number; null when there are none. */
const averageOf = (total: number, played: number): number | null => (played === 0 ? null : Math.round(total / played));

/**
 * The stats of one player in `era` (the modern one unless named; "all" for the All eras daily), with today taken from
 * their local date (YYYY-MM-DD). A player with no results gets zeros and null averages. bad_date when the date is not
 * one the daily would take (dayNumber in rounds.ts).
 */
export async function getStats(playerId: string, localDate: string, deps: StatsDeps = {}, era: Era | "all" = "modern"): Promise<Stats> {
  if (era === "all") return allErasStats(playerId, localDate, deps);
  const today = dayNumber(localDate, deps);
  const database = deps.db ?? defaultDb();
  const theirs = (kind: "daily" | "random" | "day_round") => and(eq(result.playerId, playerId), eq(puzzle.kind, kind), eq(puzzle.era, era));
  // a daily's day, from either schedule: only one of the two is set (puzzle_daily_shape_check)
  const day = sql<number | null>`coalesce(${puzzle.dailyNumber}, ${puzzle.eraDay})`;

  const [dailies, fives, [singles], sets] = await Promise.all([
    // At most one result per player per puzzle, and one daily puzzle per era a day: one row per day played.
    database
      .select({ number: day, score: result.score, distance: result.distance, date: result.localDate })
      .from(result)
      .innerJoin(puzzle, eq(result.puzzleId, puzzle.id))
      .where(theirs("daily")),
    // The five-map days this player finished: all five rounds have a result (one per round, one puzzle per round).
    database
      .select({
        number: puzzle.roundDay,
        scores: sql<number[]>`array_agg(${result.score})`,
        distance: sql<number>`sum(${result.distance})`.mapWith(Number),
        date: min(result.localDate),
      })
      .from(result)
      .innerJoin(puzzle, eq(result.puzzleId, puzzle.id))
      .where(theirs("day_round"))
      .groupBy(puzzle.roundDay)
      .having(sql`count(*) = ${DAY_MAPS}`),
    // Single random rounds have no limit, so they are counted in the database rather than read one by one.
    database
      .select({ played: count(), total: sql<number>`coalesce(sum(${result.score}), 0)`.mapWith(Number) })
      .from(result)
      .innerJoin(puzzle, eq(result.puzzleId, puzzle.id))
      .where(and(theirs("random"), isNull(puzzle.setId))),
    // The random sets this player finished: all five rounds have a result (one per round, one puzzle per round), each
    // set's total, so its score is rounded as the daily's day score is.
    // Only the era's own sets: an All eras set's rounds of this era are the All eras stats' (setsOf).
    setsOf(database, playerId, era),
  ]);
  // each set's score, the mean of its five rounded (dayScore), beside each single round's own
  const setScores = sets.map((s) => Math.round(s.total / DAY_MAPS));
  const randomPlayed = singles.played + setScores.length;
  const randomTotal = singles.total + setScores.reduce((a, b) => a + b, 0);

  return {
    daily: dailyStats(dailies, fives, today),
    random: { played: randomPlayed, average: averageOf(randomTotal, randomPlayed) },
  };
}

/** A one-map day played: its number, score, distance and date. */
type OneMapDay = { number: number | null; score: number; distance: number; date: string };
/** A five-map day finished: its number, the five scores, the sum of the five distances, and its date. */
type FiveMapDay = { number: number | null; scores: number[]; distance: number; date: string | null };

/**
 * The random sets of `era` ("all" for All eras sets) this player finished: all five rounds have a result (one per round,
 * one puzzle per round), each set's total, so its score is rounded as the daily's day score is. A set counts under its
 * own era, never its maps': an All eras set's medieval round is in no medieval set.
 */
function setsOf(database: Db, playerId: string, era: Era | "all") {
  return database
    .select({ total: sql<number>`sum(${result.score})`.mapWith(Number) })
    .from(result)
    .innerJoin(puzzle, eq(result.puzzleId, puzzle.id))
    .innerJoin(randomSet, eq(randomSet.id, puzzle.setId))
    .where(and(eq(result.playerId, playerId), eq(puzzle.kind, "random"), eq(randomSet.era, era)))
    .groupBy(puzzle.setId)
    .having(sql`count(*) = ${DAY_MAPS}`);
}

/**
 * The All eras daily's stats: its finished days, as five-map days (all five rounds with this player's results), and
 * its random sets finished (Peter, 16 December 2026: docs/all-eras-daily.md, section 7), as an era's are.
 */
async function allErasStats(playerId: string, localDate: string, deps: StatsDeps): Promise<Stats> {
  const today = dayNumber(localDate, deps);
  const database = deps.db ?? defaultDb();
  const [fives, sets] = await Promise.all([
    database
    .select({
      number: puzzle.allErasDay,
      scores: sql<number[]>`array_agg(${result.score})`,
      distance: sql<number>`sum(${result.distance})`.mapWith(Number),
      date: min(result.localDate),
    })
    .from(result)
    .innerJoin(puzzle, eq(result.puzzleId, puzzle.id))
    .where(and(eq(result.playerId, playerId), eq(puzzle.kind, "all_eras_round")))
    .groupBy(puzzle.allErasDay)
    .having(sql`count(*) = ${DAY_MAPS}`),
    setsOf(database, playerId, "all"),
  ]);
  const setScores = sets.map((s) => Math.round(s.total / DAY_MAPS));
  const total = setScores.reduce((a, b) => a + b, 0);
  return { daily: dailyStats([], fives, today), random: { played: setScores.length, average: averageOf(total, setScores.length) } };
}

/**
 * The daily's numbers from the days played: one entry per day, by its number, a finished five-map day taking the place
 * of a one-map result on its day; the streaks counted to `today`.
 */
function dailyStats(dailies: readonly OneMapDay[], fives: readonly FiveMapDay[], today: number): Stats["daily"] {
  type Day = Stats["daily"]["days"][number] & { number: number };
  const byNumber = new Map<number, Day>();
  // A daily puzzle always has its day number (puzzle_daily_shape_check); the check is for the type only.
  for (const { number, score, distance, date } of dailies) if (number !== null) byNumber.set(number, { number, date, score, distance, maps: 1 });
  for (const { number, scores, distance, date } of fives) {
    if (number === null || date === null) continue;
    byNumber.set(number, { number, date, score: dayScore(scores.map(Number)), distance: Math.round(distance / DAY_MAPS), maps: 5 });
  }
  const played = [...byNumber.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.number - b.number));

  const buckets = Array<number>(BUCKETS).fill(0);
  let total = 0;
  let bestScore: number | null = null;
  for (const { score } of played) {
    buckets[squares(score)] += 1;
    total += score;
    bestScore = Math.max(bestScore ?? 0, score);
  }

  return {
    played: played.length,
    ...streaks(
      played.map((d) => d.number),
      today,
    ),
    average: averageOf(total, played.length),
    bestScore,
    buckets,
    // field by field, so nothing else a row may hold one day is passed on
    days: played.map(({ date, score, distance, maps }) => ({ date, score, distance, maps })),
  };
}
