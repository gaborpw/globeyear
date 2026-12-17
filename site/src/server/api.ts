// The game API's request handlers, one per route. Each route file in src/app/api/ only hands its request here. They
// live outside the route files because a route file may export only its HTTP methods and Next.js's settings, and
// the database tests (test/db/api.db.test.ts) call these with their own database, catalogue, clock, cookie store and
// rate limiter.
//
// A signed-in guess is stored inside whileSignedIn (src/server/session.ts), so a sign-out cannot let it land after.
//
// Each handler, in order: the checks that need nothing (a POST's content type and Origin), the per-address rate
// limit, reading and checking the input, then the player (which may make a player row and sets the cookie), the
// per-player rate limit, and the round itself. So a refused request makes no player and stores nothing. Every answer,
// errors included, has Cache-Control: private, no-store, and every error has the one shape of src/server/errors.ts.
//
// Rate limits (src/server/ratelimit.ts), per player and, five times as many, per address (Peter, 10 December 2026, so
// a classroom on one network can play together):
// - guesses (POST /api/guess): 30 a minute per player, 150 per address;
// - new puzzles: 60 a minute per player, 300 per address, counting POST /api/random, GET /api/daily, GET /api/day,
//   GET /api/stats, GET /api/puzzle/{id}/spread, and POST and GET /api/random/set together. A new random set writes
//   five puzzles, so it counts five (SET_COST): 12 sets a minute per player, 60 per address. A daily request makes a
//   daily puzzle row only once a day, but with cookies blocked each one makes a player row, as /api/random does, and
//   so does a stats or spread request.
// A five-map day (docs/five-map-daily.md) stays well inside a player's: five guesses a day per era (the order rule and
// one result per round keep it at exactly five), at most 20 a day over the four eras and 25 with the All eras daily,
// and per map one day call plus a map and names fetch. An address's limits let a class of 30 each make a day's five
// guesses in the same minute.
// The map and names of a puzzle make nothing and need no player, but each request reads files (or, for an unknown id,
// writes a log line), so each route is counted per address only: 600 a minute (PUZZLE_FILE_ADDRESS_LIMIT), unknown
// ids too.
// A referral count (POST /api/ref) makes nothing but one day's total and needs no player: it is counted per address
// only, 10 a minute (REF_ADDRESS_LIMIT), and reads and sets no cookie (src/server/referral.ts).
// A known gap: a request is charged to its address (countAddress) before its player's own limit is checked (player()),
// so a request the player's limit refuses has still used one of the address's. One pupil who sends 150 guesses in a
// minute gets 30 through, and the 120 refused still spend the address's 150, so the class gets too_many for the rest
// of that minute. The order is on purpose (a request refused for its address must make no player), and the address's
// old 30 had the same gap.
import "server-only";
import { z } from "zod";
import { isLocalDate } from "../game/dates";
import { ERAS } from "../game/eras";
import type { Daily, Era } from "../game/eras";
import { REF_TAG } from "../lib/referral";
import { findPlayer, getPlayer } from "./identity";
import type { RequestPlayer } from "./identity";
import type { CookieJar } from "./player";
import { playerSecret } from "./env";
import { ApiError, NO_STORE, answerError } from "./errors";
import { checkPost, clientIp, json, parseJson, readBody } from "./http";
import {
  GUESS_ADDRESS_LIMIT,
  GUESS_PLAYER_LIMIT,
  PUZZLE_ADDRESS_LIMIT,
  PUZZLE_FILE_ADDRESS_LIMIT,
  PUZZLE_PLAYER_LIMIT,
  REF_ADDRESS_LIMIT,
  SET_COST,
  limit,
} from "./ratelimit";
import { getRandomSet, newRandomSet, setsOn } from "./random-set";
import { countReferral } from "./referral";
import type { Limiter, RateLimit } from "./ratelimit";
import { PUZZLE_ID, allErasHeld, dayNumber, erasOf, getAllErasDay, getDaily, getDay, getMap, getNames, guess, newRandom, parseGuess } from "./rounds";
import type { RoundDeps } from "./rounds";
import { getSpread } from "./spread";
import { spreadKey } from "./spread-count";
import { getStats } from "./stats";
import { SignedOutError, whileSignedIn } from "./session";

