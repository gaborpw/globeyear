// Names: which atom stands for a state itself, and how long the label on it has read the same.
// A polity slug can carry several names at once (Denmark's own atom is "Denmark", its Greenland atom is "Greenland"), so a name
// is only ever read off the polity's principal atom. The clue builder (clues.ts) uses the runs; ruler labels use polityNameAt.
// Occupied land keeps its own name (docs/conventions.md), so an occupied row is a label row like a row with no ruler.
import type { Atom } from "./atoms.ts";
import { JOINT_RULERS, isOccupied } from "./periods.ts";
import type { Period } from "./periods.ts";
import type { Holder } from "./world.ts";

/** A label's run of years; `occupied` when every row of it is occupied land. */
export type NameRun = { name: string; start: string; end: string | null; fromFloor: boolean; occupied: boolean };

/** What the reveal file gives for a shape: its name, its ruler's name, and `occupied: true` only when the ruler is an occupier. */
export type Label = { name: string; ruler: string | null; occupied?: true };

const DAY_MS = 86_400_000;

/** The date `n` days from `date`, in UTC so a month end or a leap day is exact. */
function shiftDay(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

const isFloor = (p: Period) => p.note.startsWith("floor;");
const covers = (p: Period, date: string) => p.start <= date && (p.end === null || p.end >= date);
/** A row that gives a state its own label: no ruler, or occupied (an occupied state stays itself). */
const ownLabel = (p: Period) => p.ruler === null || isOccupied(p);
/** Two touching rows chain when they carry the same name; across an occupation only inside one polity, so an occupation never lends its name to the state before or after it. */
const chains = (a: Period, b: Period) => a.name === b.name && (a.polity === b.polity || (!isOccupied(a) && !isOccupied(b)));

/**
 * polity -> the atom that stands for the state itself: among its rows with no ruler or occupied, the atom of the earliest start,
 * then the larger area, then the smaller id (plain string order). Years as someone's colony never count, so a territory
 * that later becomes a state still gets its own atom. A polity that is never without a ruler, other than an occupier, has no entry.
 * Given `from`, a build's first year, rows that end before 1 January of it do not count, so rows written for earlier years (1880 to 1944)
 * do not move the atom, and so the names and clues, of the maps from that year on.
 */
export function principalAtoms(periods: Period[], atoms: Atom[], from?: number): Map<string, string> {
  const area = new Map(atoms.map(a => [a.id, a.areaKm2]));
  const best = new Map<string, { start: string; km2: number; id: string }>();
  const first = from === undefined ? undefined : `${from}-01-01`;
  for (const p of periods) {
    if (!ownLabel(p)) continue;
    if (first !== undefined && p.end !== null && p.end < first) continue;
    for (const id of p.atoms) {
      const km2 = area.get(id);
      if (km2 === undefined) throw new Error(`atom ${id} is held but not in the atom list`);
      const cur = best.get(p.polity);
      const better = !cur || p.start < cur.start || (p.start === cur.start && (km2 > cur.km2 || (km2 === cur.km2 && id < cur.id)));
      if (better) best.set(p.polity, { start: p.start, km2, id });
    }
  }
  return new Map([...best].map(([polity, b]) => [polity, b.id]));
}

/**
 * How long the label on a polity's principal atom has read the same, around `date`. Rows chain when they carry the same
 * name and touch exactly (end the day before the next start), even across a change of polity (uar, then egypt, both
 * "United Arab Republic"), but across an occupation only within one polity (Japan before, during and after its
 * occupation). Only rows whose own polity has this atom as its principal one are label rows, so a territory
 * held under the state's polity can never lend its name. Undefined when this polity has no principal atom or does not hold it on `date`.
 * With `from` (a build's first year), rows that end before 1 January of it are left out, so a run never chains back into years that build
 * does not draw: its first row is then the build's own floor row, as before the earlier rows were written.
 */
export function nameRun(polity: string, date: string, periods: Period[], principal: Map<string, string>, from?: number): NameRun | undefined {
  const atom = principal.get(polity);
  if (atom === undefined) return undefined;
  const fromDay = from === undefined ? undefined : `${from}-01-01`;
  const labels = periods.filter(
    p => ownLabel(p) && p.atoms.includes(atom) && principal.get(p.polity) === atom && (fromDay === undefined || p.end === null || p.end >= fromDay),
  );
  const here = labels.find(p => p.polity === polity && covers(p, date));
  if (!here) return undefined;
  const rows = [here];
  let first = here;
  for (let prev = labels.find(p => chains(p, first) && p.end === shiftDay(first.start, -1)); prev; prev = labels.find(p => chains(p, first) && p.end === shiftDay(first.start, -1))) {
    first = prev;
    rows.push(prev);
  }
  let last = here;
  while (last.end !== null) {
    const day = shiftDay(last.end, 1);
    const next = labels.find(p => chains(last, p) && p.start === day);
    if (!next) break;
    last = next;
    rows.push(next);
  }
  return { name: here.name, start: first.start, end: last.end, fromFloor: isFloor(first), occupied: rows.every(isOccupied) };
}

/**
 * The name a polity goes by on `date`, for labelling a ruler: a joint occupier's own name (JOINT_RULERS), else its principal atom's label,
 * else the label of the largest atom it holds without a ruler or occupied, else null.
 */
export function polityNameAt(polity: string, date: string, periods: Period[], principal: Map<string, string>, atoms: Atom[]): string | null {
  const joint = JOINT_RULERS.get(polity);
  if (joint !== undefined) return joint;
  const run = nameRun(polity, date, periods, principal);
  if (run) return run.name;
  const area = new Map(atoms.map(a => [a.id, a.areaKm2]));
  let best: { km2: number; id: string; name: string } | undefined;
  for (const p of periods) {
    if (p.polity !== polity || !ownLabel(p) || !covers(p, date)) continue;
    for (const id of p.atoms) {
      const km2 = area.get(id);
      if (km2 === undefined) throw new Error(`atom ${id} is held but not in the atom list`);
      if (!best || km2 > best.km2 || (km2 === best.km2 && id < best.id)) best = { km2, id, name: p.name };
    }
  }
  return best ? best.name : null;
}

/**
 * The label of the largest atom a polity holds on `date` under any row, ruled or not, else null. For a ruler that is itself ruled then:
 * before 1907 New Zealand was a British colony and already ruled Niue and the Cook Islands, so their reveal says "Niue (New Zealand)".
 */
export function heldNameAt(polity: string, date: string, periods: Period[], atoms: Atom[]): string | null {
  const area = new Map(atoms.map(a => [a.id, a.areaKm2]));
  let best: { km2: number; id: string; name: string } | undefined;
  for (const p of periods) {
    if (p.polity !== polity || !covers(p, date)) continue;
    for (const id of p.atoms) {
      const km2 = area.get(id) ?? 0;
      if (!best || km2 > best.km2 || (km2 === best.km2 && id < best.id)) best = { km2, id, name: p.name };
    }
  }
  return best ? best.name : null;
}

/**
 * The reveal's entry for a holder on `date`: its name, its ruler's name (a ruler with no name then is a data error, never a blank), and the occupied mark.
 * A ruler that is itself ruled on `date` (a colony ruling a colony) is named by the land it holds (heldNameAt).
 */
export function labelOf(holder: Holder, date: string, periods: Period[], principal: Map<string, string>, atoms: Atom[]): Label {
  if (holder.ruler === null) return { name: holder.name, ruler: null };
  const ruler = polityNameAt(holder.ruler, date, periods, principal, atoms) ?? heldNameAt(holder.ruler, date, periods, atoms);
  if (ruler === null) throw new Error(`ruler ${holder.ruler} of ${holder.name} has no name on ${date}`);
  return holder.occupied ? { name: holder.name, ruler, occupied: true } : { name: holder.name, ruler };
}
