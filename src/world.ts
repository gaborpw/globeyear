// The world on a date, and the coverage check: who holds each atom on a day, and whether every atom is held by exactly one polity at each year end.
// Dates are ISO strings and compare as strings; start and end are both inclusive, and a null end means still held.
import type { Atom } from "./atoms.ts";
import { isOccupied } from "./periods.ts";
import type { Period } from "./periods.ts";
import type { NoState } from "./unclaimed.ts";
import { noStateOn } from "./unclaimed.ts";

/** Who holds an atom: its polity and name, its ruler if any, and whether the ruler is an occupier (the row's note begins `occupied;`). */
export type Holder = { polity: string; name: string; ruler: string | null; occupied: boolean };
export type Problem = { year: number; atom: string; kind: "unclaimed" | "claimed-twice" | "claimed-while-no-state"; polities: string[] };

/** Every holder of every atom on a date; the one place that decides who holds what. */
function claimsAt(periods: Period[], date: string): Map<string, Period[]> {
  const claims = new Map<string, Period[]>();
  for (const p of periods) {
    if (p.start > date || (p.end !== null && p.end < date)) continue;
    for (const atom of p.atoms) {
      const list = claims.get(atom);
      if (list) list.push(p); else claims.set(atom, [p]);
    }
  }
  return claims;
}

const politiesOf = (ps: Period[]) => ps.map(p => p.polity).sort();

/** Atom id to its holder on `date`. Throws if two periods claim one atom, so a data error never picks a winner silently. */
export function worldAt(periods: Period[], date: string): Map<string, Holder> {
  const world = new Map<string, Holder>();
  for (const [atom, ps] of claimsAt(periods, date)) {
    if (ps.length > 1) throw new Error(`claimed twice: ${atom} on ${date} by ${politiesOf(ps).join(", ")}`);
    world.set(atom, { polity: ps[0].polity, name: ps[0].name, ruler: ps[0].ruler, occupied: isOccupied(ps[0]) });
  }
  return world;
}

/**
 * Problems at each year's 31 December, from `from` to `to`: atoms nobody holds (outside `unclaimed`, and outside a `noState` entry that covers
 * that day), atoms held twice, and atoms held while a `noState` entry says no state held them.
 */
export function checkCoverage(periods: Period[], atoms: Atom[], unclaimed: string[], from: number, to: number, noState: NoState[] = []): Problem[] {
  const known = new Set(atoms.map(a => a.id));
  const unknown = [...periods.flatMap(p => p.atoms), ...unclaimed, ...noState.flatMap(e => e.atoms)].filter(id => !known.has(id)).sort();
  if (unknown.length > 0) throw new Error(`unknown atom ${unknown[0]}`);
  const left = new Set(unclaimed);
  for (const p of periods) {
    const hit = p.atoms.find(id => left.has(id));
    if (hit !== undefined) throw new Error(`unclaimed atom ${hit} is claimed by ${p.polity}`);
  }
  const ids = atoms.map(a => a.id).filter(id => !left.has(id)).sort();
  const problems: Problem[] = [];
  for (let year = from; year <= to; year++) {
    const date = `${year}-12-31`;
    const claims = claimsAt(periods, date);
    const none = noStateOn(noState, date);
    for (const atom of ids) {
      const ps = claims.get(atom) ?? [];
      if (none.has(atom)) {
        if (ps.length > 0) problems.push({ year, atom, kind: "claimed-while-no-state", polities: politiesOf(ps) });
      } else if (ps.length === 0) problems.push({ year, atom, kind: "unclaimed", polities: [] });
      else if (ps.length > 1) problems.push({ year, atom, kind: "claimed-twice", polities: politiesOf(ps) });
    }
  }
  return problems;
}

/** One line per problem, `year atom kind polities`, for the first `limit`, then `... and N more`; empty for none. A failing gate prints this so the atoms and years to fix are named. */
export function describeProblems(problems: Problem[], limit = 20): string {
  const lines = problems.slice(0, limit).map(p => [p.year, p.atom, p.kind, p.polities.join(",")].filter(s => s !== "").join(" "));
  if (problems.length > limit) lines.push(`... and ${problems.length - limit} more`);
  return lines.join("\n");
}