/** What the handlers work with: the rounds' own, the player's cookie store and secret, and the rate limiter. */
export type ApiDeps = RoundDeps & { cookies?: CookieJar; secret?: string; limiter?: Pick<Limiter, "limit"> };

/** Each bucket's limit per address. */
const ADDRESS_LIMITS = {
  guess: GUESS_ADDRESS_LIMIT,
  puzzle: PUZZLE_ADDRESS_LIMIT,
  map: PUZZLE_FILE_ADDRESS_LIMIT,
  names: PUZZLE_FILE_ADDRESS_LIMIT,
  ref: REF_ADDRESS_LIMIT,
} satisfies Record<string, RateLimit>;

/** Each bucket's limit per player: only the buckets whose requests have a player (the map and names have none). */
const PLAYER_LIMITS = { guess: GUESS_PLAYER_LIMIT, puzzle: PUZZLE_PLAYER_LIMIT } satisfies Record<string, RateLimit>;

type Bucket = keyof typeof ADDRESS_LIMITS;
type PlayerBucket = keyof typeof PLAYER_LIMITS;

/** Counts one call under `key` as `cost` calls, and refuses it (too_many) past `max` in the window. */
function charge(deps: ApiDeps, key: string, { max, windowMs }: RateLimit, cost: number): void {
  if (!(deps.limiter ?? { limit }).limit(key, max, windowMs, undefined, cost)) throw new ApiError("too_many");
}

/**
 * Counts one call against `bucket` for this client address, under the bucket's limit per address, as `cost` calls (1
 * unless given), and refuses it (too_many) past the limit.
 */
function countAddress(deps: ApiDeps, bucket: Bucket, address: string, cost = 1): void {
  charge(deps, `${bucket}:ip:${address}`, ADDRESS_LIMITS[bucket], cost);
}

/**
 * The player making this request (src/server/identity.ts: the signed-in account's player, else the anonymous one, made
 * if new, the cookie set either way), then counted against `bucket` under its limit per player, as `cost` calls.
 * `isNew` is true when the browser sent no cookie that reads back to a player.
 */
async function player(deps: ApiDeps, bucket: PlayerBucket, cost = 1): Promise<RequestPlayer> {
  const found = await getPlayer({ db: deps.db, secret: deps.secret, cookies: deps.cookies, now: deps.now });
  charge(deps, `${bucket}:player:${found.id}`, PLAYER_LIMITS[bucket], cost);
  return found;
}

/**
 * The query of a GET that takes the player's local date (the daily's and the stats'): exactly one `date`, a real
 * YYYY-MM-DD. Any other key is left alone, as before: nothing else in the address is read.
 */
const DATE_QUERY = z.object({ date: z.array(z.string().refine(isLocalDate)).length(1) });

/**
 * The one `date` of a GET's address, parsed with DATE_QUERY and then checked as the daily's (dayNumber): missing,
 * given twice, or not a date the daily takes is bad_date. Reads no database, so it runs before a player is made.
 */
function localDateOf(request: Request, deps: ApiDeps): string {
  const query = DATE_QUERY.safeParse({ date: new URL(request.url).searchParams.getAll("date") });
  if (!query.success) throw new ApiError("bad_date");
  const [date] = query.data.date;
  dayNumber(date, deps);
  return date;
}

/** The `era` a GET's address or a POST's body may name: one of the four, or none for the modern one. */
const ERA = z.enum(ERAS);

/**
 * The one `era` of a GET's address, or "modern" when it names none. Given twice, or not one of the eras, is
 * bad_request. Reads no database, so it runs before a player is made.
 */
function eraOf(request: Request): Era {
  const given = new URL(request.url).searchParams.getAll("era");
  if (given.length === 0) return "modern";
  const era = ERA.safeParse(given[0]);
  if (given.length > 1 || !era.success) throw new ApiError("bad_request");
  return era.data;
}

/** `era` itself when the data holds it, else not_found. Reads no database, so it runs before a player is made. */
function held(era: Era, deps: ApiDeps): Era {
  if (!erasOf(deps).some((e) => e.era === era)) throw new ApiError("not_found");
  return era;
}

/** The `era` of GET /api/day and GET /api/stats: one of the four, or "all" for the All eras daily (docs/all-eras-daily.md). */
const DAILY = z.enum([...ERAS, "all"]);

