// The rounds of the game: the daily and random puzzles, the map and names of a puzzle, and the guess. The route
// handlers (src/server/api.ts) check the request and find the player; everything here is about puzzles and results.
// Server only: puzzles hold their answer year and map id, which leave the server only inside a RoundResult, after the
// guess is stored.
//
// The rules this module keeps:
// - Before the guess, a PuzzleView holds the puzzle's id, kind, era, daily number, the era's range (the same for every
//   puzzle of the era), the eras the data holds (for the era picker), and the starting view. Never the map id, the
//   year, the span or the clues. Views are built field by field, never by passing a row on.
// - Each era is played on its own: the modern one from data/index.json, an older one from data/eras/<era>/ when the
//   data has it (not_found when it does not). An older era's daily has its own schedule (ensureEraSchedule), its days
//   numbered as the modern ones, and its score its own pace (src/game/score.ts).
// - A puzzle id is the key to its round: whoever holds a valid id gets its map and names and may guess on it. The
//   guess is stored under the guessing player, once: insert ... on conflict do nothing, then read what is stored, so a
//   second guess, or twenty at once, all answer the first stored result.
// - A daily takes a guess only on its own day: the guess's local date must be the date it is the daily of. The id of
//   a daily is the same for everyone and never changes, so without this a player could store a result on an old day
//   (with the answer read elsewhere) or on a day that is not theirs yet. A random puzzle takes any date the server
//   accepts.
// - A puzzle whose map a later data release renamed (its holders changed, so its id did) is played on the map drawn at
//   its year now: spanFor follows the release's aliases, and its files are read under the entry's id. The stored row
//   keeps the id it was written with.
// - A puzzle whose map entry (the span holding its year) or play file is gone after a data update is retired
//   (`puzzle_retired`), never a server error.
// - A refusal the request caused is an ApiError with its code; anything else thrown is a fault of the server.
import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { acceptsLocalDate, dailyNumber, isLocalDate } from "../game/dates";
import { ERAS } from "../game/eras";
import type { Era, OlderEra } from "../game/eras";
import { distance as distanceOf, score as scoreOf } from "../game/score";
import { dataDir, distinctIds, hasPlayFile, loadCatalogue, loadEra, playFile, reveal, spanFor } from "./catalogue";
import type { Catalogue, MapEntry, Reveal } from "./catalogue";
import { db as defaultDb } from "./db/client";
import type { Db } from "./db/client";
import { daily, eraDaily, puzzle, result } from "./db/schema";
import { dailyEpoch } from "./env";
import { ApiError } from "./errors";
import { eraCentre, viewNear } from "./era-view";
import { ensureEraSchedule, ensureSchedule, pickView, pickYear, secureRandom } from "./schedule";
import { SPREAD_PER_ADDRESS } from "./spread-count";

/** A stored guess, scored, with the answer: sent only once the guess is stored. */
export type RoundResult = {
  guess: number;
  distance: number;
  score: number;
  span: { startYear: number; endYear: number };
  clues: string[];
};

/** An era the data holds, with its first and last years: what the era picker offers. */
export type EraRange = { era: Era; min: number; max: number };

/** A puzzle as the page gets it. Before the guess `result` is null and nothing in it hints at the answer. */
export type PuzzleView = {
  puzzleId: string;
  kind: "daily" | "random";
  era: Era;
  number: number | null;
  range: { min: number; max: number };
  /** Every era the data holds, the modern one first: the page offers the others. */
  eras: EraRange[];
  view: { lon: number; lat: number };
  result: RoundResult | null;
};

/** The guess as the API takes it, checked by parseGuess. */
export type GuessInput = { puzzleId: string; year: number; tookMs: number; localDate: string };

/**
 * What the rounds work with; each defaults to the real one: the database, the catalogue and the data folder it came
 * from, the clock, the random numbers, and DAILY_EPOCH. Tests pass their own. `catalogue` is the modern era's; `eras`
 * gives an older era's (null for one the data lacks), which is otherwise read from the data folder.
 */
