// Which five maps a random set shows (docs/five-map-daily.md, section 5, "Random sets"), in order. Pure and
// deterministic for a given random number generator: no database and no clock. Storing the set is newRandomSet's
// (src/server/random-set.ts).
//
// An era's maps are its places, as for the five-map daily (src/server/day-schedule.ts): its list of spans in time order
// (a modern map's place is its id's, in time order). A set is SET_MAPS places drawn at random, keeping the daily's rules
// inside a day:
//
// 1. No map twice in a set. Two places with one id (a world that comes back) are one map.
// 2. The places of a set are at least the era's gap apart in its list (dayGapOf: DAY_GAP, 5 places, in an older era;
//    MODERN_DAY_GAP, 8, in the modern one), since neighbouring maps differ by one or two changes and one's reveal would
//    give the next one's year. The modern gap is 8 since 10 December 2026, as the daily's (Peter: "Do 8 apart and can
//    you update today's so it has the 1880 ones as well"): its 105 places are about a year each until 1983, so 5
//    places apart could put a set's five maps within a few decades. newRandomSet passes the era's gap.
//
// Each place is drawn evenly from those that keep the rules with the places drawn before it, tried up to TRIES times,
// stepping down when no set is found: first the gap, one place at a time down to none, then a set that keeps only
// rule 1. With fewer than SET_MAPS maps no set keeps even that, and a map repeats: every place once before any twice.
// It never throws for a catalogue, so a set can always be made.
import "server-only";
import { DAY_GAP, DAY_MAPS } from "./day-schedule";

/** What pickSet may be told about the era's places. */
export type SetOptions = {
  /** The map id of each place, when one world can come back at two places; by default each place is its own map. */
  ids?: readonly string[];
  /** Rule 2's gap, in places: the era's own (dayGapOf), DAY_GAP when left out. A small era steps it down as it must. */
  gap?: number;
};

/** Maps a set: as many as a day of the five-map daily. */
export const SET_MAPS = DAY_MAPS;

/** How many draws each step down gets before it asks for less. A real era needs one or two. */
const TRIES = 2_000;

/** A whole number from 0 to n - 1, drawn with `rng`. Throws if `rng` gives anything outside [0, 1). */
function below(n: number, rng: () => number): number {
  const r = rng();
  if (!(r >= 0 && r < 1)) throw new Error("the random number generator must give numbers in [0, 1)");
  return Math.floor(r * n);
}

/**
 * A set of `n` places: SET_MAPS places from 0 to n - 1 (fewer only when n is 0, which gives none), in the order they
 * are played, keeping the rules above as far as the places allow. `options.ids` names the map of each place, when one
 * world can come back at two places; by default each place is its own map. `options.gap` is rule 2's gap, DAY_GAP by
 * default. Throws only on `ids` not one per place, or a gap that is not a whole number from 0.
 */
export function pickSet(n: number, rng: () => number, options: SetOptions = {}): number[] {
  const { ids, gap: setGap = DAY_GAP } = options;
  if (!Number.isSafeInteger(n) || n < 0) throw new Error("n must be a whole number from 0");
  if (ids && ids.length !== n) throw new Error("ids must name the map of each place");
  if (!Number.isSafeInteger(setGap) || setGap < 0) throw new Error("the gap must be a whole number from 0");
  if (n === 0) return [];
  const key = (p: number): string | number => (ids ? ids[p] : p);
  const maps = new Set(Array.from({ length: n }, (_, p) => key(p))).size;

  if (maps >= SET_MAPS) {
    // the widest gap five places can keep at all: five places at least g apart need 4g + 1 places
    const widest = Math.min(setGap, Math.floor((n - 1) / (SET_MAPS - 1)));
    for (let gap = widest; gap >= 0; gap--) {
      for (let attempt = 0; attempt < TRIES; attempt++) {
        const set = draw(n, rng, key, gap);
        if (set) return set;
      }
    }
  }
  // Fewer maps than a set, or ids that repeat too often: every place once, in a random order, before any twice.
  const set: number[] = [];
  while (set.length < SET_MAPS) set.push(...shuffled(n, rng));
  return set.slice(0, SET_MAPS);
}

/**
 * One try: each place drawn evenly from those that keep a different map from every place drawn before it, at least
 * `gap` places from each. Null when none is left before the set is full.
 */
function draw(n: number, rng: () => number, key: (p: number) => string | number, gap: number): number[] | null {
  const set: number[] = [];
  while (set.length < SET_MAPS) {
    const open: number[] = [];
    for (let p = 0; p < n; p++) {
      if (set.some((q) => key(q) === key(p) || Math.abs(p - q) < gap)) continue;
      open.push(p);
    }
    if (open.length === 0) return null;
    set.push(open[below(open.length, rng)]);
  }
  return set;
}

/** The places 0 to n - 1 in a random order (Fisher-Yates). */
function shuffled(n: number, rng: () => number): number[] {
  const order = Array.from({ length: n }, (_, p) => p);
  for (let i = n - 1; i > 0; i--) {
    const j = below(i + 1, rng);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}
