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
// - A puzzle id is the key to its round: whoever holds a valid id gets its map and names and may guess on it, except
//   a round of a five-map day, whose map and names only a player for whom it is their next round, or a played one,
//   gets (mayView; not_found for anyone else, a request with no player included). The guess is stored under the guessing player, once: insert ... on conflict do nothing, then read what is stored, so a
//   second guess, or twenty at once, all answer the first stored result.
// - Only the kinds this code serves are served (SERVED_KINDS): a puzzle of any other kind, a round of the All eras daily
//   (all_eras_round, whose access rule comes with the server's next pull request) or a kind a later version adds, is
//   not_found for its map, its names and a guess, as an unknown id is, for everyone (docs/all-eras-daily.md, section 3,
//   "Who may load a round's map and names, at every version"). So once a version has handed out ids of a new kind,
//   this version, and any after it, never serves them to anyone holding an id.
// - A daily takes a guess only on its own day: the guess's local date must be the date it is the daily of. The id of
//   a daily is the same for everyone and never changes, so without this a player could store a result on an old day
//   (with the answer read elsewhere) or on a day that is not theirs yet. A random puzzle takes any date the server
//   accepts.
// - A round of a random set (src/server/random-set.ts) is a random puzzle of its set's player alone: another player's
//   guess on it is not_found, and so is the player's own once a newer set of the era has replaced it ("New set" drops
//   the open set, so a tab still holding it can never finish it and have it count). Its rounds are played in order as a five-map day's are: a guess on round k is bad_request
//   until rounds 1 to k - 1 have this player's results, and the next round's id leaves the server only in the answer to
//   the guess before it (or in GET /api/random/set).
// - From FIVE_MAP_FROM's day on (docs/five-map-daily.md), a day of an era's daily is five maps: each round is a puzzle
//   of kind day_round, shared by everyone as a daily is and bound to its day's date the same way. Each player plays the
//   five in an order of their own (dayOrder in day-order.ts, "Order per player" in the doc): the rounds they have played
//   first, as they played them, then the rest in their permutation. The page only ever sees a round's place in that
//   order (1 to 5, "Map k of 5"), never the day's common round number, until the day is finished. The next round's id
//   leaves the server only once this player's guess on the round before it in their order is stored (in that guess's
//   answer, or GET /api/day), and a guess on a round is refused (bad_request) until every round before it in their
//   order has this player's result. With FIVE_MAP_FROM unset, or for a day before it, every day is one map, exactly as
//   before.
// - The All eras daily (docs/all-eras-daily.md) is a five-map day played the same way, with the same order rule, the
//   same next round's id sent only with the guess before it, and map and names only for a player's next or played
//   round. Its rounds are puzzles of kind all_eras_round, each of its map's own era, so the map, the names, the score
//   and the reveal are that era's; its day is drawn and stored by ensureAllErasDay (src/server/all-eras-schedule.ts),
//   whatever FIVE_MAP_FROM says. Each round before its guess also names its era and the era's range (DayRound), which
//   the slider takes: an era is no spoiler, the page names it before the guess. The player's order is keyed with "all"
//   in place of an era (dayOrder), so it is not their order of any era's day. GET /api/day?era=all answers it
//   (getAllErasDay), not_found while the data holds fewer than two eras.
// - A puzzle whose map a later data release renamed (its holders changed, so its id did) is played on the map drawn at
//   its year now: spanFor follows the release's aliases, and its files are read under the entry's id. The stored row
//   keeps the id it was written with.
// - A puzzle whose map entry (the span holding its year) or play file is gone after a data update is retired
//   (`puzzle_retired`), never a server error.
// - A refusal the request caused is an ApiError with its code; anything else thrown is a fault of the server.
import "server-only";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { acceptsLocalDate, dailyNumber, isLocalDate } from "../game/dates";
import { ERAS } from "../game/eras";
import type { Daily, Era, OlderEra } from "../game/eras";
import { dayScore, distance as distanceOf, score as scoreOf } from "../game/score";
import { dataDir, distinctIds, hasPlayFile, loadCatalogue, loadEra, playFile, reveal, spanFor } from "./catalogue";
import type { Catalogue, MapEntry, Reveal } from "./catalogue";
import { db as defaultDb } from "./db/client";
import type { Db } from "./db/client";
import { allErasRound, daily, dayRound, eraDaily, puzzle, randomSet, result } from "./db/schema";
import { DAY_MAPS } from "./day-schedule";
import { dayOrder } from "./day-order";
import { dailyEpoch, fiveMapDay, playerSecret } from "./env";
import { ensureAllErasDay } from "./all-eras-schedule";
import { ApiError } from "./errors";
import { ensureDaySchedule } from "./five-map-schedule";
import { ensureEraSchedule, ensureSchedule, pickYear, secureRandom } from "./schedule";
import { SPREAD_PER_ADDRESS } from "./spread-count";
import { landViewOf } from "./start-view";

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

