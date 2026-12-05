// Rate limits for the game API, kept in this server process's memory: a fixed window per key ("guess:ip:<address>",
// "puzzle:player:<id>"), counting calls from the first call of the window until `windowMs` later.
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

/** The most keys kept at once. */
export const MAX_KEYS = 10_000;

/** Guesses: 30 a minute, per player and per address. */
export const GUESS_LIMIT = { max: 30, windowMs: 60_000 };

/**
 * New puzzles (POST /api/random and GET /api/daily, and the rest src/server/api.ts lists): 60 a minute, per player and
 * per address. A random set (POST /api/random/set) writes five puzzles, so it counts five (SET_COST): 12 sets a minute.
 */
export const PUZZLE_LIMIT = { max: 60, windowMs: 60_000 };

/** What a random set counts against PUZZLE_LIMIT: its five puzzles. */
export const SET_COST = 5;

/**
 * A puzzle's map and its names (GET /api/puzzle/{id}/map and /names): 120 a minute each, per address. A round fetches
 * each once, after the daily or random request that the 60 a minute of PUZZLE_LIMIT already counts, so a client within
 * that limit asks for at most 60 of each; twice that leaves room for a "Try again" and for players sharing an address,
 * and is never the limit a player meets first. They need no player, so they are counted by address only.
 */
export const PUZZLE_FILE_LIMIT = { max: 120, windowMs: 60_000 };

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
