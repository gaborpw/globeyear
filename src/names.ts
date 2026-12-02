// Names: which atom stands for a state itself, and how long the label on it has read the same.
// A polity slug can carry several names at once (Denmark's own atom is "Denmark", its Greenland atom is "Greenland"), so a name
// is only ever read off the polity's principal atom. The clue builder (clues.ts) uses the runs; ruler labels use polityNameAt.
import type { Atom } from "./atoms.ts";
import type { Period } from "./periods.ts";

export type NameRun = { name: string; start: string; end: string | null; fromFloor: boolean };

const DAY_MS = 86_400_000;

/** The date `n` days from `date`, in UTC so a month end or a leap day is exact. */
function shiftDay(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

const isFloor = (p: Period) => p.note.startsWith("floor;");
const covers = (p: Period, date: string) => p.start <= date && (p.end === null || p.end >= date);

/**
 * polity -> the atom that stands for the state itself: among its rows with no ruler, the atom of the earliest start,
 * then the larger area, then the smaller id (plain string order). Years as someone's colony never count, so a territory
 * that later becomes a state still gets its own atom. A polity that is never without a ruler has no entry.
 */
export function principalAtoms(periods: Period[], atoms: Atom[]): Map<string, string> {
  const area = new Map(atoms.map(a => [a.id, a.areaKm2]));
  const best = new Map<string, { start: string; km2: number; id: string }>();
  for (const p of periods) {
    if (p.ruler !== null) continue;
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
 * "United Arab Republic"). Only rows whose own polity has this atom as its principal one are label rows, so a territory
 * held under the state's polity can never lend its name. Undefined when this polity has no principal atom or does not hold it on `date`.
 */
export function nameRun(polity: string, date: string, periods: Period[], principal: Map<string, string>): NameRun | undefined {
  const atom = principal.get(polity);
  if (atom === undefined) return undefined;
  const labels = periods.filter(p => p.ruler === null && p.atoms.includes(atom) && principal.get(p.polity) === atom);
  const here = labels.find(p => p.polity === polity && covers(p, date));
  if (!here) return undefined;
  let first = here;
  for (let prev = labels.find(p => p.name === first.name && p.end === shiftDay(first.start, -1)); prev; prev = labels.find(p => p.name === first.name && p.end === shiftDay(first.start, -1))) first = prev;
  let last = here;
  while (last.end !== null) {
    const day = shiftDay(last.end, 1);
    const next = labels.find(p => p.name === last.name && p.start === day);
    if (!next) break;
    last = next;
  }
  return { name: here.name, start: first.start, end: last.end, fromFloor: isFloor(first) };
}

/** The name a polity goes by on `date`, for labelling a ruler: its principal atom's label, else the label of the largest atom it holds without a ruler, else null. */
export function polityNameAt(polity: string, date: string, periods: Period[], principal: Map<string, string>, atoms: Atom[]): string | null {
  const run = nameRun(polity, date, periods, principal);
  if (run) return run.name;
  const area = new Map(atoms.map(a => [a.id, a.areaKm2]));
  let best: { km2: number; id: string; name: string } | undefined;
  for (const p of periods) {
    if (p.polity !== polity || p.ruler !== null || !covers(p, date)) continue;
    for (const id of p.atoms) {
      const km2 = area.get(id);
      if (km2 === undefined) throw new Error(`atom ${id} is held but not in the atom list`);
      if (!best || km2 > best.km2 || (km2 === best.km2 && id < best.id)) best = { km2, id, name: p.name };
    }
  }
  return best ? best.name : null;
}
