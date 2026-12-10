// The All eras daily's draw (docs/all-eras-daily.md, section 2): which five maps a day of the All eras daily shows, each
// from one of the eras the data holds, in the day's common order (rounds 1 to 5). Pure and deterministic for a given
// random number generator: no database and no clock. Storing the day, and reading back the days around it and the eras'
// own days, is ensureAllErasDay's (the next pull request's).
//
// An era's places are the five-map daily's (placesOf in src/server/five-map-schedule.ts): an older era's spans in time
// order, the modern era's map ids in time order. A day is drawn in two steps:
//
// - The eras: one of the orders of the held eras (those with at least one place) in which no era comes more than
//   MAX_PER_ERA times (Peter, 10 December 2026, his default, kept in his answer B), all equally likely. With four eras
//   that is 600 orders. With fewer, the cap rises to what five maps need (three with two eras, five with one).
// - The maps: each round's map drawn evenly from its era's places that keep these rules, in order of importance:
//   1. No map twice in a day. Two places with one id (a world that comes back) are one map.
//   2. No map again within R days of a day around it that showed it, before or after: R = allErasWindow(places), four
//      times the era daily's own (repeatWindow), as an era has about a quarter as many maps a day here (1.25 of 5).
//      A world that comes back (k places, one id) has the R of n / k places, as in dayCycle.
//   3. The gap: two rounds of the day are at least their era's gap apart (dayGapOf: 8 places in the modern era, 5 in the
//      older ones), and as far from the rounds of the day before and the day after. The eras' places are read as one
//      list in time order (TIME_ORDER), so the gap holds across the join of two eras next to each other in time too
//      (Ancient's last maps, to AD 499, and Medieval's first, from 500); between two eras the larger gap counts.
//   4. Each round keeps its era's gap from the places of that era's own daily of the same day, so a player who has just
//      played it does not meet one of its maps, or a neighbour.
//
// There are no cycles (docs/all-eras-daily.md, section 2, "Why a window and not cycles"): an era's maps come on 0 to 2
// rounds a day at random, so a cycle per era would need its place stored; the window needs only the days around.
//
// Each try draws an order and then the maps, up to TRIES a level, then a level asks for less: rule 4 keeps only "not
// the same map", then goes; then rule 3 against the days around, then rule 3 inside the day; then R in quarters down
// to none; last, a level with no rule at all, which always succeeds. A level leaves out the orders it can never fill
// (an era asked for more rounds than it has open maps there), which draws as trying them and failing would, only
// quicker, and skips itself when that leaves none. On the eras of data release v0.5.0 no day ever steps down. Rule 1 holds to the level before it, which always
// succeeds when the held eras have five different maps between them under their caps; only a test catalogue with fewer
// repeats a map. So it never throws for a catalogue: only for arguments no caller gives (an era named twice or not an
// era, a cap that is not a whole number from 1, an offset that is not a whole number other than 0, or a random number
// generator outside [0, 1)).
import "server-only";
import { ERAS } from "../game/eras";
import type { Era } from "../game/eras";
import { DAY_MAPS, dayGapOf, repeatWindow } from "./day-schedule";

/** Peter's default, kept in his answer B (10 December 2026): at most this many maps of one era in a day. */
export const MAX_PER_ERA = 2;

/** The eras in time order, oldest first: the order in which their places join into one list for the gap (rule 3). */
export const TIME_ORDER = ["classical-ancient", "medieval", "early-modern", "modern"] as const satisfies readonly Era[];

/**
 * R, the days around a showing in which a map is not shown again (rule 2), for an era of `places` places: four times
 * the era daily's own (repeatWindow), since an era has about a quarter as many maps a day here. 40 for 104 places, 44
 * for 116, 60 for 151.
 */
export function allErasWindow(places: number): number {
  return 4 * repeatWindow(places);
}

/** An era the data holds: its name, and the map id of each of its places, in time order. */
export type EraPlaces = { era: Era; ids: readonly string[] };

/** A round of an All eras day: its era and its place in that era's list. */
export type AllErasRound = { era: Era; place: number };

/** A stored All eras day around the one drawn: `offset` days from it (-1 the day before, 1 the day after), and its rounds. */
export type AroundDay = { offset: number; rounds: readonly AllErasRound[] };

export type AllErasDayOptions = {
  /** The eras the data holds, in any order, each with its places' map ids. An era with no places is not held. */
  eras: readonly EraPlaces[];
  /**
   * The stored All eras days around the day drawn, on either side, at least the largest R of them; a day not stored is
   * simply left out. A round of an era not held, or a place outside its era's list (a map the data no longer has), is
   * passed over.
   */
  around?: readonly AroundDay[];
  /** The places of each era's own daily of the same day (rule 4); an era left out has none. Bad places are passed over. */
  eraDailies?: Partial<Record<Era, readonly number[]>>;
  /** The most maps of one era in a day: MAX_PER_ERA when left out. */
  cap?: number;
};

/** How many tries each level gets before it asks for less. A real day needs one or two. */
const TRIES = 2_000;