/**
 * A puzzle as the page gets it. Before the guess `result` is null and nothing in it hints at the answer. A round of a
 * five-map day, answered by GET /api/daily for a tab of the previous version, is a `daily` here.
 */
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

/**
 * A round of a day before its guess: its number (1 to 5), its puzzle's id and its starting view, nothing more. On a
 * five-map day the number is the round's place in this player's own order, never the day's common round number. On an
 * All eras day it also names its map's era and that era's range, which the year must be in (never on any other day,
 * whose era is the day's).
 */
export type DayRound = { round: number; puzzleId: string; view: { lon: number; lat: number }; era?: Era; range?: { min: number; max: number } };

/** A round of a day this player has guessed, with the stored result. */
export type PlayedRound = DayRound & { result: RoundResult };

/**
 * What GET /api/day answers: this player's day of an era's daily. `maps` is 5 on a five-map day and 1 on a one-map day
 * (before FIVE_MAP_FROM, or with it unset), whose one round is the day's daily puzzle. `played` holds the rounds this
 * player has guessed, in their own order, with their results; `next` is the round to play now, or null once all are
 * played, and `score` the day's score (the mean of its rounds' scores, rounded: dayScore) once they are, else null.
 * `common` is null until a five-map day is finished; then it lists this player's map numbers in the day's common order
 * (the day's rounds 1 to 5, the same maps for everyone), so the share text's squares are in the same order of maps
 * for everyone.
 */
export type DayView = {
  era: Era;
  number: number;
  maps: 1 | 5;
  range: { min: number; max: number };
  eras: EraRange[];
  played: PlayedRound[];
  next: DayRound | null;
  score: number | null;
  common: number[] | null;
};

/**
 * What GET /api/day?era=all answers: this player's All eras day (docs/all-eras-daily.md), as DayView but always five
 * maps, `era` "all", `range` the years of every era the data holds, and every round naming its own era and range.
 */
export type AllErasDayView = Omit<DayView, "era" | "maps" | "played" | "next"> & {
  era: "all";
  maps: 5;
  played: (PlayedRound & { era: Era; range: { min: number; max: number } })[];
  next: (DayRound & { era: Era; range: { min: number; max: number } }) | null;
};

/**
 * The answer to a guess: the stored result and, on a round of a five-map day or a random set, the next round (null
 * after the last). On a five-map day this guess finished, also `common` (as DayView's).
 */
export type GuessResult = RoundResult & { next?: DayRound | null; common?: number[] };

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
  /** The first five-map day's number (FIVE_MAP_FROM's), or null when every day is one map; fiveMapDay() when left out. */
  fiveMapFrom?: number | null;
  /** PLAYER_COOKIE_SECRET, which each player's order of a five-map day is keyed with; playerSecret() when left out. */
  secret?: string;
};

/** A puzzle id: a uuid as Postgres writes it, lower-case hex in groups of 8, 4, 4, 4 and 12. */
export const PUZZLE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The longest a round may take, in milliseconds: one day, as the result table allows. */
export const MAX_TOOK_MS = 86_400_000;