export type RoundDeps = {
  db?: Db;
  catalogue?: Catalogue;
  eras?: Partial<Record<OlderEra, Catalogue | null>>;
  dataDir?: string;
  now?: () => Date;
  rng?: () => number;
  epoch?: string;
};

/** A puzzle id: a uuid as Postgres writes it, lower-case hex in groups of 8, 4, 4, 4 and 12. */
export const PUZZLE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The longest a round may take, in milliseconds: one day, as the result table allows. */
export const MAX_TOOK_MS = 86_400_000;

/**
 * A puzzle this version plays: a daily or a random one. A round of a five-map day (kind day_round, migration 0004) is
 * played only once the five-map routes are in; until then this code finds none, never mistaking one for a random round.
 */
type PuzzleRow = typeof puzzle.$inferSelect & { kind: "daily" | "random" };
const playable = (row: typeof puzzle.$inferSelect | undefined): row is PuzzleRow => row !== undefined && row.kind !== "day_round";
type ResultRow = typeof result.$inferSelect;

const catalogueOf = (deps: RoundDeps): Catalogue => deps.catalogue ?? loadCatalogue(deps.dataDir);

/** The catalogue of `era`, or null when the data does not hold it. */
function eraCatalogue(era: Era, deps: RoundDeps): Catalogue | null {
  if (era === "modern") return catalogueOf(deps);
  const given = deps.eras?.[era];
  return given !== undefined ? given : loadEra(era, deps.dataDir);
}

/** The catalogue of a puzzle's era. A puzzle of an era the data no longer holds is retired, as one whose map went is. */
function catalogueFor(era: Era, deps: RoundDeps): Catalogue {
  const c = eraCatalogue(era, deps);
  if (!c) throw new ApiError("puzzle_retired");
  return c;
}

/** The catalogue of the era a request asks for: not_found when the data does not hold it. */
function askedFor(era: Era, deps: RoundDeps): Catalogue {
  const c = eraCatalogue(era, deps);
  if (!c) throw new ApiError("not_found");
  return c;
}

/** Every era the data holds, with its range, the modern one first. */
export function erasOf(deps: RoundDeps = {}): EraRange[] {
  return ERAS.flatMap((era) => {
    const c = eraCatalogue(era, deps);
    return c ? [{ era, ...rangeOf(c) }] : [];
  });
}
const dirOf = (deps: RoundDeps): string => deps.dataDir ?? dataDir();
const databaseOf = (deps: RoundDeps): Db => deps.db ?? defaultDb();
const nowOf = (deps: RoundDeps): Date => (deps.now ? deps.now() : new Date());

/** The era's first and last years: the range of every puzzle, and of the years a guess may name. */
function rangeOf(c: Catalogue): { min: number; max: number } {
  return { min: c.firstYear, max: c.lastYear };
}

/** A whole number from 0 to n - 1, drawn with `rng`; throws if `rng` gives anything outside [0, 1). */
function pick(n: number, rng: () => number): number {
  const r = rng();
  if (!(r >= 0 && r < 1)) throw new Error("the random number generator must give numbers in [0, 1)");
  return Math.floor(r * n);
}

/** The day a daily puzzle is the daily of, from either schedule; null for a random puzzle. */
const dayOf = (row: PuzzleRow): number | null => row.dailyNumber ?? row.eraDay;

function viewOf(row: PuzzleRow, deps: RoundDeps, stored: RoundResult | null): PuzzleView {
  return {
    puzzleId: row.id,
    kind: row.kind,
    era: row.era,
    number: dayOf(row),
    range: rangeOf(catalogueFor(row.era, deps)),
    eras: erasOf(deps),
    view: { lon: row.viewLon, lat: row.viewLat },
    result: stored,
  };
}

function resultOf(row: ResultRow, entry: MapEntry): RoundResult {
  return {
    guess: row.guessYear,
    distance: row.distance,
    score: row.score,
    span: { startYear: entry.startYear, endYear: entry.endYear },
    clues: [...entry.clues],
  };
}

