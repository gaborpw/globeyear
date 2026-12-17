// The browser's side of the game API (src/server/api.ts; the README's "The game API"): one function per call the round
// makes, and the player's local date. Every failure becomes an ApiFailure carrying the API's error code, or null when
// the server could not be reached or did not answer in the API's shape, so the page only has to tell a retired puzzle
// from everything else.
//
// What goes out: a date in the daily's and the stats' addresses, the puzzle's random id in the map's, names' and
// spread's addresses, the guess in a POST body, and a shared link's source tag (sendRef). Never a map id: the page
// never has one. Every POST is application/json, as the API requires, with a body even when it has nothing to say
// (`{}`).
import type { PlayFile } from "../components/globe/draw";
import type { Daily, Era } from "../game/eras";
import type { Names } from "../components/globe/labels";
import type { SetState, SetView } from "../server/random-set";
import type { AllErasDayView, DayRound, DayView, EraRange, GuessResult, PlayedRound, PuzzleView, RoundResult } from "../server/rounds";
import type { Spread } from "../server/spread";
import type { Stats } from "../server/stats";
import { device } from "./device";
import { localDate } from "./local-date";

export { localDate };

export type { AllErasDayView, DayRound, DayView, EraRange, GuessResult, PlayedRound, PuzzleView, RoundResult, SetState, SetView, Spread, Stats };

/**
 * `&era=<era>` for an older era or the All eras daily (`all`), nothing for the modern one, whose addresses are as they
 * always were.
 */
const eraQuery = (era: Daily) => (era === "modern" ? "" : `&era=${encodeURIComponent(era)}`);

/**
 * What the page says when the API refuses a call as too many (too_many: past a player's 60 new puzzles a minute, say,
 * or an address's 300): the API's own sentence for it (MESSAGES in src/server/errors.ts, which test/nextRound.test.ts keeps it equal to).
 */
export const TOO_MANY = "Too many requests. Wait a minute and try again.";

/** A call that failed: `code` is the API's error code (`puzzle_retired`, `too_many`, ...), or null for no answer. */
export class ApiFailure extends Error {
  readonly code: string | null;

  constructor(code: string | null) {
    super(code ?? "no answer");
    this.name = "ApiFailure";
    this.code = code;
  }
}

/** The error code of an API error body (`{ error, code, requestId }`), or null for anything else. */
function codeOf(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const code = (body as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await device().send(path, init);
  } catch {
    throw new ApiFailure(null);
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // not JSON: a proxy's error page, or a connection cut half-way
  }
  if (!response.ok) throw new ApiFailure(codeOf(body));
  if (typeof body !== "object" || body === null) throw new ApiFailure(null);
  return body as T;
}

function post(body: unknown): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

/** GET /api/daily: the era's puzzle of the day for the player's local date, with their result if they have guessed it. */
export function getDaily(date: string, era: Era = "modern"): Promise<PuzzleView> {
  return call<PuzzleView>(`/api/daily?date=${encodeURIComponent(date)}${eraQuery(era)}`);
}

/**
 * GET /api/day: the player's day of the era's daily for their local date. On a five-map day (`maps` 5) the rounds
 * played with their results and the next round to play; on a one-map day (before FIVE_MAP_FROM, or with it unset) the
 * page plays the day through getDaily, as it always has. With `era` "all", the All eras daily's day: always five maps,
 * each round naming its own era and range (not_found while the data holds fewer than two eras).
 */
export async function getDay(date: string, era: Daily = "modern"): Promise<DayView | AllErasDayView> {
  const day = await call<DayView | AllErasDayView>(`/api/day?date=${encodeURIComponent(date)}${eraQuery(era)}`);
  // the page walks the rounds, so an answer in any other shape is no answer
  if ((day.maps !== 1 && day.maps !== 5) || !Array.isArray(day.played) || typeof day.number !== "number") throw new ApiFailure(null);
  if (day.maps === 5 && day.next === null && day.played.length === 0) throw new ApiFailure(null);
  // an All eras round names its era and range, which the slider takes: one without them is no answer
  if (day.era === "all" && [...day.played, ...(day.next ? [day.next] : [])].some((r) => typeof r.era !== "string" || typeof r.range !== "object")) {
    throw new ApiFailure(null);
  }
  return day;
}

/**
 * The day a daily opens on, and its date: the date the device names (on the site always the player's own; in the iPhone
 * app maybe yesterday's, while that day is part played). One the server no longer takes gives way to today's, and so
 * does one it does not have part played: finished on the site meanwhile, or another player's, after a sign-in or out.
 */
export async function getOpenDay(era: Daily): Promise<{ date: string; day: DayView | AllErasDayView }> {
  const date = device().startDate(era);
  const today = localDate();
  if (date !== today) {
    try {
      const day = await getDay(date, era);
      if (day.played.length > 0 && day.next !== null) return { date, day };
    } catch (e) {
      if (!(e instanceof ApiFailure) || e.code !== "bad_date") throw e;
    }
  }
  return { date: today, day: await getDay(today, era) };
}