/** A stored puzzle of any kind: a one-map daily, a random round, or a round of a five-map day (day_round). */
type PuzzleRow = typeof puzzle.$inferSelect;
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
export function askedFor(era: Era, deps: RoundDeps): Catalogue {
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
export const dirOf = (deps: RoundDeps): string => deps.dataDir ?? dataDir();
export const databaseOf = (deps: RoundDeps): Db => deps.db ?? defaultDb();
const nowOf = (deps: RoundDeps): Date => (deps.now ? deps.now() : new Date());

/** The era's first and last years: the range of every puzzle, and of the years a guess may name. */
export function rangeOf(c: Catalogue): { min: number; max: number } {
  return { min: c.firstYear, max: c.lastYear };
}

/** A whole number from 0 to n - 1, drawn with `rng`; throws if `rng` gives anything outside [0, 1). */
function pick(n: number, rng: () => number): number {
  const r = rng();
  if (!(r >= 0 && r < 1)) throw new Error("the random number generator must give numbers in [0, 1)");
  return Math.floor(r * n);
}

/** The day a daily puzzle or a round of a five-map day is of, from any schedule; null for a random puzzle. */
const dayOf = (row: PuzzleRow): number | null => row.dailyNumber ?? row.eraDay ?? row.roundDay ?? row.allErasDay;

function viewOf(row: PuzzleRow, deps: RoundDeps, stored: RoundResult | null): PuzzleView {
  return {
    puzzleId: row.id,
    kind: row.kind === "random" ? "random" : "daily",
    era: row.era,
    number: dayOf(row),
    range: rangeOf(catalogueFor(row.era, deps)),
    eras: erasOf(deps),
    view: { lon: row.viewLon, lat: row.viewLat },
    result: stored,
  };
}

export function resultOf(row: ResultRow, entry: MapEntry): RoundResult {
  return {
    guess: row.guessYear,
    distance: row.distance,
    score: row.score,
    span: { startYear: entry.startYear, endYear: entry.endYear },
    clues: [...entry.clues],
  };
}

/**
 * The kinds of puzzle this code serves (map, names and guess): every other kind is not_found, for everyone. A list of
 * what is known rather than of what is not, so a kind a later version adds to the database is refused here until a
 * version that knows its rule ships (docs/all-eras-daily.md, section 3). A round of the All eras daily is served since
 * the server's change that answers its days, by the five-map day's rule (mayView).
 */
export const SERVED_KINDS: ReadonlySet<string> = new Set(["daily", "random", "day_round", "all_eras_round"]);

/** Throws not_found, as for an unknown id, for a puzzle of a kind this code does not serve (SERVED_KINDS). */
function served(row: PuzzleRow): void {
  if (!SERVED_KINDS.has(row.kind)) throw new ApiError("not_found");
}

/** The puzzle with this id. An id that is not a canonical uuid is not_found before the database is asked. */
async function findPuzzle(puzzleId: string, deps: RoundDeps): Promise<PuzzleRow> {
  if (!PUZZLE_ID.test(puzzleId)) throw new ApiError("not_found");
  const [row] = await databaseOf(deps).select().from(puzzle).where(eq(puzzle.id, puzzleId)).limit(1);
  if (!row) throw new ApiError("not_found");
  return row;
}

/**
 * The catalogue entry holding the puzzle's answer, checked to be still playable: its span is in the catalogue (under
 * the stored id, or the id a later release renamed it to) and its play file is in the data folder. Either missing
 * means a data update took the puzzle away: puzzle_retired. The entry's id names the files to read.
 */
export async function liveEntry(row: PuzzleRow, deps: RoundDeps): Promise<MapEntry> {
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
 *
 * On a five-map day it answers a tab of the previous version, which knows only one map a day: the player's current
 * round (the first they have not guessed, or the last once all are) as a one-map daily. Its guess is stored as that
 * round, and the next request gives the next one.
 */
export async function getDaily(playerId: string, localDate: string, deps: RoundDeps = {}, era: Era = "modern"): Promise<PuzzleView> {
  const n = dayNumber(localDate, deps);
  const c = askedFor(era, deps);
  if (await isFiveMapDay(era, n, c, deps)) {
    const { played, next } = await progressOf(playerId, { kind: "day_round", era }, n, deps);
    const last = played[played.length - 1];
    const current = next ?? last;
    return {
      puzzleId: current.puzzleId,
      kind: "daily",
      era,
      number: n,
      range: rangeOf(c),
      eras: erasOf(deps),
      view: current.view,
      result: next ? null : last.result,
    };
  }
  const { row, entry } = await oneMapDaily(n, c, deps, era);
  const stored = await storedResult(playerId, row.id, deps);
  return viewOf(row, deps, stored ? resultOf(stored, entry) : null);
}

/**
 * The starting view of a daily's puzzle (one map, or a round of a five-map day), made from its schedule row: the row's
 * own view when its middle is on land of the map, else one drawn on land (src/server/start-view.ts). The schedule row
 * is left as it is; the puzzle keeps the view it is made with, so every player of the day gets the same one. The map is
 * read under its current id (spanFor), as a later release may have renamed it.
 */
async function plannedOnLand(planned: { mapId: string; year: number; viewLon: number; viewLat: number }, era: Era, c: Catalogue, deps: RoundDeps) {
  const mapId = spanFor(c, planned.mapId, planned.year)?.id ?? planned.mapId;
  return landViewOf(mapId, era, deps.rng ?? secureRandom, dirOf(deps), { lon: planned.viewLon, lat: planned.viewLat });
}

/** Day `n`'s one-map daily puzzle of `era`, made from its schedule row on the first request, and its live entry. */
async function oneMapDaily(n: number, c: Catalogue, deps: RoundDeps, era: Era): Promise<{ row: PuzzleRow; entry: MapEntry }> {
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
      const view = await plannedOnLand(day, "modern", c, deps);
      await database
        .insert(puzzle)
        .values({ kind: "daily", mapId: day.mapId, year: day.year, viewLon: view.lon, viewLat: view.lat, dailyNumber: n })
        .onConflictDoNothing({ target: puzzle.dailyNumber, where: sql`kind = 'daily'` });
    } else {
      await ensureEraSchedule(era, n, { db: database, catalogue: c, rng: deps.rng, dataDir: dirOf(deps) });
      const [day] = await database
        .select()
        .from(eraDaily)
        .where(and(eq(eraDaily.era, era), eq(eraDaily.number, n)))
        .limit(1);
      if (!day) throw new Error("the schedule has no row for the day it was filled to");
      const view = await plannedOnLand(day, era, c, deps);
      await database
        .insert(puzzle)
        .values({ kind: "daily", era, mapId: day.mapId, year: day.year, viewLon: view.lon, viewLat: view.lat, eraDay: n })
        .onConflictDoNothing({ target: [puzzle.era, puzzle.eraDay] });
    }
    [row] = await database.select().from(puzzle).where(isDay).limit(1);
    if (!row) throw new Error("the daily puzzle was not stored");
  }
  return { row, entry: await liveEntry(row, deps) };
}