/** The puzzle with this id. An id that is not a canonical uuid is not_found before the database is asked. */
async function findPuzzle(puzzleId: string, deps: RoundDeps): Promise<PuzzleRow> {
  if (!PUZZLE_ID.test(puzzleId)) throw new ApiError("not_found");
  const [row] = await databaseOf(deps).select().from(puzzle).where(eq(puzzle.id, puzzleId)).limit(1);
  if (!playable(row)) throw new ApiError("not_found");
  return row;
}

/**
 * The catalogue entry holding the puzzle's answer, checked to be still playable: its span is in the catalogue (under
 * the stored id, or the id a later release renamed it to) and its play file is in the data folder. Either missing
 * means a data update took the puzzle away: puzzle_retired. The entry's id names the files to read.
 */
async function liveEntry(row: PuzzleRow, deps: RoundDeps): Promise<MapEntry> {
  const entry = spanFor(catalogueFor(row.era, deps), row.mapId, row.year);
  if (!entry || !(await hasPlayFile(entry.id, dirOf(deps), row.era))) throw new ApiError("puzzle_retired");
  return entry;
}

async function storedResult(playerId: string, puzzleId: string, deps: RoundDeps): Promise<ResultRow | undefined> {
  const [row] = await databaseOf(deps)
    .select()
    .from(result)
    .where(and(eq(result.playerId, playerId), eq(result.puzzleId, puzzleId)))
    .limit(1);
  return row;
}

/**
 * The schedule's day number for a player's local date. bad_date when the date is not a real YYYY-MM-DD, is more than
 * a day from the server's UTC date, or is before DAILY_EPOCH. Reads no database, so the API can check a date before
 * it makes a player. A DAILY_EPOCH that is not a date is the server's fault, not the player's: a plain Error.
 */
export function dayNumber(localDate: string, deps: Pick<RoundDeps, "now" | "epoch"> = {}): number {
  if (!isLocalDate(localDate) || !acceptsLocalDate(localDate, nowOf(deps))) throw new ApiError("bad_date");
  const epoch = deps.epoch ?? dailyEpoch();
  if (!isLocalDate(epoch)) throw new Error("DAILY_EPOCH is not a real date in the form YYYY-MM-DD");
  // Both are checked YYYY-MM-DD dates, so comparing the text compares the days.
  if (localDate < epoch) throw new ApiError("bad_date");
  return dailyNumber(localDate, epoch);
}

/**
 * The daily puzzle of `era` (the modern one unless named) for the player's local date, shared by everyone, with this
 * player's result when they have guessed it. The era's schedule is filled up to that day first (ensureSchedule, or
 * ensureEraSchedule for an older era), and the day's puzzle is made from its schedule row on the first request:
 * insert ... on conflict do nothing on the one-puzzle-a-day index, then read it, so requests at once all get the same
 * puzzle. not_found for an older era the data does not hold.
 */