/** POST /api/random: a new random puzzle of the era. */
export function newRandom(era: Era = "modern"): Promise<PuzzleView> {
  return call<PuzzleView>("/api/random", post(era === "modern" ? {} : { era }));
}

/** `?era=<era>` for an older era or "all", nothing for the modern one: the query of an address that takes no date. */
const eraOnly = (era: Daily) => (era === "modern" ? "" : `?era=${encodeURIComponent(era)}`);

/** A random set's answer, checked: the page walks its rounds, so an answer in any other shape is no answer. */
function checkedSet(set: SetView): SetView {
  if (!Array.isArray(set.played) || typeof set.next !== "object" || set.next === null || typeof set.next.puzzleId !== "string") {
    throw new ApiFailure(null);
  }
  return set;
}

/**
 * GET /api/random/set: whether random play is in sets of five (`maps` 5, once the server's date reaches FIVE_MAP_FROM)
 * and, if so, the player's unfinished set of the era to resume (null when there is none). With `maps` 1 the page plays
 * one random map at a time, through newRandom, as it always has.
 */
export async function getRandomSet(era: Daily = "modern"): Promise<SetState> {
  const state = await call<SetState>(`/api/random/set${eraOnly(era)}`);
  if (state.maps !== 1 && state.maps !== 5) throw new ApiFailure(null);
  return { maps: state.maps, set: state.set === null || state.maps === 1 ? null : checkedSet(state.set) };
}

/**
 * POST /api/random/set: a new random set of the era ("all" for an All eras set), in place of any left open, with round
 * 1 as its next round.
 */
export async function newRandomSet(era: Daily = "modern"): Promise<SetView> {
  return checkedSet(await call<SetView>("/api/random/set", post(era === "modern" ? {} : { era })));
}

/** The puzzle's map and its names, asked for together, so the globe can show both from its first frame. */
export async function getPuzzleMap(puzzleId: string): Promise<{ map: PlayFile; names: Names }> {
  const id = encodeURIComponent(puzzleId);
  const [map, named] = await Promise.all([call<PlayFile>(`/api/puzzle/${id}/map`), call<{ names: Names }>(`/api/puzzle/${id}/names`)]);
  if (!Array.isArray(named.names)) throw new ApiFailure(null);
  return { map, names: named.names };
}

/**
 * POST /api/guess: the stored result. A second guess at the same puzzle answers the first one's result. On a round of
 * a five-map day the answer also holds the next round (`next`, null after the fifth).
 */
export function sendGuess(guess: { puzzleId: string; year: number; tookMs: number; localDate: string }): Promise<GuessResult> {
  return call<GuessResult>("/api/guess", post(guess));
}

/** GET /api/stats: this browser's player's stats in the era, counted up to the player's local date. */
export async function getStats(date: string, era: Daily = "modern"): Promise<Stats> {
  const stats = await call<Stats>(`/api/stats?date=${encodeURIComponent(date)}${eraQuery(era)}`);
  // the sheet draws a bar per bucket, so an answer in any other shape is no answer
  if (typeof stats.daily !== "object" || stats.daily === null || typeof stats.random !== "object" || stats.random === null) {
    throw new ApiFailure(null);
  }
  if (!Array.isArray(stats.daily.buckets) || stats.daily.buckets.length !== 11) throw new ApiFailure(null);
  // and the calendar a day per entry
  if (!Array.isArray(stats.daily.days)) throw new ApiFailure(null);
  return stats;
}

/**
 * GET /api/puzzle/{id}/spread: how everyone scored on a daily this player has played. Asked for only once the
 * player's own guess is stored (the API answers not_found before that).
 */
export async function getSpread(puzzleId: string): Promise<Spread> {
  const spread = await call<Spread>(`/api/puzzle/${encodeURIComponent(puzzleId)}/spread`);
  // the reveal draws a bar per bucket, so an answer in any other shape is no answer
  if (typeof spread.players !== "number" || !Array.isArray(spread.buckets) || spread.buckets.length !== 11) {
    throw new ApiFailure(null);
  }
  return spread;
}

/**
 * POST /api/ref: one visit for a shared link's source tag (src/lib/referral.ts; the server's side is
 * src/server/referral.ts). Sent without cookies (credentials "omit"), so the count never reaches the server alongside
 * the player cookie, and with keepalive, so it still goes if the visitor leaves the page at once. It never fails: the
 * page does not wait for it, and nothing depends on whether it was counted.
 */
export async function sendRef(tag: string): Promise<void> {
  try {
    await fetch("/api/ref", { ...post({ tag }), cache: "no-store", credentials: "omit", keepalive: true });
  } catch {
    // not counted: the server could not be reached, which the visitor need not hear about
  }
}