/** An era the data holds, as the draw works with it. */
type Held = {
  era: Era;
  ids: readonly string[];
  n: number;
  gap: number;
  /** Its place in TIME_ORDER. */
  time: number;
  /** Each map id's R (rule 2), by the share of the era's places it holds. */
  windowOf: (id: string) => number;
};

/** A round drawn, with its era's details. */
type Placed = { held: Held; place: number };

/** One step down. `repeat` is R in quarters: 4 is the full R, 0 none. `once` is rule 1. */
type Level = { daily: "gap" | "map" | "none"; around: boolean; inside: boolean; repeat: number; once: boolean };

const LEVELS: readonly Level[] = [
  { daily: "gap", around: true, inside: true, repeat: 4, once: true },
  { daily: "map", around: true, inside: true, repeat: 4, once: true },
  { daily: "none", around: true, inside: true, repeat: 4, once: true },
  { daily: "none", around: false, inside: true, repeat: 4, once: true },
  { daily: "none", around: false, inside: false, repeat: 4, once: true },
  { daily: "none", around: false, inside: false, repeat: 3, once: true },
  { daily: "none", around: false, inside: false, repeat: 2, once: true },
  { daily: "none", around: false, inside: false, repeat: 1, once: true },
  { daily: "none", around: false, inside: false, repeat: 0, once: true },
];

/** The last level: no rule at all. Any place of the round's era will do, so it always succeeds. */
const ANYTHING: Level = { daily: "none", around: false, inside: false, repeat: 0, once: false };

/** A whole number from 0 to n - 1, drawn with `rng`. Throws if `rng` gives anything outside [0, 1). */
function below(n: number, rng: () => number): number {
  const r = rng();
  if (!(r >= 0 && r < 1)) throw new Error("the random number generator must give numbers in [0, 1)");
  return Math.floor(r * n);
}

/**
 * Every order of DAY_MAPS rounds over eras 0 to slots.length - 1 in which era i comes at most slots[i] times, as lists
 * of era indexes. With four eras of two slots each, the 600 orders of a day.
 */
export function eraOrders(slots: readonly number[]): number[][] {
  const orders: number[][] = [];
  const used = slots.map(() => 0);
  const order: number[] = [];
  const extend = () => {
    if (order.length === DAY_MAPS) {
      orders.push([...order]);
      return;
    }
    for (let i = 0; i < slots.length; i++) {
      if (used[i] >= slots[i]) continue;
      used[i] += 1;
      order.push(i);
      extend();
      order.pop();
      used[i] -= 1;
    }
  };
  extend();
  return orders;
}

/** The orders for each list of slots met so far, with how many rounds each order gives each era: the same few every day. */
const ordersMet = new Map<string, { orders: number[][]; counts: number[][] }>();

/** eraOrders(slots), with each order's rounds per era, worked out once per list of slots. */
function ordersFor(slots: readonly number[]): { orders: number[][]; counts: number[][] } {
  const key = slots.join(",");
  let met = ordersMet.get(key);
  if (!met) {
    const orders = eraOrders(slots);
    met = { orders, counts: orders.map((o) => slots.map((_, i) => o.filter((x) => x === i).length)) };
    ordersMet.set(key, met);
  }
  return met;
}

/**
 * The eras' places as one list in time order: how many places apart two places are, when they are of one era or of two
 * eras next to each other in time; null for two eras further apart, whose maps can never look alike.
 */
function apart(a: Placed, b: Placed): number | null {
  if (a.held === b.held) return Math.abs(a.place - b.place);
  const [early, late] = a.held.time < b.held.time ? [a, b] : [b, a];
  if (late.held.time - early.held.time !== 1) return null;
  return early.held.n - early.place + late.place;
}

/** Rule 3: whether two rounds are closer than the larger of their eras' gaps. */
function tooClose(a: Placed, b: Placed): boolean {
  const d = apart(a, b);
  return d !== null && d < Math.max(a.held.gap, b.held.gap);
}

/** Rule 1: whether two rounds show the same map (one era, one id). */
const sameMap = (a: Placed, b: Placed): boolean => a.held === b.held && a.held.ids[a.place] === b.held.ids[b.place];

/**
 * The five rounds of an All eras day, in its common order, drawn with `rng` from `options.eras` and keeping the rules
 * above as far as the catalogue allows. An empty list when no era has a place. See the header for what throws.
 */
