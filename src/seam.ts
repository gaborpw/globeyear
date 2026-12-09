// The seam at 1945 (docs/1880-1944-plan.md, section 4): the 1880 to 1944 rows meet the 1945 table, whose rule is recognised borders, not
// who held the land. Two checks: every atom has exactly one holder on every day of 1945, so a row that starts inside 1945 has a predecessor
// ending the day before (the coverage gate looks only at 31 December), and the list of atoms whose holder on 31 December 1944 differs from
// the one on 31 December 1945, for a reviewer to tell history from a seam in the data. `node scripts/seam-report.ts` prints the list.
import type { Atom } from "./atoms.ts";
import type { Period } from "./periods.ts";
import type { NoState } from "./unclaimed.ts";
import { noStateOn } from "./unclaimed.ts";
import type { Holder } from "./world.ts";
import { worldAt } from "./world.ts";
import { SEAM_YEAR } from "./years.ts";

/** One atom whose holder differs between the two year ends: `before` on 31 December of SEAM_YEAR - 1, `after` on 31 December of SEAM_YEAR. */
export type SeamChange = { atom: string; km2: number; before: string | null; after: string | null };

const DAY_MS = 86_400_000;

/** A holder as the report writes it: `polity/ruler "Name"`, with ` occupied` for an occupation. */
export function holderText(h: Holder | undefined): string | null {
  if (h === undefined) return null;
  return `${h.polity}${h.ruler === null ? "" : `/${h.ruler}`}${h.occupied ? " occupied" : ""} "${h.name}"`;
}

/**
 * Atoms with no holder on some day of SEAM_YEAR, or of 31 December before it, outside `unclaimed` and outside a `noState` entry for that day:
 * `<date> <atom>`, the first day of each gap only. An atom held twice on a day throws (worldAt).
 */
export function seamGaps(periods: Period[], atoms: Atom[], unclaimed: string[], noState: NoState[] = []): string[] {
  const left = new Set(unclaimed);
  const ids = atoms.map(a => a.id).filter(id => !left.has(id));
  const gaps: string[] = [];
  const open = new Set<string>();
  const first = Date.parse(`${SEAM_YEAR - 1}-12-31T00:00:00Z`);
  const last = Date.parse(`${SEAM_YEAR}-12-31T00:00:00Z`);
  for (let t = first; t <= last; t += DAY_MS) {
    const date = new Date(t).toISOString().slice(0, 10);
    const world = worldAt(periods, date);
    const none = noStateOn(noState, date);
    for (const id of ids) {
      if (world.has(id) || none.has(id)) open.delete(id);
      else if (!open.has(id)) {
        open.add(id);
        gaps.push(`${date} ${id}`);
      }
    }
  }
  return gaps;
}

/** Every atom whose holder (polity, ruler, name or occupied mark) differs between 31 December of SEAM_YEAR - 1 and of SEAM_YEAR, by atom id. */
export function seamChanges(periods: Period[], atoms: Atom[]): SeamChange[] {
  const before = worldAt(periods, `${SEAM_YEAR - 1}-12-31`);
  const after = worldAt(periods, `${SEAM_YEAR}-12-31`);
  const out: SeamChange[] = [];
  for (const a of [...atoms].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))) {
    const b = holderText(before.get(a.id));
    const c = holderText(after.get(a.id));
    if (b !== c) out.push({ atom: a.id, km2: Math.round(a.areaKm2), before: b, after: c });
  }
  return out;
}

/** The changes grouped by `before -> after`, biggest land first: one line each, with the land in km2 and the atoms (all of them up to four). */
export function seamReport(changes: SeamChange[]): string[] {
  const groups = new Map<string, { km2: number; atoms: string[] }>();
  for (const c of changes) {
    const key = `${c.before ?? "(no holder)"} -> ${c.after ?? "(no holder)"}`;
    const g = groups.get(key) ?? { km2: 0, atoms: [] };
    g.km2 += c.km2;
    g.atoms.push(c.atom);
    groups.set(key, g);
  }
  return [...groups]
    .sort((x, y) => y[1].km2 - x[1].km2 || (x[0] < y[0] ? -1 : 1))
    .map(([key, g]) => `${String(g.km2).padStart(9)} km2  ${key}  [${g.atoms.length <= 4 ? g.atoms.join(", ") : `${g.atoms.length} atoms`}]`);
}