/** The first five-map day's number: the deps' own, else FIVE_MAP_FROM's; null when every day is one map. */
export const fiveMapFromOf = (deps: RoundDeps): number | null => (deps.fiveMapFrom === undefined ? fiveMapDay() : deps.fiveMapFrom);

/**
 * Whether day `n` of `era` is a five-map day: false, touching nothing, for a day before FIVE_MAP_FROM's or with it
 * unset; true once the day's five rounds are in its schedule (ensureDaySchedule writes them when they are not yet).
 */
function isFiveMapDay(era: Era, n: number, c: Catalogue, deps: RoundDeps): Promise<boolean> {
  return ensureDaySchedule(era, n, { db: databaseOf(deps), catalogue: c, rng: deps.rng, dataDir: dirOf(deps), from: fiveMapFromOf(deps) });
}

/**
 * Which five-map day a round is of: day `n` of an era's own daily (kind day_round), or of the All eras daily (kind
 * all_eras_round), whose rounds are each of their map's era. Every function of a five-map day below takes one.
 */
type DayKey = { kind: "day_round"; era: Era } | { kind: "all_eras_round" };

/** The All eras daily's key. */
const ALL_ERAS: DayKey = { kind: "all_eras_round" };

/** The key of the day a round is of, or null for a puzzle that is no round of a five-map day. */
function keyOfRow(row: PuzzleRow): DayKey | null {
  if (row.kind === "day_round") return { kind: "day_round", era: row.era };
  return row.kind === "all_eras_round" ? ALL_ERAS : null;
}

/** What dayOrder keys a player's order of the day with: the era, or "all" for the All eras daily. */
const orderKeyOf = (key: DayKey): Era | "all" => (key.kind === "day_round" ? key.era : "all");

/** The rounds of day `n` of `key`, as a condition on puzzle. */
function roundsOfDay(key: DayKey, n: number) {
  return key.kind === "day_round"
    ? and(eq(puzzle.kind, "day_round"), eq(puzzle.era, key.era), eq(puzzle.roundDay, n))
    : and(eq(puzzle.kind, "all_eras_round"), eq(puzzle.allErasDay, n));
}

/**
 * Round `k` of day `n` of `key`'s five-map daily, as its puzzle: made from its day_round row (or all_eras_round row, its
 * era the row's) on the first request (insert ... on conflict do nothing on the one-puzzle-a-round index, then read it,
 * so requests at once all get the same puzzle). The day's schedule must be stored already (isFiveMapDay, or
 * ensureAllErasDay).
 */
async function roundPuzzle(key: DayKey, n: number, k: number, deps: RoundDeps): Promise<PuzzleRow> {
  const database = databaseOf(deps);
  const isRound = and(roundsOfDay(key, n), eq(puzzle.roundNo, k));
  const [found] = await database.select().from(puzzle).where(isRound).limit(1);
  if (found) return found;
  if (key.kind === "day_round") {
    const { era } = key;
    const [planned] = await database
      .select()
      .from(dayRound)
      .where(and(eq(dayRound.era, era), eq(dayRound.number, n), eq(dayRound.roundNo, k)))
      .limit(1);
    if (!planned) throw new Error("the five-map schedule has no row for the round asked for");
    const { mapId, year } = planned;
    const view = await plannedOnLand(planned, era, catalogueFor(era, deps), deps);
    await database
      .insert(puzzle)
      .values({ kind: "day_round", era, mapId, year, viewLon: view.lon, viewLat: view.lat, roundDay: n, roundNo: k })
      .onConflictDoNothing({ target: [puzzle.era, puzzle.roundDay, puzzle.roundNo] });
  } else {
    const [planned] = await database
      .select()
      .from(allErasRound)
      .where(and(eq(allErasRound.number, n), eq(allErasRound.roundNo, k)))
      .limit(1);
    if (!planned) throw new Error("the All eras schedule has no row for the round asked for");
    const { era, mapId, year } = planned;
    const view = await plannedOnLand(planned, era, catalogueFor(era, deps), deps);
    await database
      .insert(puzzle)
      .values({ kind: "all_eras_round", era, mapId, year, viewLon: view.lon, viewLat: view.lat, allErasDay: n, roundNo: k })
      .onConflictDoNothing({ target: [puzzle.allErasDay, puzzle.roundNo] });
  }
  const [row] = await database.select().from(puzzle).where(isRound).limit(1);
  if (!row) throw new Error("the round's puzzle was not stored");
  return row;
}

/**
 * A round's number on its day or in its set; a round of a five-map day always has one (puzzle_day_round_shape_check,
 * puzzle_all_eras_shape_check), and so does a round of a random set (puzzle_set_shape_check).
 */
function roundOf(row: PuzzleRow): number {
  if (row.roundNo === null) throw new Error("a round of a five-map day or a random set has no round number");
  return row.roundNo;
}