export async function getDaily(playerId: string, localDate: string, deps: RoundDeps = {}, era: Era = "modern"): Promise<PuzzleView> {
  const n = dayNumber(localDate, deps);
  const c = askedFor(era, deps);
  const database = databaseOf(deps);
  // A modern daily names its day in daily_number, an older era's in era_day (src/server/db/schema.ts).
  const isDay =
    era === "modern"
      ? and(eq(puzzle.kind, "daily"), eq(puzzle.dailyNumber, n))
      : and(eq(puzzle.kind, "daily"), eq(puzzle.era, era), eq(puzzle.eraDay, n));

  let [row] = await database.select().from(puzzle).where(isDay).limit(1);
  if (!row) {
    if (era === "modern") {
      await ensureSchedule(n, { db: database, catalogue: c, rng: deps.rng });
      const [day] = await database.select().from(daily).where(eq(daily.number, n)).limit(1);
      if (!day) throw new Error("the schedule has no row for the day it was filled to");
      await database
        .insert(puzzle)
        .values({ kind: "daily", mapId: day.mapId, year: day.year, viewLon: day.viewLon, viewLat: day.viewLat, dailyNumber: n })
        .onConflictDoNothing({ target: puzzle.dailyNumber, where: sql`kind = 'daily'` });
    } else {
      await ensureEraSchedule(era, n, { db: database, catalogue: c, rng: deps.rng, dataDir: dirOf(deps) });
      const [day] = await database
        .select()
        .from(eraDaily)
        .where(and(eq(eraDaily.era, era), eq(eraDaily.number, n)))
        .limit(1);
      if (!day) throw new Error("the schedule has no row for the day it was filled to");
      await database
        .insert(puzzle)
        .values({ kind: "daily", era, mapId: day.mapId, year: day.year, viewLon: day.viewLon, viewLat: day.viewLat, eraDay: n })
        .onConflictDoNothing({ target: [puzzle.era, puzzle.eraDay] });
    }
    [row] = await database.select().from(puzzle).where(isDay).limit(1);
    if (!row) throw new Error("the daily puzzle was not stored");
  }
  // the query asks for kind daily, so this only tells the types so
  if (!playable(row)) throw new Error("the daily puzzle's query found another kind");

  const entry = await liveEntry(row, deps);
  const stored = await storedResult(playerId, row.id, deps);
  return viewOf(row, deps, stored ? resultOf(stored, entry) : null);
}

/**
 * A new random puzzle of `era` (the modern one unless named) for the player: a map id picked evenly from the era's
 * distinct ids, a year picked from its spans (pickYear), a starting view (pickView; for an older era, near the largest
 * polity of its map, src/server/era-view.ts). It records the player it was made for; its id is the key to it.
 * not_found for an older era the data does not hold.
 */
export async function newRandom(playerId: string, deps: RoundDeps = {}, era: Era = "modern"): Promise<PuzzleView> {
  const c = askedFor(era, deps);
  const rng = deps.rng ?? secureRandom;
  const ids = distinctIds(c);
  const mapId = ids[pick(ids.length, rng)];
  const year = pickYear(
    c.maps.filter((m) => m.id === mapId),
    rng,
  );
  const centre = era === "modern" ? null : await eraCentre(mapId, era, dirOf(deps));
  const view = centre ? viewNear(centre, rng) : pickView(rng);
  const [row] = await databaseOf(deps)
    .insert(puzzle)
    .values({ kind: "random", era, mapId, year, viewLon: view.lon, viewLat: view.lat, playerId })
    .returning();
  // the row just inserted, as a random one
  return viewOf({ ...row, kind: "random" }, deps, null);
}

/** The puzzle's play file, exactly as built. Anyone holding the id may have it; no player is needed. */
export async function getMap(puzzleId: string, deps: RoundDeps = {}): Promise<Buffer> {
  const row = await findPuzzle(puzzleId, deps);
  const entry = await liveEntry(row, deps);
  const bytes = await playFile(entry.id, dirOf(deps), row.era);
  if (bytes === null) throw new ApiError("puzzle_retired");
  return bytes;
}

/** The puzzle's names, one per shape of the play file and in its order. Same rules as getMap. */
export async function getNames(puzzleId: string, deps: RoundDeps = {}): Promise<Reveal> {
  const row = await findPuzzle(puzzleId, deps);
  const entry = await liveEntry(row, deps);
  const file = await reveal(entry.id, dirOf(deps), row.era);
  if (file === null) throw new ApiError("puzzle_retired");
  // Field by field, so nothing else the reveal file may hold one day is passed on.
  return { names: file.names.map(({ name, ruler, occupied }) => (occupied ? { name, ruler, occupied } : { name, ruler })) };
}

/**
 * A guess body checked: exactly puzzleId (a canonical uuid), year (a whole number, not 0, in the range of some era the
 * data holds; guess checks it against the puzzle's own era), tookMs (a whole number of milliseconds from 0 to one day)
 * and localDate, with no other key: anything else is bad_request. A localDate that is not a real date within a day of
 * the server's UTC date is bad_date. Reads no database.
 */