/**
 * The one daily a GET's address names in `era`: an era, "all" for the All eras daily, or the modern one when it names
 * none. Given twice, or anything else, is bad_request. Reads no database, so it runs before a player is made.
 */
function dailyOf(request: Request): Era | "all" {
  const given = new URL(request.url).searchParams.getAll("era");
  if (given.length === 0) return "modern";
  const daily = DAILY.safeParse(given[0]);
  if (given.length > 1 || !daily.success) throw new ApiError("bad_request");
  return daily.data;
}

/**
 * GET /api/daily?date=YYYY-MM-DD[&era=<era>]: the daily puzzle of the era (the modern one unless named) for the
 * player's local date, as a PuzzleView. not_found for an era the data does not hold.
 */
export async function dailyGet(request: Request, deps: ApiDeps = {}): Promise<Response> {
  try {
    countAddress(deps, "puzzle", clientIp(request.headers));
    const date = localDateOf(request, deps);
    const era = held(eraOf(request), deps);
    const { id: me } = await player(deps, "puzzle");
    return json(await getDaily(me, date, deps, era));
  } catch (e) {
    return answerError(e, "GET /api/daily");
  }
}

/**
 * GET /api/day?date=YYYY-MM-DD[&era=<era>]: this player's day of the era's daily (the modern one unless named) for
 * their local date, as a DayView (getDay in rounds.ts): the rounds played with their results and the next round, on a
 * five-map day or, before FIVE_MAP_FROM, a one-map one. not_found for an era the data does not hold. With `era=all`,
 * the All eras daily's day (getAllErasDay, an AllErasDayView: five maps, each round with its own era and range),
 * not_found while the data holds fewer than two eras. Counted with the new puzzles, as the daily is.
 */
export async function dayGet(request: Request, deps: ApiDeps = {}): Promise<Response> {
  try {
    countAddress(deps, "puzzle", clientIp(request.headers));
    const date = localDateOf(request, deps);
    const daily = dailyOf(request);
    if (daily === "all") {
      if (!allErasHeld(deps)) throw new ApiError("not_found");
      const { id: me } = await player(deps, "puzzle");
      return json(await getAllErasDay(me, date, deps));
    }
    const era = held(daily, deps);
    const { id: me } = await player(deps, "puzzle");
    return json(await getDay(me, date, deps, era));
  } catch (e) {
    return answerError(e, "GET /api/day");
  }
}

/**
 * GET /api/stats?date=YYYY-MM-DD[&era=<era>]: this player's stats in that era (src/server/stats.ts; the modern one
 * unless named; `era=all` for the All eras daily's own), with today as the player's local date.
 * The player is the cookie's and nobody else's: nothing in the address names one. Counted with the new puzzles, since
 * with cookies blocked it makes a player row as they do.
 */
export async function statsGet(request: Request, deps: ApiDeps = {}): Promise<Response> {
  try {
    countAddress(deps, "puzzle", clientIp(request.headers));
    const date = localDateOf(request, deps);
    const era = dailyOf(request);
    const { id: me } = await player(deps, "puzzle");
    return json(await getStats(me, date, deps, era));
  } catch (e) {
    return answerError(e, "GET /api/stats");
  }
}

/**
 * GET /api/puzzle/{id}/spread: how everyone scored on this daily and the share of them this player beat
 * (src/server/spread.ts). Only for the cookie's player, once their own result is stored: before that, and for a
 * random puzzle, not_found. Counted with the new puzzles and the stats, since it too may make a player row.
 */
export async function spreadGet(request: Request, puzzleId: string, deps: ApiDeps = {}): Promise<Response> {
  try {
    countAddress(deps, "puzzle", clientIp(request.headers));
    // checked before a player is made, as a bad date is for the stats
    if (!PUZZLE_ID.test(puzzleId)) throw new ApiError("not_found");
    const { id: me } = await player(deps, "puzzle");
    return json(await getSpread(me, puzzleId, deps));
  } catch (e) {
    return answerError(e, "GET /api/puzzle/[id]/spread");
  }
}

/** A random puzzle's body: nothing, or the era (the modern one unless named), and no other key. */
const RANDOM_BODY = z.strictObject({ era: ERA.optional() });

/** A random set's body: as a random puzzle's, or the era "all" for an All eras set (docs/all-eras-daily.md, section 7). */
const SET_BODY = z.strictObject({ era: DAILY.optional() });

