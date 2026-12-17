// Rate limits for the game API, kept in this server process's memory: a fixed window per key ("guess:ip:<address>",
// "puzzle:player:<id>"), counting calls from the first call of the window until `windowMs` later.
//
// Each limit is counted per player and per address (a network address, as src/server/http.ts's clientIp reads it),
// and the two differ: an address may make five times a player's calls. Peter chose that on 10 December 2026, so a
// classroom, whose pupils all share one network address, can play together; a player's own limits stayed as they
// were. The sign-in routes' limits (src/server/auth-api.ts, src/server/login-code.ts) are their own and did not change.
// A known gap: src/server/api.ts charges the address before it checks the player, so a request the player's limit
// refuses still uses one of the address's calls. One pupil sending far past their own limit can spend the class's
// budget for the rest of the minute. The order is on purpose (a refused request makes no player); see api.ts.
//
// At most MAX_KEYS keys are kept. The keys are held in a Map, which keeps the order keys were added in, and a key is
// added again (at the end) each time its window starts, so the first key in the Map is always the one whose window
// started longest ago. When a new key would pass the cap, keys whose window is over are dropped from the front first,
// and if none is, the oldest key is dropped even though its window is still running: that key starts again from
// zero, which lets it through sooner but never refuses anyone wrongly. A call does a constant amount of work, apart
// from dropping expired keys, each of which is dropped once.
//
// The limits hold per server process. The site runs one process (Railway, one instance); a second instance would keep
// its own counts, so the real limit would be the sum. Restarting the server clears them.
import "server-only";

/**
 * The most keys kept at once. With cookies blocked every request that makes a player is a new player with a key of its
 * own, so one address can start up to 454 keys a minute: its 300 new puzzles and 150 guesses, and its four address
 * keys. 50,000 then takes about 110 addresses at full speed to fill, as 10,000 did (106) when an address had 60 and 30;
 * past that the oldest window is dropped early (above), never a wrong refusal. 50,000 player keys with their windows
 * took about 10 MB of memory, measured in Node 24 (10,000 took about 2 MB).
 */
export const MAX_KEYS = 50_000;

/** A limit: at most `max` calls in a window of `windowMs`. */
export type RateLimit = { max: number; windowMs: number };

/** Guesses (POST /api/guess) per player: 30 a minute. */
export const GUESS_PLAYER_LIMIT: RateLimit = { max: 30, windowMs: 60_000 };

/** Guesses per address: 150 a minute, five times a player's. A class of 30 can each guess a five-map day's five. */
export const GUESS_ADDRESS_LIMIT: RateLimit = { max: 150, windowMs: 60_000 };

/**
 * New puzzles (POST /api/random and GET /api/daily, and the rest src/server/api.ts lists) per player: 60 a minute. A
 * random set (POST /api/random/set) writes five puzzles, so it counts five (SET_COST): 12 sets a minute.
 */
export const PUZZLE_PLAYER_LIMIT: RateLimit = { max: 60, windowMs: 60_000 };

/** New puzzles per address: 300 a minute, five times a player's, 60 sets. */
export const PUZZLE_ADDRESS_LIMIT: RateLimit = { max: 300, windowMs: 60_000 };

/** What a random set counts against the new puzzles' limits, a player's and an address's: its five puzzles. */
export const SET_COST = 5;

/**
 * A puzzle's map and its names (GET /api/puzzle/{id}/map and /names): 600 a minute each, per address. They need no
 * player, so they are counted by address only. A round fetches each once, after the daily or random request that the
 * address's 300 new puzzles a minute already count, so an address within that limit asks for at most 300 of each;
 * twice that leaves room for a "Try again", and is never the limit an address meets first. It was 120 until 10
 * December 2026, twice the 60 new puzzles an address had then, and grew five times with them.
 */
export const PUZZLE_FILE_ADDRESS_LIMIT: RateLimit = { max: 600, windowMs: 60_000 };

/**
 * Referral counts (POST /api/ref, src/server/referral.ts): 10 a minute per address. A page sends one only when it opens
 * with `?ref=` in its address, so a visitor sends one per shared link they open; 10 leaves room for a household or an
 * office following the same link, and keeps one client from running a tag's total up.
 */
export const REF_ADDRESS_LIMIT: RateLimit = { max: 10, windowMs: 60_000 };

/**
 * What the iPhone app asks at its start (GET /api/app): 300 a minute per address, so a class can open the app together.
 * Apart from the sign-in routes' 30 a minute (AUTH_LIMIT, src/server/auth-api.ts), which that class would use up.
 */
export const APP_ADDRESS_LIMIT: RateLimit = { max: 300, windowMs: 60_000 };

export type Limiter = {
  /**
   * True when this call is allowed: the calls of `key` so far in its window, plus this one's `cost` (1 unless given),
   * are at most `max`. Counts the call as `cost` calls; a refused call counts nothing.
   */
  limit(key: string, max: number, windowMs: number, now?: number, cost?: number): boolean;
  /** How many keys are kept now. */
  size(): number;
};

type Window = { endsAt: number; count: number };

/** A limiter of its own, keeping at most `maxKeys` keys. The site uses the one shared instance behind `limit`. */
export function createLimiter(maxKeys: number = MAX_KEYS): Limiter {
  if (!Number.isSafeInteger(maxKeys) || maxKeys < 1) throw new Error("a limiter must keep at least one key");
  const windows = new Map<string, Window>();

  /** Drops keys from the front (oldest window first) while their window is over, or while the Map is full. */
  function makeRoom(now: number): void {
    for (const [key, window] of windows) {
      if (window.endsAt <= now || windows.size >= maxKeys) windows.delete(key);
      else break;
    }
  }

  return {
    limit(key, max, windowMs, now = Date.now(), cost = 1) {
      if (!Number.isSafeInteger(max) || max < 1) throw new Error("max must be a whole number from 1");
      if (!Number.isSafeInteger(cost) || cost < 1) throw new Error("cost must be a whole number from 1");
      if (!(windowMs > 0)) throw new Error("windowMs must be more than zero");
      let window = windows.get(key);
      if (window === undefined || window.endsAt <= now) {
        windows.delete(key);
        makeRoom(now);
        window = { endsAt: now + windowMs, count: 0 };
        windows.set(key, window);
      }
      if (window.count + cost > max) return false;
      window.count += cost;
      return true;
    },
    size: () => windows.size,
  };
}

const shared = createLimiter();

/**
 * The site's limiter: true when this call of `key` is allowed, at most `max` in a window of `windowMs`, the call
 * counting as `cost` (1 unless given).
 */
export function limit(key: string, max: number, windowMs: number, now?: number, cost?: number): boolean {
  return shared.limit(key, max, windowMs, now, cost);
}