export function parseGuess(body: unknown, deps: Pick<RoundDeps, "catalogue" | "eras" | "dataDir" | "now"> = {}): GuessInput {
  const ranges = erasOf(deps);
  const schema = z.strictObject({
    puzzleId: z.string().regex(PUZZLE_ID),
    year: z
      .number()
      .int()
      .refine((y) => y !== 0 && ranges.some((r) => r.min <= y && y <= r.max)),
    tookMs: z.number().int().min(0).max(MAX_TOOK_MS),
    localDate: z.string(),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiError("bad_request");
  if (!acceptsLocalDate(parsed.data.localDate, nowOf(deps))) throw new ApiError("bad_date");
  return parsed.data;
}

/**
 * The player's guess at a puzzle, scored and stored once. A first guess is stored with the player's local date and
 * the time taken; any later guess by the same player stores nothing. Either way the answer is the stored result, read
 * back from the database after the insert, so it is only ever sent once it is stored.
 *
 * On a daily, `localDate` must be that daily's own date (its schedule number is dayNumber(localDate)): an older or
 * newer daily is bad_date, as a date the daily does not take is for GET /api/daily. So a daily's result is always
 * stored under the date it is the daily of. The page sends the date it asked the daily for, so a round started before
 * the player's midnight and guessed after it still counts, for as long as the server takes that date.
 *
 * `spreadKey` (spreadKey() in spread-count.ts) is given when the guess may count in today's spread: its browser sent
 * its cookie back. On a daily, the result then takes the key if fewer than SPREAD_PER_ADDRESS results of the puzzle
 * already hold it, and is stored without it otherwise; it is scored and answered the same either way. The count and
 * the insert run under a lock for that puzzle and key, so guesses from one address that arrive together still keep to
 * the cap. Without a key, or on a random puzzle, the result is stored without one.
 */
export async function guess(
  playerId: string,
  puzzleId: string,
  year: number,
  tookMs: number,
  localDate: string,
  deps: RoundDeps = {},
  spreadKey: string | null = null,
): Promise<RoundResult> {
  parseGuess({ puzzleId, year, tookMs, localDate }, deps);
  const row = await findPuzzle(puzzleId, deps);
  if (row.kind === "daily" && dayNumber(localDate, deps) !== dayOf(row)) throw new ApiError("bad_date");
  const entry = await liveEntry(row, deps);
  // the year must be in the puzzle's own era; parseGuess took any era's
  const range = rangeOf(catalogueFor(row.era, deps));
  if (year < range.min || year > range.max) throw new ApiError("bad_request");
  const distance = distanceOf(year, entry);
  const score = scoreOf(distance, range, row.era);
  const values = { playerId, puzzleId, guessYear: year, distance, score, localDate, tookMs };
  const database = databaseOf(deps);
  if (spreadKey !== null && row.kind === "daily") {
    await database.transaction(
      async (tx) => {
        // Held until this transaction ends. A lock per puzzle and key: other addresses and other days do not wait.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`spread:${puzzleId}:${spreadKey}`}, 0))`);
        const [{ taken }] = await tx
          .select({ taken: sql<number>`count(*)`.mapWith(Number) })
          .from(result)
          .where(and(eq(result.puzzleId, puzzleId), eq(result.spreadKey, spreadKey)));
        await tx
          .insert(result)
          .values({ ...values, spreadKey: taken < SPREAD_PER_ADDRESS ? spreadKey : null })
          .onConflictDoNothing({ target: [result.playerId, result.puzzleId] });
      },
      // Read committed, as ensureSchedule's: the count after the lock sees what the previous holder committed.
      { isolationLevel: "read committed" },
    );
  } else {
    await database.insert(result).values(values).onConflictDoNothing({ target: [result.playerId, result.puzzleId] });
  }
  const stored = await storedResult(playerId, puzzleId, deps);
  if (!stored) throw new Error("the result was not stored");
  return resultOf(stored, entry);
}
