// Random sets (docs/five-map-daily.md, section 5, "Random sets"; Peter's answer C2): random play in sets of five maps
// of one era, played in order, scored as the five-map daily is (the mean of the five, rounded: dayScore). Server only:
// a set's puzzles hold their answer years and map ids, which leave the server only inside a RoundResult.
//
// - The switch: sets start with the five-map daily, once the server's UTC date reaches FIVE_MAP_FROM's day (setsOn).
//   Before that, or with sets off, GET /api/random/set says so (`maps` 1) and the page plays one random map as before
//   (POST /api/random, which stays as it is for old tabs and makes a single round: a one-map set in the stats).
// - Making one (newRandomSet): five places of the era drawn by pickSet (src/server/set-pick.ts), at least the era's gap
//   apart as a day of its daily is (dayGapOf: 8 places in the modern era since 10 December 2026, 5 in an older one),
//   each with a year from its spans (pickYear) and a starting view on land of its map (src/server/start-view.ts), as a
//   five-map day's rounds open on land.
//   The set's row and its five puzzles (kind random, naming the set in set_id and their place in round_no) are written
//   at once, in one transaction. Only round 1's id is answered.
// - Playing it: the guess (src/server/rounds.ts) keeps a set's rounds to its own player, in order, and answers the next
//   round's id with the guess before it.
// - Resuming it (getRandomSet): the player's latest set of the era, while it is unfinished: its played rounds with their
//   results and the next round. A newer set replaces it, and the replaced one is dropped: its rounds take no more
//   guesses, so it can never be finished and count. A finished set (or one whose map a data update took away) is not
//   answered: the page then starts a new one. An unfinished set never counts in the stats (src/server/stats.ts).
// - All eras sets (Peter, 16 December 2026, docs/all-eras-daily.md, section 7): a set whose era is "all", its five
//   rounds drawn as an All eras day's are (allErasDay in src/server/all-eras-day.ts, with no days around it), each round
//   a puzzle of its own map's era that the page is answered with its era and range, as on the All eras daily. The set's
//   own era, "all", is what a newer set replaces and what the guess's set check reads (latestSet).
import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { dailyNumber } from "../game/dates";
import type { Daily, Era } from "../game/eras";
import { allErasDay } from "./all-eras-day";
import type { Catalogue } from "./catalogue";
import { dayGapOf } from "./day-schedule";
import { puzzle, randomSet, result } from "./db/schema";
import { dailyEpoch } from "./env";
import { ApiError } from "./errors";
import { placesOf } from "./five-map-schedule";
import {
  askedFor,
  databaseOf,
  dirOf,
  erasOf,
  fiveMapFromOf,
  heldCatalogues,
  latestSet,
  liveEntry,
  rangeOf,
  resultOf,
  setRoundOf,
} from "./rounds";
import type { DayRound, EraRange, PlayedRound, RoundDeps } from "./rounds";
import { pickYear, secureRandom } from "./schedule";
import { pickSet } from "./set-pick";
import { landViewOf } from "./start-view";

/**
 * A random set as the page gets it: its era, the era's range and the eras the data holds (as a puzzle's), the rounds
 * this player has guessed, in order, with their results, and the next round. Only an unfinished set is ever answered,
 * so `next` is always a round. No later round's id is ever in it.
 */
export type SetView = {
  /** The set's era, or "all" for an All eras set, whose rounds each name their own era and range. */
  era: Daily;
  range: { min: number; max: number };
  eras: EraRange[];
  played: PlayedRound[];
  next: DayRound;
};

/**
 * What GET /api/random/set answers: `maps` 5 once sets are on, with the player's unfinished set of the era, if any (null
 * when there is none: the page starts one); `maps` 1 before the switch, when random play is one map at a time.
 */
export type SetState = { maps: 1 | 5; set: SetView | null };

/**
 * Whether random play is in sets of five: once the server's UTC date reaches the first five-map day (FIVE_MAP_FROM's,
 * or the deps' own), never while it is off. Reads no database.
 */
export function setsOn(deps: Pick<RoundDeps, "now" | "epoch" | "fiveMapFrom"> = {}): boolean {
  const from = fiveMapFromOf(deps);
  if (from === null) return false;
  const today = (deps.now ? deps.now() : new Date()).toISOString().slice(0, 10);
  const epoch = deps.epoch ?? dailyEpoch();
  // Both are YYYY-MM-DD dates, so comparing the text compares the days; before the epoch no day is numbered yet.
  if (today < epoch) return false;
  return dailyNumber(today, epoch) >= from;
}

/** A round of a set, as written: its puzzle row, without the set's id. */
type SetRound = Omit<typeof puzzle.$inferInsert, "setId">;

/**
 * The catalogues a set of `era` draws from: the era's own, or for "all" every era the data holds. not_found for an era
 * the data does not hold, and for "all" while it holds fewer than two eras (as the All eras daily is).
 */
function cataloguesOf(era: Daily, deps: RoundDeps): Catalogue[] {
  if (era !== "all") return [askedFor(era, deps)];
  const held = heldCatalogues(deps);
  if (held.length < 2) throw new ApiError("not_found");
  return held;
}

/** The years a set's guesses may name: its era's range, or for "all" from the first held era's first to the last's last. */
function rangeOfSet(catalogues: Catalogue[]): { min: number; max: number } {
  const ranges = catalogues.map(rangeOf);
  return { min: Math.min(...ranges.map((r) => r.min)), max: Math.max(...ranges.map((r) => r.max)) };
}