/**
 * The `era` of GET /api/random/set: one of the four, or "all" for All eras sets; the modern one when it names none.
 * Given twice, or not one of these, is bad_request. Reads no database.
 */
function setEraFrom(request: Request): Daily {
  const given = new URL(request.url).searchParams.getAll("era");
  if (given.length === 0) return "modern";
  const era = DAILY.safeParse(given[0]);
  if (given.length > 1 || !era.success) throw new ApiError("bad_request");
  return era.data;
}

/** A set's era when the data holds it ("all": two eras at least, as the All eras daily), else not_found. Reads no database. */
function heldSet(era: Daily, deps: ApiDeps): Daily {
  if (era === "all") {
    if (!allErasHeld(deps)) throw new ApiError("not_found");
    return era;
  }
  return held(era, deps);
}

/**
 * POST /api/random, with no body, `{}` or `{ "era": "<era>" }`: a new random puzzle of that era (the modern one unless
 * named) for this player, as a PuzzleView. not_found for an era the data does not hold.
 */
export async function randomPost(request: Request, deps: ApiDeps = {}): Promise<Response> {
  try {
    checkPost(request);
    countAddress(deps, "puzzle", clientIp(request.headers));
    const text = await readBody(request);
    const body = RANDOM_BODY.safeParse(text.trim() === "" ? {} : parseJson(text));
    if (!body.success) throw new ApiError("bad_request");
    const era = held(body.data.era ?? "modern", deps);
    const { id: me } = await player(deps, "puzzle");
    return json(await newRandom(me, deps, era));
  } catch (e) {
    return answerError(e, "POST /api/random");
  }
}

/**
 * POST /api/random/set, with no body, `{}` or `{ "era": "<era>" }`: a new random set of five maps of that era (the
 * modern one unless named; "all" for an All eras set, each map from one of the eras) for this player, as a SetView (src/server/random-set.ts) with round 1 as its next round. It
 * replaces any set of the era left open. Counted as five new puzzles, the puzzles it writes. not_found for an era the
 * data does not hold, and while sets are off (before FIVE_MAP_FROM's day), when random play is one map at a time.
 */
export async function randomSetPost(request: Request, deps: ApiDeps = {}): Promise<Response> {
  try {
    checkPost(request);
    // before the count: while sets are off there is nothing to make, so the refusal costs the address nothing
    if (!setsOn(deps)) throw new ApiError("not_found");
    countAddress(deps, "puzzle", clientIp(request.headers), SET_COST);
    const text = await readBody(request);
    const body = SET_BODY.safeParse(text.trim() === "" ? {} : parseJson(text));
    if (!body.success) throw new ApiError("bad_request");
    const era = heldSet(body.data.era ?? "modern", deps);
    const { id: me } = await player(deps, "puzzle", SET_COST);
    return json(await newRandomSet(me, deps, era));
  } catch (e) {
    return answerError(e, "POST /api/random/set");
  }
}

/**
 * GET /api/random/set[?era=<era>] ("all" for All eras sets): `{ maps, set }` (SetState in src/server/random-set.ts): `maps` 5 once sets are on,
 * with this player's unfinished set of the era to resume (its played rounds and the next), or null; `maps` 1 while
 * random play is one map at a time, and then no player is made. not_found for an era the data does not hold. Counted
 * with the new puzzles, once.
 */
export async function randomSetGet(request: Request, deps: ApiDeps = {}): Promise<Response> {
  try {
    countAddress(deps, "puzzle", clientIp(request.headers));
    const era = heldSet(setEraFrom(request), deps);
    if (!setsOn(deps)) return json({ maps: 1, set: null });
    const { id: me } = await player(deps, "puzzle");
    return json(await getRandomSet(me, deps, era));
  } catch (e) {
    return answerError(e, "GET /api/random/set");
  }
}

/**
 * The request's existing player for the map and names routes, asked only for a round of a five-map day (mayView in
 * rounds.ts). It never makes a player: a request whose cookie names none has no player, and gets not_found there.
 */
const viewerOf = (deps: ApiDeps) => () => findPlayer({ db: deps.db, secret: deps.secret, cookies: deps.cookies, now: deps.now });