export function allErasDay(rng: () => number, options: AllErasDayOptions): AllErasRound[] {
  const cap = options.cap ?? MAX_PER_ERA;
  if (!Number.isSafeInteger(cap) || cap < 1) throw new Error("the cap must be a whole number from 1");
  const named = new Set<Era>();
  for (const { era } of options.eras) {
    if (!(ERAS as readonly string[]).includes(era)) throw new Error("an era must be one of the four");
    if (named.has(era)) throw new Error("each era may be given once");
    named.add(era);
  }
  for (const { offset } of options.around ?? []) {
    if (!Number.isSafeInteger(offset) || offset === 0) throw new Error("a day around is a whole number of days from the one drawn, not 0");
  }

  const held: Held[] = options.eras
    .filter((e) => e.ids.length > 0)
    .map(({ era, ids }) => {
      const count = new Map<string, number>();
      for (const id of ids) count.set(id, (count.get(id) ?? 0) + 1);
      return {
        era,
        ids,
        n: ids.length,
        gap: dayGapOf(era),
        time: TIME_ORDER.indexOf(era),
        windowOf: (id: string) => allErasWindow(Math.floor(ids.length / (count.get(id) ?? 1))),
      };
    });
  if (held.length === 0) return [];
  const heldOf = new Map(held.map((h) => [h.era, h]));
  /** A stored round as a placed one, or null when its era is not held or its place is not in its list. */
  const placed = (r: AllErasRound): Placed | null => {
    const h = heldOf.get(r.era);
    return h && Number.isInteger(r.place) && r.place >= 0 && r.place < h.n ? { held: h, place: r.place } : null;
  };

  // Rule 2: the nearest day around that showed each map, in days either way. Rule 3: the rounds of the days next to it.
  const nearest = new Map<Held, Map<string, number>>(held.map((h) => [h, new Map()]));
  const nextTo: Placed[] = [];
  for (const { offset, rounds } of options.around ?? []) {
    for (const r of rounds) {
      const p = placed(r);
      if (!p) continue;
      const shown = nearest.get(p.held)!;
      const id = p.held.ids[p.place];
      shown.set(id, Math.min(shown.get(id) ?? Infinity, Math.abs(offset)));
      if (Math.abs(offset) === 1) nextTo.push(p);
    }
  }
  // Rule 4: the places of each era's own daily of the day.
  const daily = new Map<Held, number[]>(
    held.map((h) => [h, (options.eraDailies?.[h.era] ?? []).filter((q) => Number.isInteger(q) && q >= 0 && q < h.n)]),
  );

  // The orders: each era at most the cap, raised to what five maps need with fewer eras, and at most its distinct maps
  // while the eras have five between them (else maps must repeat, and only the cap holds).
  const raised = Math.max(cap, Math.ceil(DAY_MAPS / held.length));
  const distinct = held.map((h) => new Set(h.ids).size);
  const byMaps = distinct.map((d) => Math.min(raised, d));
  const slots = byMaps.reduce((a, b) => a + b, 0) >= DAY_MAPS ? byMaps : held.map(() => raised);
  const { orders, counts } = ordersFor(slots);

  /** Whether `p` keeps the rules a level asks for that do not depend on the rest of the day (rules 2, 3 around, 4). */
  const keepsAround = (p: Placed, level: Level): boolean => {
    const id = p.held.ids[p.place];
    const near = nearest.get(p.held)!.get(id);
    if (near !== undefined && near <= Math.floor((p.held.windowOf(id) * level.repeat) / 4)) return false;
    if (level.around && nextTo.some((q) => tooClose(p, q) || sameMap(p, q))) return false;
    const own = daily.get(p.held)!;
    if (level.daily === "gap" && own.some((q) => Math.abs(p.place - q) < p.held.gap)) return false;
    if (level.daily !== "none" && own.some((q) => p.held.ids[q] === id)) return false;
    return true;
  };

  const attempt = (from: number[][], level: Level, open: Map<Held, number[]>): Placed[] | null => {
    const order = from[below(from.length, rng)];
    const day: Placed[] = [];
    for (const i of order) {
      const h = held[i];
      const fits = open.get(h)!.filter((place) => {
        const p = { held: h, place };
        if (level.once && day.some((q) => sameMap(p, q))) return false;
        return !(level.inside && day.some((q) => tooClose(p, q)));
      });
      if (fits.length === 0) return null;
      day.push({ held: h, place: fits[below(fits.length, rng)] });
    }
    return day;
  };

  for (const level of LEVELS) {
    // what the day's other rounds cannot change, worked out once a level
    const open = new Map(held.map((h) => [h, Array.from({ length: h.n }, (_, place) => place).filter((place) => keepsAround({ held: h, place }, level))]));
    // The most rounds each era could take at this level: its open maps, and with the gap inside the day, the most of
    // its open places that can be its gap apart (taken from the left, which is the most there is). An order asking an
    // era for more can never be filled, so it is left out: the same draw as trying it and failing, only quicker.
    const most = held.map((h) => {
      const places = open.get(h)!;
      let fit = level.once ? new Set(places.map((p) => h.ids[p])).size : Infinity;
      if (level.inside) {
        let taken = 0;
        let last = -Infinity;
        for (const p of places) {
          if (p - last >= h.gap) {
            taken += 1;
            last = p;
          }
        }
        fit = Math.min(fit, taken);
      }
      return fit;
    });
    const fillable = orders.filter((_, k) => most.every((m, i) => counts[k][i] <= m));
    if (fillable.length === 0) continue;
    for (let t = 0; t < TRIES; t++) {
      const day = attempt(fillable, level, open);
      if (day) return day.map(({ held: h, place }) => ({ era: h.era, place }));
    }
  }
  const all = new Map(held.map((h) => [h, Array.from({ length: h.n }, (_, place) => place)]));
  return attempt(orders, ANYTHING, all)!.map(({ held: h, place }) => ({ era: h.era, place }));
}
