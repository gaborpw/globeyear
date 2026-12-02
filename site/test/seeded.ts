// A seeded random number generator for the tests: the same seed always gives the same numbers, so a test that draws
// random choices is repeatable. Not for anything real; the site draws its randomness from node:crypto.

/**
 * Numbers in [0, 1) from `seed`, by mulberry32 (Tommy Ettinger's public domain 32-bit generator). Each number is a
 * 32-bit integer divided by 2^32, so it is never 1.
 */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
