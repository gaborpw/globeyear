// The in-memory rate limiter (src/server/ratelimit.ts): a fixed window per key, and at most MAX_KEYS keys kept, and the
// site's limits, per player and per address (network).
import { describe, expect, test } from "vitest";
import {
  GUESS_ADDRESS_LIMIT,
  GUESS_PLAYER_LIMIT,
  MAX_KEYS,
  PUZZLE_ADDRESS_LIMIT,
  PUZZLE_FILE_ADDRESS_LIMIT,
  PUZZLE_PLAYER_LIMIT,
  SET_COST,
  createLimiter,
  limit,
} from "../src/server/ratelimit";

const MINUTE = 60_000;

describe("limit", () => {
  test("allows 30 calls in a window and refuses the 31st, then allows again in the next window", () => {
    const { limit } = createLimiter();
    const t0 = 1_000_000;
    const first30 = Array.from({ length: 30 }, (_, i) => limit("guess:ip:203.0.113.9", 30, MINUTE, t0 + i * 1000));
    expect(first30.every(Boolean)).toBe(true);
    expect(limit("guess:ip:203.0.113.9", 30, MINUTE, t0 + 30_000)).toBe(false);
    // Still refused at the last moment of the window, allowed from its end.
    expect(limit("guess:ip:203.0.113.9", 30, MINUTE, t0 + MINUTE - 1)).toBe(false);
    expect(limit("guess:ip:203.0.113.9", 30, MINUTE, t0 + MINUTE)).toBe(true);
    // The new window counts from its own start: 29 more are allowed, then it refuses again.
    for (let i = 0; i < 29; i++) expect(limit("guess:ip:203.0.113.9", 30, MINUTE, t0 + MINUTE + i)).toBe(true);
    expect(limit("guess:ip:203.0.113.9", 30, MINUTE, t0 + MINUTE + 100)).toBe(false);
  });

  test("a call may count as several: a random set counts five of a player's 60 new puzzles a minute, 12 sets a minute", () => {
    expect(SET_COST).toBe(5);
    const { limit } = createLimiter();
    const { max, windowMs } = PUZZLE_PLAYER_LIMIT;
    for (let i = 0; i < 12; i++) expect(limit("puzzle:player:a", max, windowMs, 0, SET_COST)).toBe(true);
    expect(limit("puzzle:player:a", max, windowMs, 1, SET_COST)).toBe(false);
    // nor any single call, once the 60 are taken
    expect(limit("puzzle:player:a", max, windowMs, 1)).toBe(false);
  });

  test("an address's 300 new puzzles a minute hold 60 sets", () => {
    const { limit } = createLimiter();
    const { max, windowMs } = PUZZLE_ADDRESS_LIMIT;
    for (let i = 0; i < 60; i++) expect(limit("puzzle:ip:a", max, windowMs, 0, SET_COST)).toBe(true);
    expect(limit("puzzle:ip:a", max, windowMs, 1, SET_COST)).toBe(false);
    expect(limit("puzzle:ip:a", max, windowMs, 1)).toBe(false);
  });

  test("a call that would pass the limit with its cost is refused and counts nothing", () => {
    const { limit } = createLimiter();
    for (let i = 0; i < 57; i++) limit("k", 60, MINUTE, 0);
    expect(limit("k", 60, MINUTE, 1, 5)).toBe(false);
    // the three left are still there for single calls
    for (let i = 0; i < 3; i++) expect(limit("k", 60, MINUTE, 2)).toBe(true);
    expect(limit("k", 60, MINUTE, 3)).toBe(false);
    expect(() => limit("k", 60, MINUTE, 4, 0)).toThrow(/cost/);
    expect(() => limit("k", 60, MINUTE, 4, 1.5)).toThrow(/cost/);
  });

  test("keys count apart", () => {
    const { limit } = createLimiter();
    for (let i = 0; i < 30; i++) limit("a", 30, MINUTE, 0);
    expect(limit("a", 30, MINUTE, 1)).toBe(false);
    expect(limit("b", 30, MINUTE, 1)).toBe(true);
  });

  test("the key count never exceeds the cap, and the oldest key is the one let go", () => {
    const limiter = createLimiter(100);
    let biggest = 0;
    // Key 0 uses up its window first; 150 more keys arrive within the same window.
    for (let i = 0; i < 30; i++) limiter.limit("key-0", 30, MINUTE, 0);
    expect(limiter.limit("key-0", 30, MINUTE, 0)).toBe(false);
    for (let i = 1; i <= 150; i++) {
      limiter.limit(`key-${i}`, 30, MINUTE, i);
      biggest = Math.max(biggest, limiter.size());
    }
    expect(biggest).toBe(100);
    expect(limiter.size()).toBe(100);
    // key-0 was the oldest, so it was dropped and starts again; the newest key is still counted.
    expect(limiter.limit("key-0", 30, MINUTE, 200)).toBe(true);
    for (let i = 0; i < 29; i++) limiter.limit("key-150", 30, MINUTE, 200);
    expect(limiter.limit("key-150", 30, MINUTE, 200)).toBe(false);
  });

  test("expired keys are dropped before a live one is", () => {
    const limiter = createLimiter(3);
    limiter.limit("old-1", 30, MINUTE, 0);
    limiter.limit("old-2", 30, MINUTE, 0);
    for (let i = 0; i < 30; i++) limiter.limit("live", 30, MINUTE, 50_000);
    // At 70 s the two old windows are over; a new key replaces them and "live" keeps its count.
    limiter.limit("new", 30, MINUTE, 70_000);
    expect(limiter.size()).toBe(2);
    expect(limiter.limit("live", 30, MINUTE, 70_000)).toBe(false);
  });

  test("the shared limiter holds at most MAX_KEYS (50,000) keys", () => {
    expect(MAX_KEYS).toBe(50_000);
    const limiter = createLimiter();
    for (let i = 0; i < 50_050; i++) limiter.limit(`k${i}`, 1, MINUTE, 0);
    expect(limiter.size()).toBe(50_000);
    // The module's own limit() is the shared instance; it answers like any other.
    expect(limit(`ratelimit-test-${Math.random()}`, 1, MINUTE)).toBe(true);
  });

  test("MAX_KEYS takes 110 addresses at full speed to fill, at least the 106 it took before the address limits grew", () => {
    // In a window, an address with cookies blocked starts a key per request that makes a player (each is a new
    // player): at most its new puzzles plus its guesses, and four keys of its own, one per bucket.
    const keysPerAddress = PUZZLE_ADDRESS_LIMIT.max + GUESS_ADDRESS_LIMIT.max + 4;
    expect(keysPerAddress).toBe(454);
    expect(Math.floor(MAX_KEYS / keysPerAddress)).toBe(110);
    // Before 10 December 2026: 60 new puzzles and 30 guesses per address, and 10,000 keys, so 106 addresses.
    expect(Math.floor(10_000 / (60 + 30 + 4))).toBe(106);
    expect(MAX_KEYS / keysPerAddress).toBeGreaterThanOrEqual(10_000 / (60 + 30 + 4));
  });

  test("the site's limits per player: guesses 30 a minute, new puzzles 60 a minute", () => {
    expect(GUESS_PLAYER_LIMIT).toEqual({ max: 30, windowMs: MINUTE });
    expect(PUZZLE_PLAYER_LIMIT).toEqual({ max: 60, windowMs: MINUTE });
  });

  test("per address, five times as many (Peter, 10 December 2026, so a classroom on one network can play together): guesses 150, new puzzles 300, a puzzle's map and names 600 a minute", () => {
    expect(GUESS_ADDRESS_LIMIT).toEqual({ max: 150, windowMs: MINUTE });
    expect(PUZZLE_ADDRESS_LIMIT).toEqual({ max: 300, windowMs: MINUTE });
    expect(PUZZLE_FILE_ADDRESS_LIMIT).toEqual({ max: 600, windowMs: MINUTE });
    expect(GUESS_ADDRESS_LIMIT.max).toBe(5 * GUESS_PLAYER_LIMIT.max);
    expect(PUZZLE_ADDRESS_LIMIT.max).toBe(5 * PUZZLE_PLAYER_LIMIT.max);
    // Each round fetches its map and names once, after a new puzzle, so an address meets the new puzzles' limit first.
    expect(PUZZLE_FILE_ADDRESS_LIMIT.max).toBeGreaterThan(PUZZLE_ADDRESS_LIMIT.max);
  });

  test("refuses nonsense limits", () => {
    const { limit } = createLimiter();
    expect(() => limit("k", 0, MINUTE)).toThrow();
    expect(() => limit("k", 1, 0)).toThrow();
    expect(() => createLimiter(0)).toThrow();
  });
});