/**
 * GET /api/puzzle/{id}/map: the puzzle's play file, exactly as built. A round of a five-map day answers only the
 * player whose next or played round it is; anyone else gets not_found, and so does a round of an All eras day. A
 * puzzle of a kind this code does not serve (SERVED_KINDS in rounds.ts) is not_found for everyone. Private, no-store, as every answer: a cache
 * between must never hand one player's round to another.
 */
export async function mapGet(request: Request, puzzleId: string, deps: ApiDeps = {}): Promise<Response> {
  try {
    countAddress(deps, "map", clientIp(request.headers));
    const bytes = await getMap(puzzleId, deps, viewerOf(deps));
    // The file's own bytes, not a copy. A Buffer from readFile is backed by a plain ArrayBuffer, never a shared one,
    // which is what TypeScript's Response wants to be told.
    return new Response(new Uint8Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength), {
      headers: { "Content-Type": "application/json", "Cache-Control": NO_STORE },
    });
  } catch (e) {
    return answerError(e, "GET /api/puzzle/[id]/map");
  }
}

/** GET /api/puzzle/{id}/names: `{ names }`, one per shape of the play file, in its order. Same rules as the map. */
export async function namesGet(request: Request, puzzleId: string, deps: ApiDeps = {}): Promise<Response> {
  try {
    countAddress(deps, "names", clientIp(request.headers));
    return json(await getNames(puzzleId, deps, viewerOf(deps)));
  } catch (e) {
    return answerError(e, "GET /api/puzzle/[id]/names");
  }
}

/**
 * POST /api/guess `{ puzzleId, year, tookMs, localDate }`: the stored result of this player's guess, a RoundResult; on
 * a round of a five-map day with the next round too (GuessResult in rounds.ts).
 * Only a guess whose browser sent its player cookie back may count in today's spread, under its address's key
 * (src/server/spread-count.ts); every guess is stored and scored the same.
 */
export async function guessPost(request: Request, deps: ApiDeps = {}): Promise<Response> {
  try {
    checkPost(request);
    const address = clientIp(request.headers);
    countAddress(deps, "guess", address);
    const input = parseGuess(parseJson(await readBody(request)), deps);
    const me = await player(deps, "guess");
    const keyOf = me.isNew ? null : (subject: string) => spreadKey(subject, address, deps.secret ?? playerSecret());
    const play = (d: ApiDeps) => guess(me.id, input.puzzleId, input.year, input.tookMs, input.localDate, d, keyOf);
    // A signed-in guess is stored while its session still holds (docs/sign-in-design.md, section 7): a sign-out that
    // came first refuses it, and one that comes while it is stored waits for it. An API error the guess answers with
    // (the next map retired, after the guess is stored) commits what was stored and is answered after, so a signed-in
    // guess is kept exactly as an anonymous one is; any other error rolls it back.
    if (me.sessionToken === null) return json(await play(deps));
    let answered: ApiError | null = null;
    try {
      const stored = await whileSignedIn(me.sessionToken, deps, async (tx) => {
        try {
          return await play({ ...deps, db: tx });
        } catch (e) {
          if (!(e instanceof ApiError)) throw e;
          answered = e;
          return null;
        }
      });
      if (answered !== null) throw answered;
      return json(stored);
    } catch (e) {
      throw e instanceof SignedOutError ? new ApiError("signed_out") : e;
    }
  } catch (e) {
    return answerError(e, "POST /api/guess");
  }
}

/** The body of POST /api/ref: exactly `{ "tag": "<tag>" }`, a tag as REF_TAG takes it. */
const REF_BODY = z.object({ tag: z.string().regex(REF_TAG) }).strict();

/**
 * POST /api/ref with `{ "tag": "<tag>" }`: adds one visit to the tag's total for today (src/server/referral.ts). Answers
 * 204 with no body, counted or not (a day past its cap of tags drops a new one), so the answer tells nothing. Reads no
 * cookie, sets none and makes no player, so the count cannot be tied to a player.
 */
export async function refPost(request: Request, deps: ApiDeps = {}): Promise<Response> {
  try {
    checkPost(request);
    countAddress(deps, "ref", clientIp(request.headers));
    const body = REF_BODY.safeParse(parseJson(await readBody(request)));
    if (!body.success) throw new ApiError("bad_request");
    await countReferral(body.data.tag, deps);
    return new Response(null, { status: 204, headers: { "Cache-Control": NO_STORE } });
  } catch (e) {
    return answerError(e, "POST /api/ref");
  }
}