/**
 * A round as the page gets it before its guess: field by field, never the row. `round` is its number in its set, or on
 * a five-map day the place given: its place in this player's order.
 */
export const dayRoundOf = (row: PuzzleRow, round = roundOf(row)): DayRound => ({ round, puzzleId: row.id, view: { lon: row.viewLon, lat: row.viewLat } });

/**
 * A round of a random set as the page gets it: dayRoundOf, and in an All eras set (`setEra` "all") its own era and that
 * era's range, as an All eras day's round has (dayRoundIn).
 */
export function setRoundOf(row: PuzzleRow, setEra: Daily, deps: RoundDeps): DayRound {
  const view = dayRoundOf(row);
  return setEra === "all" ? { ...view, era: row.era, range: rangeOf(catalogueFor(row.era, deps)) } : view;
}

/** The era of random set `setId`, as it was made: an era, or "all"; null when there is no such set. */
async function setEraOf(setId: string, deps: RoundDeps): Promise<Daily | null> {
  const [set] = await databaseOf(deps).select({ era: randomSet.era }).from(randomSet).where(eq(randomSet.id, setId)).limit(1);
  return set?.era ?? null;
}

/** A round of a five-map day as the page gets it: dayRoundOf, and on an All eras day its own era and that era's range. */
function dayRoundIn(row: PuzzleRow, round: number, deps: RoundDeps): DayRound {
  const view = dayRoundOf(row, round);
  return row.kind === "all_eras_round" ? { ...view, era: row.era, range: rangeOf(catalogueFor(row.era, deps)) } : view;
}

/** This player's rounds of a five-map day with their results, as they played them, and their order of the day. */
type DayOrder = { played: { puzzle: PuzzleRow; result: ResultRow }[]; order: number[] };

/**
 * This player's order of five-map day `n` of `key`, as the day's common round numbers (1 to 5): the rounds they have a
 * result on first, in the order they were played (by when, then by their permutation), then the rest in their
 * permutation (dayOrder). A player who plays the day here has played a start of their permutation, so this is the
 * permutation itself. One who was part-way through the day when the order per player came in (or whose order changed
 * with the secret, or whose results moved to an account) keeps the rounds they played where they are, and plays the
 * rest in their permutation: the next round is always the first unplayed one of the permutation.
 */
async function orderOfDay(playerId: string, key: DayKey, n: number, deps: RoundDeps): Promise<DayOrder> {
  const rows = await databaseOf(deps)
    .select({ puzzle, result })
    .from(result)
    .innerJoin(puzzle, eq(result.puzzleId, puzzle.id))
    .where(and(eq(result.playerId, playerId), roundsOfDay(key, n)));
  const shuffled = dayOrder(orderKeyOf(key), n, playerId, deps.secret ?? playerSecret());
  const at = (r: { puzzle: PuzzleRow }) => shuffled.indexOf(roundOf(r.puzzle));
  const played = rows.sort((a, b) => a.result.createdAt.getTime() - b.result.createdAt.getTime() || at(a) - at(b));
  const done = new Set(played.map((r) => roundOf(r.puzzle)));
  return { played, order: [...played.map((r) => roundOf(r.puzzle)), ...shuffled.filter((k) => !done.has(k))] };
}

/** The player's map numbers (places in their order, 1 to 5) in the day's common order: DayView's `common`. */
const commonOf = (order: number[]): number[] => Array.from({ length: DAY_MAPS }, (_, i) => order.indexOf(i + 1) + 1);

/**
 * The round to play next in this player's order, with its place in it: its puzzle made if it is not yet, and checked
 * to be still playable (puzzle_retired when its map is gone). Null once all five are played.
 */
async function nextOfDay(key: DayKey, n: number, { played, order }: DayOrder, deps: RoundDeps): Promise<DayRound | null> {
  if (played.length >= DAY_MAPS) return null;
  const row = await roundPuzzle(key, n, order[played.length], deps);
  await liveEntry(row, deps);
  return dayRoundIn(row, played.length + 1, deps);
}

/**
 * This player's progress through five-map day `n` of `key`, in their own order (orderOfDay): the rounds they have
 * guessed with their results, numbered by their place in it; the next round, or null once all five are guessed; and,
 * once they are, the day's score and `common`.
 */
async function progressOf(playerId: string, key: DayKey, n: number, deps: RoundDeps): Promise<Pick<DayView, "played" | "next" | "score" | "common">> {
  const day = await orderOfDay(playerId, key, n, deps);
  const played: PlayedRound[] = [];
  for (const [i, { puzzle: row, result: stored }] of day.played.entries()) {
    played.push({ ...dayRoundIn(row, i + 1, deps), result: resultOf(stored, await liveEntry(row, deps)) });
  }
  const next = await nextOfDay(key, n, day, deps);
  if (next !== null) return { played, next, score: null, common: null };
  return { played, next: null, score: dayScore(played.map((p) => p.result.score)), common: commonOf(day.order) };
}

