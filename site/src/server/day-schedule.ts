// The five-map daily's schedule (docs/five-map-daily.md, section 2): which five maps of an era each day shows, in order.
// Pure and deterministic for a given random number generator: no database and no clock. Storing the days, and reading
// back the days before, is ensureDaySchedule's (the next pull request's).
//
// An era's maps are its places: its list of spans in time order (a modern map's place is its id's, in time order).
// The schedule is a run of cycles, a cycle being every place once in a random order, cut into days of DAY_MAPS. A day
// may span the join of two cycles: the next cycle then starts by finishing the open day. The rules for each place
// put down, in order of importance:
//
// 1. No map twice in a day. Two places with one id (a world that comes back) are one map.
// 2. No map again within R days, R = repeatWindow(maps): a map shown on day d is not shown on days d + 1 to d + R.
//    A world that comes back (k places, one id) is shown k times a cycle, so its R is half its own average return,
//    repeatWindow(n / k); with distinct ids that is the plan's R for every map.
// 3. Older eras (decision C): the places of a day are at least DAY_GAP apart, and each at least DAY_GAP from every place
//    of the day before.
// 4. Modern: the same as rule 3 since 9 December 2026 (Peter: "yes add the gap"): the stored schedule passes
//    `acrossDays` true for every era. Since 10 December 2026 the modern gap is MODERN_DAY_GAP, 8 places, inside a day
//    and against the day before (Peter: "Do 8 apart and can you update today's so it has the 1880 ones as well"). With
//    1880 to 1944 in, the modern era has 105 places (data release v0.4.0), about one a year until 1983 and spans of
//    several years after, so 5 places could put a day's five maps within a few decades: on the v0.4.0 spans the
//    generator with a gap of 5 gave a median of 87 years from a day's first map to its last, and 11% of days under 60;
//    with 8, a median of 91.5 years and 4% under 60. Inside a day 8 always holds on those spans; against the day before
//    8 is asked for and a cycle steps down to what it can keep, 6 or 7 (5 in about one cycle in 60). The older eras
//    keep DAY_GAP. The stored schedule passes each era's gap (dayGapOf); days already stored keep the gap they were
//    written with.
//
// Built as spacedCycle (src/server/schedule.ts) is: a shuffle, then one mending pass, tried up to TRIES times, stepping
// down when no cycle is found: first the gap across days, then the gap inside a day, then R, then a shuffle that keeps
// only rule 1. With distinct ids and five maps or more that last step always succeeds (at most four maps of the open
// day are taken, so a fifth is always free). Only when no mended shuffle keeps even rule 1 (fewer than five maps, or
// ids that repeat too often for days of five) does a day repeat a map, through a plain shuffle. It never throws for a
// catalogue, so the schedule can always go on.
import "server-only";
import type { Era } from "../game/eras";

/** Maps a day. */
export const DAY_MAPS = 5;

/** Peter's decision C, as ERA_DAY_GAP in src/server/schedule.ts: an older era's places of a day, and of the day before, are this far apart. */
export const DAY_GAP = 5;

/**
 * The modern era's gap, inside a day and against the day before (rule 4): Peter, 10 December 2026, "Do 8 apart". Its
 * 105 places are about a year each until 1983, so 5 places apart could still put a day's five maps close in years.
 */
export const MODERN_DAY_GAP = 8;

