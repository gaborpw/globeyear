// Today's spread (Task 10b): how everyone who played a daily scored, and how the asking player did against them. The
// reveal asks for it once the player's own guess is stored. Server only: it reads the results table.
//
// The rules this module keeps:
// - It answers only a player who has a stored result for the puzzle, and only for a daily: anything else, a random
//   puzzle included, is not_found. So it is never seen before the guess, and a random round, which is one player's
//   own, is never compared.
// - It sends counts and nothing else: how many played, the average score, how many scores fill each number of the
//   share text's ten squares, and the share of the other players with a strictly lower score. Never the year, the
//   span, the map id or anyone's id.
// - It counts only the results src/server/spread-count.ts lets in: from a browser that sent its player cookie back,
//   and at most SPREAD_PER_ADDRESS from one client address on one daily. So one client cannot fill the spread with
//   results of players it makes for free.
// - Under MIN_PLAYERS counted results it gives the count only. With two players, an average or a bar would give away
//   the other player's score. From five, a score can only be read back by someone who supplied the other four, and
//   one address can supply at most three: it takes at least two addresses working together. That is the limit of
//   what a count can promise while players are free to make.
// - The counts come from one aggregate query over the puzzle's counted results, grouped by squares, parameterised
//   through Drizzle.
import "server-only";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { db as defaultDb } from "./db/client";
import { puzzle, result } from "./db/schema";
import { ApiError } from "./errors";
import { PUZZLE_ID } from "./rounds";
import type { RoundDeps } from "./rounds";

export { SPREAD_PER_ADDRESS } from "./spread-count";

/** What GET /api/puzzle/{id}/spread answers. */
export type Spread = {
  /** Results counted for the puzzle (see spread-count.ts), the asking player's included when it is counted. */
  players: number;
  /** The mean score, rounded to a whole number; null under MIN_PLAYERS. */
  average: number | null;
  /** buckets[i] counts the scores that fill i of the ten squares (squares in score.ts); all zero under MIN_PLAYERS. */
  buckets: number[];
  /**
   * The share of the other counted results whose score is strictly lower than the asking player's, as a whole
   * percentage rounded down; null under MIN_PLAYERS.
   */
  beaten: number | null;
};

/** What the spread works with; the database defaults to the real one. */
export type SpreadDeps = Pick<RoundDeps, "db">;

/** The fewest counted results for which the average, the bars and `beaten` are given. */
export const MIN_PLAYERS = 5;

/** One bucket for each number of squares, 0 to 10. */
const BUCKETS = 11;

/**
 * The spread of the daily `puzzleId`, for a player who has played it. not_found when the id is not a canonical uuid,
 * names no puzzle, names a random puzzle, or the player has no result for it.
 */
export async function getSpread(playerId: string, puzzleId: string, deps: SpreadDeps = {}): Promise<Spread> {
  if (!PUZZLE_ID.test(puzzleId)) throw new ApiError("not_found");
  const database = deps.db ?? defaultDb();

  const [mine] = await database
    .select({ score: result.score, counted: sql<boolean>`${result.spreadKey} is not null` })
    .from(result)
    .innerJoin(puzzle, eq(result.puzzleId, puzzle.id))
    .where(and(eq(result.playerId, playerId), eq(result.puzzleId, puzzleId), eq(puzzle.kind, "daily")))
    .limit(1);
  if (!mine) throw new ApiError("not_found");

  // squares(score) in score.ts is Math.round(score / 10); for a whole score from 0 to 100 that is (score + 5) / 10 in
  // integer division, which Postgres does for two integers.
  const squares = sql<number>`(${result.score} + 5) / 10`;
  const rows = await database
    .select({
      squares: squares.mapWith(Number),
      players: sql<number>`count(*)`.mapWith(Number),
      total: sql<number>`sum(${result.score})`.mapWith(Number),
      lower: sql<number>`count(*) filter (where ${result.score} < ${mine.score})`.mapWith(Number),
    })
    .from(result)
    .where(and(eq(result.puzzleId, puzzleId), isNotNull(result.spreadKey)))
    .groupBy(squares);

  let players = 0;
  let total = 0;
  let lower = 0;
  const buckets = Array<number>(BUCKETS).fill(0);
  for (const row of rows) {
    players += row.players;
    total += row.total;
    lower += row.lower;
    buckets[row.squares] += row.players;
  }

  if (players < MIN_PLAYERS) return { players, average: null, buckets: Array<number>(BUCKETS).fill(0), beaten: null };
  // The others are the counted results but the asking player's own, when it is one of them; at least four, as players
  // is at least five here. 100 * lower and the others are whole numbers, so the division is exact wherever the answer
  // is whole, and Math.floor rounds the rest down.
  const others = mine.counted ? players - 1 : players;
  return { players, average: Math.round(total / players), buckets, beaten: Math.floor((100 * lower) / others) };
}