/**
 * This player's day of `era`'s daily (the modern one unless named) for their local date: on a five-map day, the rounds
 * they have guessed with their results and the next round, so a reload or a later visit opens on the next unplayed
 * map; on a one-map day, the day's daily puzzle as its one round. Only the next round's id is ever sent: a later
 * round's leaves the server once the guess before it is stored. Checked as getDaily is: bad_date for a date the daily
 * does not take, not_found for an era the data does not hold, puzzle_retired when a round's map is gone.
 */
export async function getDay(playerId: string, localDate: string, deps: RoundDeps = {}, era: Era = "modern"): Promise<DayView> {
  const n = dayNumber(localDate, deps);
  const c = askedFor(era, deps);
  const base = { era, number: n, range: rangeOf(c), eras: erasOf(deps) };
  if (await isFiveMapDay(era, n, c, deps)) return { ...base, maps: 5, ...(await progressOf(playerId, { kind: "day_round", era }, n, deps)) };
  const { row, entry } = await oneMapDaily(n, c, deps, era);
  const stored = await storedResult(playerId, row.id, deps);
  const round: DayRound = { round: 1, puzzleId: row.id, view: { lon: row.viewLon, lat: row.viewLat } };
  if (!stored) return { ...base, maps: 1, played: [], next: round, score: null, common: null };
  const played = { ...round, result: resultOf(stored, entry) };
  return { ...base, maps: 1, played: [played], next: null, score: played.result.score, common: null };
}

/** The catalogue of every era the data holds, the modern one first. */
export function heldCatalogues(deps: RoundDeps): Catalogue[] {
  return ERAS.flatMap((era) => {
    const c = eraCatalogue(era, deps);
    return c ? [c] : [];
  });
}

/** Whether the data holds the eras the All eras daily needs: two at least (docs/all-eras-daily.md, section 8). */
export const allErasHeld = (deps: RoundDeps): boolean => heldCatalogues(deps).length >= 2;

/**
 * This player's All eras day (docs/all-eras-daily.md) for their local date: as a five-map day of getDay, always five
 * maps, each round naming its own era and range. The day is drawn and stored on its first request (ensureAllErasDay),
 * after each era's own day. Checked as getDay is: bad_date for a date the daily does not take, not_found while the data
 * holds fewer than two eras, puzzle_retired when a round's map (or its era) is gone.
 */
export async function getAllErasDay(playerId: string, localDate: string, deps: RoundDeps = {}): Promise<AllErasDayView> {
  const n = dayNumber(localDate, deps);
  const catalogues = heldCatalogues(deps);
  if (catalogues.length < 2) throw new ApiError("not_found");
  await ensureAllErasDay(n, { db: databaseOf(deps), catalogues, rng: deps.rng, dataDir: dirOf(deps), from: fiveMapFromOf(deps) });
  const ranges = catalogues.map(rangeOf);
  const range = { min: Math.min(...ranges.map((r) => r.min)), max: Math.max(...ranges.map((r) => r.max)) };
  const progress = await progressOf(playerId, ALL_ERAS, n, deps);
  // every round of an All eras day names its era and range (dayRoundIn)
  return { era: "all", number: n, maps: 5, range, eras: erasOf(deps), ...(progress as Pick<AllErasDayView, "played" | "next" | "score" | "common">) };
}

/**
 * A new random puzzle of `era` (the modern one unless named) for the player: a map id picked evenly from the era's
 * distinct ids, a year picked from its spans (pickYear), a starting view on land of its map (src/server/start-view.ts;
 * for an older era, near the largest polity of its map). It records the player it was made for; its id is the key to it.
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
  const view = await landViewOf(mapId, era, rng, dirOf(deps));
  const [row] = await databaseOf(deps)
    .insert(puzzle)
    .values({ kind: "random", era, mapId, year, viewLon: view.lon, viewLat: view.lat, playerId })
    .returning();
  // the row just inserted, as a random one
  return viewOf({ ...row, kind: "random" }, deps, null);
}

/**
 * Who asks for a puzzle's map or names: the request's existing player, or null when it has none (findPlayer in
 * identity.ts, which makes no player). Asked only for a round of a five-map day.
 */
export type Viewer = () => Promise<string | null>;

/**
 * Throws not_found, as for an unknown id, unless the viewer may see this puzzle's map and names. A one-map daily, a
 * random round and a round of a random set: anyone holding the id, as before. A round of a five-map day: only a player
 * who already exists and for whom it is their next round or one they have played (orderOfDay). Each player's first map
 * is a different one of the day's five, so without this, new players (or ids passed around) would give every map of
 * the day before a guess, to be sorted in time by their borders (docs/five-map-daily.md, "Order per player"). A round
 * of an All eras day: the same, in the player's order of that day (docs/all-eras-daily.md). Any other kind
 * (SERVED_KINDS): nobody, whatever the viewer.
 */