/** The gap an era's days keep (rules 3 and 4), inside a day and against the day before; a random set keeps it too. */
export function dayGapOf(era: Era): number {
  return era === "modern" ? MODERN_DAY_GAP : DAY_GAP;
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** How many shuffles each step down gets before it asks for less. A real era needs one or two. */
const TRIES = 2_000;

/**
 * R, the days in which a map is not shown again: half its average return (maps / 5 days), at least 1. With R near
 * maps / 5 the order freezes: a player keeping notes would know tomorrow's five.
 */
export function repeatWindow(maps: number): number {
  return Math.max(1, Math.floor(maps / 10));
}

/** A whole number from 0 to n - 1, drawn with `rng`. Throws if `rng` gives anything outside [0, 1). */
function below(n: number, rng: () => number): number {
  const r = rng();
  if (!(r >= 0 && r < 1)) throw new Error("the random number generator must give numbers in [0, 1)");
  return Math.floor(r * n);
}

export type DayCycleOptions = {
  /** The map id of each place, when one world can come back at two places; by default each place is its own map. */
  ids?: readonly string[];
  /** Rule 3: keep the gap against the day before as well. The stored schedule turns it on for every era (rule 4). */
  acrossDays?: boolean;
  /**
   * The gap of rules 3 and 4, in places: inside a day, and with `acrossDays` against the day before; DAY_GAP when left
   * out. The stored schedule passes the era's own (dayGapOf). A smaller catalogue steps it down as it must (levels).
   */
  gap?: number;
  /**
   * The complete days before, oldest first, as places; at least the last repeatWindow(maps) of them. They may be
   * one-map days (the dailies before the switch). A place outside 0 to n - 1 (a map the data no longer has) is passed
   * over.
   */
  previous?: readonly (readonly number[])[];
  /** The places of the day in progress, fewer than DAY_MAPS; the cycle starts by finishing it. */
  open?: readonly number[];
};

/** One step down: the most R may be, the gap inside a day, the gap against the day before; `once` is rule 1. */
type Level = { repeat: number; gap: number; across: number; once: boolean };

/** The map of each place, and each map's R. */
type Rules = { key: (p: number) => string | number; windowOf: (map: string | number) => number };

/**
 * The next cycle: every place 0 to n - 1 once, in the order shown, keeping the rules above as far as the catalogue
 * allows. The first places finish `open`; cut the cycle into days with cutIntoDays. Throws only on arguments no
 * catalogue gives: `ids` not one per place, a gap that is not a whole number from 0, or an open day already full.
 */
export function dayCycle(n: number, rng: () => number, options: DayCycleOptions = {}): number[] {
  const { ids, acrossDays = false, gap = DAY_GAP } = options;
  if (ids && ids.length !== n) throw new Error("ids must name the map of each place");
  if (!Number.isSafeInteger(gap) || gap < 0) throw new Error("the gap must be a whole number from 0");
  const valid = (p: number) => Number.isInteger(p) && p >= 0 && p < n;
  // A place gone from the catalogue keeps no rule, but still fills its slot of the open day, as its stored round does,
  // so the cycle's days end where cutIntoDays (given the same open day) ends them.
  const slots = (options.open ?? []).length;
  if (slots >= DAY_MAPS) throw new Error(`an open day has fewer than ${DAY_MAPS} maps`);
  const open = { places: (options.open ?? []).filter(valid), slots };
  const previous = (options.previous ?? []).map((day) => day.filter(valid));

  const key = (p: number): string | number => (ids ? ids[p] : p);
  const places = new Map<string | number, number>();
  for (let p = 0; p < n; p++) places.set(key(p), (places.get(key(p)) ?? 0) + 1);
  const maps = places.size;
  const rules: Rules = { key, windowOf: (k) => repeatWindow(Math.floor(n / (places.get(k) ?? 1))) };
  const none: Level = { repeat: 0, gap: 0, across: 0, once: false };
  if (maps < DAY_MAPS) return mendedShuffle(n, rng, open, previous, rules, none)!;

  for (const level of levels(n, maps, acrossDays, gap)) {
    for (let attempt = 0; attempt < TRIES; attempt++) {
      const cycle = mendedShuffle(n, rng, open, previous, rules, level);
      if (cycle) return cycle;
    }
  }
  // ids that repeat too often for days of five: no rule at all, which always succeeds
  return mendedShuffle(n, rng, open, previous, rules, none)!;
}

/**
 * The steps down, strictest first, from `dayGap` (the era's gap, rules 3 and 4). Each starts no higher than the
 * catalogue's size allows at all, so a small one does not spend its tries on what cannot be: five places at least g
 * apart need 4g + 1 places, ten (a day and the day before) 9g + 1, and with distinct ids, every map kept back R days
 * needs 5(R + 1) maps. The first level's R is the largest map's own (repeatWindow(n)), so each map starts at its own
 * window; with repeated ids no cap is put on it, as the maps shown less often can keep a longer one than the count of
 * maps alone would allow.
 */
function levels(n: number, maps: number, acrossDays: boolean, dayGap: number): Level[] {
  const repeat = maps === n ? Math.min(repeatWindow(n), Math.floor(maps / DAY_MAPS) - 1) : repeatWindow(n);
  const gap = Math.min(dayGap, Math.floor((n - 1) / (DAY_MAPS - 1)));
  const across = acrossDays ? Math.min(gap, Math.floor((n - 1) / (2 * DAY_MAPS - 1))) : 0;
  const out: Level[] = [];
  for (let a = across; a >= 1; a--) out.push({ repeat, gap, across: a, once: true });
  for (let g = gap; g >= 0; g--) out.push({ repeat, gap: g, across: 0, once: true });
  for (let r = repeat - 1; r >= 0; r--) out.push({ repeat: r, gap: 0, across: 0, once: true });
  return out;
}

/**
 * One try: a Fisher-Yates shuffle of the places, then one pass from the front that, wherever a place breaks `level`,
 * swaps in the first later place that keeps it, looking from a random point. Places already passed are never moved,
 * so when the pass ends every place keeps the level. Null when the pass cannot mend the shuffle.
 */
function mendedShuffle(
  n: number,
  rng: () => number,
  open: { places: readonly number[]; slots: number },
  previous: readonly (readonly number[])[],
  { key, windowOf }: Rules,
  level: Level,
): number[] | null {
  const cycle = range(n);
  for (let i = n - 1; i > 0; i--) {
    const j = below(i + 1, rng);
    [cycle[i], cycle[j]] = [cycle[j], cycle[i]];
  }

  // The day each map was last shown, counting the open day as previous.length; only the last `repeat` days matter.
  const shown = new Map<string | number, number>();
  const from = Math.max(0, previous.length - level.repeat);
  for (let d = from; d < previous.length; d++) for (const p of previous[d]) shown.set(key(p), d);
  let today = previous.length;
  let day = [...open.places];
  let filled = open.slots;
  for (const p of day) shown.set(key(p), today);
  let before = previous.at(-1) ?? [];

  const keeps = (p: number): boolean => {
    const k = key(p);
    if (level.once && day.some((q) => key(q) === k)) return false;
    if (level.repeat > 0) {
      const last = shown.get(k);
      if (last !== undefined && today - last <= Math.min(level.repeat, windowOf(k))) return false;
    }
    if (level.gap > 0 && day.some((q) => Math.abs(p - q) < level.gap)) return false;
    if (level.across > 0 && before.some((q) => Math.abs(p - q) < level.across)) return false;
    return true;
  };

  for (let k = 0; k < n; k++) {
    if (!keeps(cycle[k])) {
      const later = n - 1 - k;
      const start = later > 0 ? below(later, rng) : 0;
      let mended = false;
      for (let step = 0; step < later; step++) {
        const m = k + 1 + ((start + step) % later);
        if (keeps(cycle[m])) {
          [cycle[k], cycle[m]] = [cycle[m], cycle[k]];
          mended = true;
          break;
        }
      }
      if (!mended) return null;
    }
    day.push(cycle[k]);
    shown.set(key(cycle[k]), today);
    filled += 1;
    if (filled === DAY_MAPS) {
      before = day;
      day = [];
      filled = 0;
      today += 1;
    }
  }
  return cycle;
}

/**
 * The days a cycle fills: the open day finished first, then days of DAY_MAPS; the last may be short, the open day the
 * next cycle finishes. The first day starts with the open day's places, which are stored already.
 */
export function cutIntoDays(open: readonly number[], cycle: readonly number[]): number[][] {
  const days: number[][] = [];
  let day = [...open];
  for (const p of cycle) {
    day.push(p);
    if (day.length === DAY_MAPS) {
      days.push(day);
      day = [];
    }
  }
  if (day.length > 0) days.push(day);
  return days;
}
