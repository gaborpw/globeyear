// Colours: who owns each patch of the map and which owners touch, then a stable assignment of eight colours to polities.
// src/compile.ts writes the result into each modern map (the snapshot compiler colours its own shapes from the written file, with the same palette); the site draws a ruled territory in a lighter tint of its ruler's colour.
import { JOINT_RULERS } from "./periods.ts";
import type { Period } from "./periods.ts";
import { worldAt } from "./world.ts";
import type { Holder } from "./world.ts";

export const PALETTE_SIZE = 8;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The owner that decides a patch's colour: the ruler if there is one, else the polity. Applied per holder because one slug can be a colony in one year and a state in another.
 * A joint occupier (JOINT_RULERS: the Allied Powers) holds no land and has no colour, so land it occupies keeps its own polity's colour, in the lighter tint.
 */
export const ownerOf = (holder: Holder): string => (holder.ruler === null || JOINT_RULERS.has(holder.ruler) ? holder.polity : holder.ruler);

/** Pairs of owners that border each other in at least one year from `from` to `to` (world on 31 December). Each pair once, sorted inside, the list sorted. */
export function ownerPairs(periods: Period[], atomNeighbours: Array<[string, string]>, from: number, to: number): Array<[string, string]> {
  if (from > to) throw new Error(`from ${from} is after to ${to}`);
  const seen = new Map<string, [string, string]>();
  for (let year = from; year <= to; year++) {
    const world = worldAt(periods, `${year}-12-31`);
    for (const [x, y] of atomNeighbours) {
      const hx = world.get(x);
      const hy = world.get(y);
      if (!hx || !hy) continue;
      const a = ownerOf(hx);
      const b = ownerOf(hy);
      if (a === b) continue;
      const pair: [string, string] = a < b ? [a, b] : [b, a];
      seen.set(`${pair[0]}\u0000${pair[1]}`, pair);
    }
  }
  return [...seen.values()].sort((p, q) => cmp(p[0], q[0]) || cmp(p[1], q[1]));
}

/**
 * The rows that can be on a map built from `from` on: those that end on or after 31 December of `from` (or never), and every row of a polity
 * that rules one of them. A polity that ended before the first year built is on no map, and colouring it would move the colours of the
 * polities after it in assignColours's order, so the 1945 maps would change when rows before 1945 come in. A map is the world on 31 December, so a row that ends earlier in
 * `from` (Korea under Japan to 14 August 1945, the seam's own rows) is on none of them either. Given `to` too, a row that starts
 * after 31 December of it is left out the same way (the maps before 1945 are coloured on their own: src/compile.ts, prepare).
 */
export function rowsFrom(periods: Period[], from: number, to?: number): Period[] {
  const first = `${from}-12-31`;
  const last = to === undefined ? undefined : `${to}-12-31`;
  const reaches = (p: Period) => (p.end === null || p.end >= first) && (last === undefined || p.start <= last);
  const rulers = new Set(periods.filter(reaches).flatMap(p => (p.ruler === null ? [] : [p.ruler])));
  return periods.filter(p => reaches(p) || rulers.has(p.polity));
}

/**
 * polity -> colour index 0..PALETTE_SIZE-1, so no two bordering owners share one. The most-bordered polity goes first (ties by slug),
 * and each takes the free index fewest polities use so far, which spreads the eight colours evenly. Nothing depends on input order.
 */
export function assignColours(periods: Period[], neighbours: Array<[string, string]>): Map<string, number> {
  const polities = new Set(periods.map(p => p.polity));
  for (const [a, b] of neighbours) {
    for (const name of [a, b]) if (!polities.has(name)) throw new Error(`neighbour ${name} is not a polity in the periods`);
  }
  return colourNames(polities, neighbours);
}

/** The same rule over plain names, for maps with no periods table (the older snapshots): each name gets a colour index, no two neighbours alike; throws naming a name when all eight are taken or a pair mentions a name not in the list. */
export function colourNames(names: Iterable<string>, neighbours: Array<[string, string]>): Map<string, number> {
  const polities = new Set(names);
  const next = new Map<string, Set<string>>([...polities].map(p => [p, new Set<string>()]));
  for (const [a, b] of neighbours) {
    for (const name of [a, b]) if (!polities.has(name)) throw new Error(`neighbour ${name} is not one of the names to colour`);
    if (a === b) continue;
    next.get(a)!.add(b);
    next.get(b)!.add(a);
  }
  const order = [...polities].sort((a, b) => next.get(b)!.size - next.get(a)!.size || cmp(a, b));
  const colours = new Map<string, number>();
  const used = Array<number>(PALETTE_SIZE).fill(0);
  for (const polity of order) {
    const blocked = new Set<number>();
    for (const n of next.get(polity)!) {
      const c = colours.get(n);
      if (c !== undefined) blocked.add(c);
    }
    let pick = -1;
    for (let i = 0; i < PALETTE_SIZE; i++) if (!blocked.has(i) && (pick < 0 || used[i] < used[pick])) pick = i;
    if (pick < 0) throw new Error(`cannot colour ${polity}: all ${PALETTE_SIZE} colours are taken by its neighbours`);
    colours.set(polity, pick);
    used[pick]++;
  }
  return colours;
}

/** The colour of a holder's owner; throws naming the owner when it has none, so a missing polity never draws in a default colour. */
export function colourOf(holder: Holder, colours: Map<string, number>): number {
  const owner = ownerOf(holder);
  const c = colours.get(owner);
  if (c === undefined) throw new Error(`owner ${owner} has no colour`);
  return c;
}