/**
 * The five rounds of an All eras set: allErasDay's draw with no days around it and no era dailies, so its eras and maps
 * keep an All eras day's rules inside the set (at most two maps of one era, no map twice, the eras' gaps), each with a
 * year from its spans and a starting view on land of its map.
 */
async function allErasRounds(playerId: string, catalogues: Catalogue[], deps: RoundDeps, rng: () => number): Promise<SetRound[]> {
  const held = catalogues.map((c) => ({ era: c.era, ...placesOf(c) })).filter((h) => h.places.length > 0);
  const picked = allErasDay(rng, { eras: held.map((h) => ({ era: h.era, ids: h.places.map((p) => p.id) })) });
  const rounds: SetRound[] = [];
  for (const [i, { era, place }] of picked.entries()) {
    const { id, entries } = held.find((h) => h.era === era)!.places[place];
    const year = pickYear(entries, rng);
    const view = await landViewOf(id, era, rng, dirOf(deps));
    rounds.push({ kind: "random", era, mapId: id, year, viewLon: view.lon, viewLat: view.lat, playerId, roundNo: i + 1 });
  }
  return rounds;
}

/**
 * A new random set of `era` ("all" for an All eras set) for the player: five rounds drawn by pickSet, or for "all" by
 * allErasRounds, all written at once with the set's row, in one transaction. Answers the set with round 1 as its next
 * round. not_found for an era the data does not hold, and for "all" while it holds fewer than two eras. Whether sets
 * are on is the caller's to check (setsOn).
 */
export async function newRandomSet(playerId: string, deps: RoundDeps = {}, era: Daily = "modern"): Promise<SetView> {
  const catalogues = cataloguesOf(era, deps);
  const rng = deps.rng ?? secureRandom;
  const rounds = era === "all" ? await allErasRounds(playerId, catalogues, deps, rng) : await eraRounds(playerId, catalogues[0], deps, rng);
  const first = await databaseOf(deps).transaction(async (tx) => {
    const [set] = await tx.insert(randomSet).values({ playerId, era }).returning({ id: randomSet.id });
    const rows = await tx
      .insert(puzzle)
      .values(rounds.map((r) => ({ ...r, setId: set.id })))
      .returning();
    const one = rows.find((r) => r.roundNo === 1);
    if (!one) throw new Error("the set's first round was not stored");
    return one;
  });
  await liveEntry(first, deps);
  return { era, range: rangeOfSet(catalogues), eras: erasOf(deps), played: [], next: setRoundOf(first, era, deps) };
}

/** The five rounds of a set of one era: five of its places drawn by pickSet, each with a year and a view on land. */
async function eraRounds(playerId: string, c: Catalogue, deps: RoundDeps, rng: () => number): Promise<SetRound[]> {
  const era: Era = c.era;
  const { places } = placesOf(c);
  // a modern place is a distinct map id; an older era's is a span, and a world that comes back is one map at two places
  const ids = era === "modern" ? undefined : places.map((p) => p.id);
  const picked = pickSet(places.length, rng, { ids, gap: dayGapOf(era) });
  const rounds: SetRound[] = [];
  for (const [i, place] of picked.entries()) {
    const { id, entries } = places[place];
    const year = pickYear(entries, rng);
    // on land of the map: anywhere on a modern one, near the largest polity on an older era's (src/server/start-view.ts)
    const view = await landViewOf(id, era, rng, dirOf(deps));
    rounds.push({ kind: "random", era, mapId: id, year, viewLon: view.lon, viewLat: view.lat, playerId, roundNo: i + 1 });
  }
  return rounds;
}

/**
 * The player's set of `era` ("all" for All eras sets) to resume, as GET /api/random/set answers it: `maps` 1 and no
 * set while sets are off; else `maps` 5 and their latest set of the era while it is unfinished (its played rounds and
 * the next), or null when it is finished or there is none. not_found for an era the data does not hold, and for "all"
 * while it holds fewer than two eras.
 */
export async function getRandomSet(playerId: string, deps: RoundDeps = {}, era: Daily = "modern"): Promise<SetState> {
  const catalogues = cataloguesOf(era, deps);
  if (!setsOn(deps)) return { maps: 1, set: null };
  const database = databaseOf(deps);
  const latest = await latestSet(playerId, era, deps);
  if (latest === null) return { maps: 5, set: null };

  const rows = await database
    .select({ puzzle, result })
    .from(puzzle)
    .leftJoin(result, and(eq(result.puzzleId, puzzle.id), eq(result.playerId, playerId)))
    .where(eq(puzzle.setId, latest))
    .orderBy(asc(puzzle.roundNo));
  const played: PlayedRound[] = [];
  let next: DayRound | null = null;
  try {
    for (const { puzzle: row, result: stored } of rows) {
      if (stored === null) {
        // the first round without a result is the next; the order rule leaves none after it with one
        next = setRoundOf(row, era, deps);
        await liveEntry(row, deps);
        break;
      }
      played.push({ ...setRoundOf(row, era, deps), result: resultOf(stored, await liveEntry(row, deps)) });
    }
  } catch (e) {
    // a set whose map a data update took away cannot be finished: the page starts a new one, as after a finished set
    if (e instanceof ApiError && e.code === "puzzle_retired") return { maps: 5, set: null };
    throw e;
  }
  if (next === null) return { maps: 5, set: null };
  return { maps: 5, set: { era, range: rangeOfSet(catalogues), eras: erasOf(deps), played, next } };
}