async function mayView(row: PuzzleRow, deps: RoundDeps, viewer: Viewer | null): Promise<void> {
  served(row);
  const key = keyOfRow(row);
  if (key === null) return;
  const me = viewer ? await viewer() : null;
  if (me === null) throw new ApiError("not_found");
  const { played, order } = await orderOfDay(me, key, dayOf(row) ?? 0, deps);
  if (played.some((p) => p.puzzle.id === row.id)) return;
  if (played.length < DAY_MAPS && order[played.length] === roundOf(row)) return;
  throw new ApiError("not_found");
}

/**
 * The puzzle's play file, exactly as built. Anyone holding the id may have it, with no player, except a round of a
 * five-map day, which only its player may (mayView): `viewer` names them, and without one it is not_found.
 */
export async function getMap(puzzleId: string, deps: RoundDeps = {}, viewer: Viewer | null = null): Promise<Buffer> {
  const row = await findPuzzle(puzzleId, deps);
  await mayView(row, deps, viewer);
  const entry = await liveEntry(row, deps);
  const bytes = await playFile(entry.id, dirOf(deps), row.era);
  if (bytes === null) throw new ApiError("puzzle_retired");
  return bytes;
}

/** The puzzle's names, one per shape of the play file and in its order. Same rules as getMap. */
export async function getNames(puzzleId: string, deps: RoundDeps = {}, viewer: Viewer | null = null): Promise<Reveal> {
  const row = await findPuzzle(puzzleId, deps);
  await mayView(row, deps, viewer);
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
 * What a daily's results are counted under in its spread (spread-count.ts): a one-map daily's own puzzle id, or for a
 * round of a five-map day its era and day, so the cap per address holds for the day as a whole; for a round of an All
 * eras day, `all:<day>`, whatever its map's era.
 */
export function spreadSubject(row: Pick<PuzzleRow, "id" | "kind" | "era" | "roundDay" | "allErasDay">): string {
  if (row.kind === "day_round") return `day:${row.era}:${row.roundDay}`;
  return row.kind === "all_eras_round" ? `all:${row.allErasDay}` : row.id;
}

/**
 * The player's guess at a puzzle, scored and stored once. A first guess is stored with the player's local date and
 * the time taken; any later guess by the same player stores nothing. Either way the answer is the stored result, read
 * back from the database after the insert, so it is only ever sent once it is stored.
 *
 * On a daily, `localDate` must be that daily's own date (its schedule number is dayNumber(localDate)): an older or
 * newer daily is bad_date, as a date the daily does not take is for GET /api/daily. So a daily's result is always
 * stored under the date it is the daily of. The page sends the date it asked the daily for, so a round started before
 * the player's midnight and guessed after it still counts, for as long as the server takes that date. A round of a
 * five-map day is bound to its day's date the same way, so a day started before midnight can be finished after it and
 * counts for its own date.
 *
 * On a round of a five-map day, the guess is refused (bad_request), storing nothing, until this player has a result on
 * every round before it in their own order (orderOfDay); the answer then also holds the next round in that order
 * (`next`, null after the fifth), whose id is sent only now, and after the fifth `common`. A round of a random set is
 * refused the same way until the set's rounds before it are played, and is not_found for anyone but the set's player,
 * and for them too once a newer set of the set's own era has replaced the set (latestSet): an All eras set's is "all",
 * not its map's era.
 *
 * `spreadKeyOf` (spreadKey() in spread-count.ts, for this guess's address) is given when the guess may count in
 * today's spread: its browser sent its cookie back. On a one-map daily, or the player's first round of a five-map day
 * (whichever of the day's rounds their order starts with), the result then takes the key of its spreadSubject if fewer
 * than SPREAD_PER_ADDRESS results of the puzzle (on a five-map day, players of the day) already hold it, and is stored
 * without it otherwise; it is scored and answered the same either way. The count and the insert run under a lock for
 * that subject and key, so guesses from one address that arrive together still keep to the cap. The player's other
 * rounds of the day take the key their first round was stored with, so a change of address during the day changes
 * nothing. Without a key, or on a random puzzle, the result is stored without one.
 */
export async function guess(
  playerId: string,
  puzzleId: string,
  year: number,
  tookMs: number,
  localDate: string,
  deps: RoundDeps = {},
  spreadKeyOf: ((subject: string) => string) | null = null,
): Promise<GuessResult> {
  parseGuess({ puzzleId, year, tookMs, localDate }, deps);
  const row = await findPuzzle(puzzleId, deps);
  // a kind this code does not serve takes no guess, from anyone (SERVED_KINDS)
  served(row);
  // a round of a random set is its player's alone: to anyone else it is not there
  const inSet = row.kind === "random" && row.setId !== null;
  if (inSet && (row.playerId !== playerId || (await latestSet(playerId, (await setEraOf(row.setId!, deps)) ?? row.era, deps)) !== row.setId)) {
    throw new ApiError("not_found");
  }
  if (row.kind !== "random" && dayNumber(localDate, deps) !== dayOf(row)) throw new ApiError("bad_date");
  const entry = await liveEntry(row, deps);
  // the year must be in the puzzle's own era; parseGuess took any era's
  const range = rangeOf(catalogueFor(row.era, deps));
  if (year < range.min || year > range.max) throw new ApiError("bad_request");
  const distance = distanceOf(year, entry);
  const score = scoreOf(distance, range, row.era);
  const values = { playerId, puzzleId, guessYear: year, distance, score, localDate, tookMs };
  const database = databaseOf(deps);

  // A round of a five-map day (an era's, or the All eras daily's): the order rule in this player's order, and the key
  // of their first round of the day for the rounds after it. A round they have played already is let through, to
  // answer what is stored.
  const key = keyOfRow(row);
  const k = key ? roundOf(row) : 0;
  const day = dayOf(row) ?? 0;
  let firstOfDay = false;
  let copiedKey: string | null = null;
  if (key) {
    const { played, order } = await orderOfDay(playerId, key, day, deps);
    if (!played.some((p) => p.puzzle.id === row.id) && order.indexOf(k) !== played.length) throw new ApiError("bad_request");
    firstOfDay = played.length === 0;
    copiedKey = played[0]?.result.spreadKey ?? null;
  }
  // A round of a random set: the same order rule, over the set's rounds before it.
  const s = inSet ? roundOf(row) : 0;
  if (s > 1) {
    const [{ done }] = await database
      .select({ done: sql<number>`count(*)`.mapWith(Number) })
      .from(result)
      .innerJoin(puzzle, eq(result.puzzleId, puzzle.id))
      .where(and(eq(result.playerId, playerId), eq(puzzle.setId, row.setId ?? ""), lt(puzzle.roundNo, s)));
    if (done < s - 1) throw new ApiError("bad_request");
  }

  if (k > 0 && !firstOfDay) {
    await database.insert(result).values({ ...values, spreadKey: copiedKey }).onConflictDoNothing({ target: [result.playerId, result.puzzleId] });
  } else if (spreadKeyOf !== null && row.kind !== "random") {
    const subject = spreadSubject(row);
    const spreadKey = spreadKeyOf(subject);
    await database.transaction(
      async (tx) => {
        // Held until this transaction ends. A lock per subject (a one-map daily's puzzle, a five-map day) and key:
        // other addresses and other days do not wait.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`spread:${subject}:${spreadKey}`}, 0))`);
        // A one-map daily: its results that hold the key. A five-map day: the players whose results of the day hold it
        // (each carries one key on all their rounds, set on whichever round they played first).
        const [{ taken }] = key
          ? await tx
              .select({ taken: sql<number>`count(distinct ${result.playerId})`.mapWith(Number) })
              .from(result)
              .innerJoin(puzzle, eq(result.puzzleId, puzzle.id))
              .where(and(roundsOfDay(key, day), eq(result.spreadKey, spreadKey)))
          : await tx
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
  const answer = resultOf(stored, entry);
  if (s > 0) return { ...answer, next: await nextInSet(row, s, deps) };
  if (!key) return answer;
  // the next round in this player's order, its id sent only now that this round's result is stored, and checked to be
  // still playable as GET /api/day checks it (puzzle_retired when its map is gone)
  const after = await orderOfDay(playerId, key, day, deps);
  const next = await nextOfDay(key, day, after, deps);
  return next !== null ? { ...answer, next } : { ...answer, next: null, common: commonOf(after.order) };
}

/**
 * The id of the player's latest random set of `era` ("all" for All eras sets), the one open to play (a newer set replaces it), or null when they
 * have none. GET /api/random/set resumes it, and a guess on any other set's round is not_found.
 */
export async function latestSet(playerId: string, era: Daily, deps: RoundDeps): Promise<string | null> {
  const [latest] = await databaseOf(deps)
    .select({ id: randomSet.id })
    .from(randomSet)
    .where(and(eq(randomSet.playerId, playerId), eq(randomSet.era, era)))
    .orderBy(desc(randomSet.createdAt), desc(randomSet.id))
    .limit(1);
  return latest?.id ?? null;
}

/**
 * The round after round `s` of a random set, checked to be still playable (puzzle_retired when its map is gone), or
 * null after the last. All of a set's rounds are written with it (newRandomSet), so it is read, never made.
 */
export async function nextInSet(row: Pick<PuzzleRow, "setId">, s: number, deps: RoundDeps): Promise<DayRound | null> {
  if (s >= DAY_MAPS || row.setId === null) return null;
  const [next] = await databaseOf(deps)
    .select({ puzzle, era: randomSet.era })
    .from(puzzle)
    .innerJoin(randomSet, eq(randomSet.id, puzzle.setId))
    .where(and(eq(puzzle.setId, row.setId), eq(puzzle.roundNo, s + 1)))
    .limit(1);
  if (!next) return null;
  await liveEntry(next.puzzle, deps);
  return setRoundOf(next.puzzle, next.era, deps);
}
