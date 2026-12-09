// Clues: the short lines shown after a guess that say why the map is from its years ("East Germany (1949 to 1990)").
// Built from name runs (names.ts) of states that are visible on the span's map, then chosen so the few shown together pin the years down.
import type { Atom } from "./atoms.ts";
import { nameRun, principalAtoms } from "./names.ts";
import type { NameRun } from "./names.ts";
import type { Period } from "./periods.ts";
import { MIN_VISIBLE_KM2 } from "./spans.ts";
import type { MapSpan } from "./spans.ts";
import { FIRST_YEAR, SEAM_YEAR, lastFullYear } from "./years.ts";
import { worldAt } from "./world.ts";

export type Era = { firstYear: number; lastYear: number };
type Candidate = { run: NameRun; lo: number; hi: number; area: number };

const yearOf = (date: string) => Number(date.slice(0, 4));

/** The map years a run is on screen for: a map is the world on 31 December, so a state that ended on any earlier day is last on the previous year's map. */
function bracket(run: NameRun, era: Era): { lo: number; hi: number } {
  const lo = run.fromFloor ? era.firstYear : yearOf(run.start);
  const hi = run.end === null ? era.lastYear : run.end.endsWith("-12-31") ? yearOf(run.end) : yearOf(run.end) - 1;
  return { lo, hi };
}

/** The years in the clue are history's own, not map years, and a floor start is never printed as a founding. An occupation's own run says so ("Germany (occupied, 1945 to 1949)"). */
function text(run: NameRun): string {
  const from = yearOf(run.start);
  const mark = run.occupied ? "occupied, " : "";
  if (run.fromFloor) return `${run.name} (${mark}until ${yearOf(run.end!)})`;
  if (run.end === null) return `${run.name} (${mark}since ${from})`;
  const to = yearOf(run.end);
  return from === to ? `${run.name} (${mark}${from})` : `${run.name} (${mark}${from} to ${to})`;
}

/**
 * The years a span's clues are picked in. A span of the 1945 table's years (from SEAM_YEAR) keeps the era it had before the 1880 to 1944
 * rows came in, so its name runs stop at 1945 (the `from` of nameRun and principalAtoms, src/names.ts) and its clues read as they did:
 * "Soviet Union (until 1991)", France none. An earlier span reads from FIRST_YEAR (1880), where a state on that floor gets "until" or no clue.
 */
export function clueEra(span: MapSpan, lastYear: number = lastFullYear()): Era {
  return { firstYear: span.startYear >= SEAM_YEAR ? SEAM_YEAR : FIRST_YEAR, lastYear };
}

/**
 * Up to three clues for a span, in pick order. A state is a candidate when its principal atom's label reads the same on
 * every map of the span, it is not a floor state that never ends (says nothing), and its land is big enough to see.
 * Each pick must strictly narrow the years still possible, so a clue that adds nothing is left out.
 */
export function cluesFor(
  span: MapSpan,
  periods: Period[],
  atoms: Atom[],
  era: Era = clueEra(span),
): string[] {
  const endDay = `${span.endYear}-12-31`;
  const startDay = `${span.startYear}-12-31`;
  const principal = principalAtoms(periods, atoms, era.firstYear);
  const area = new Map(atoms.map(a => [a.id, a.areaKm2]));
  const held = new Map<string, number>();
  for (const [id, holder] of worldAt(periods, endDay)) held.set(holder.polity, (held.get(holder.polity) ?? 0) + (area.get(id) ?? 0));

  const candidates: Candidate[] = [];
  for (const polity of principal.keys()) {
    const run = nameRun(polity, endDay, periods, principal, era.firstYear);
    if (!run || run.start > startDay) continue;
    if (run.fromFloor && run.end === null) continue;
    const visible = held.get(polity) ?? 0;
    if (visible < MIN_VISIBLE_KM2) continue;
    candidates.push({ run, ...bracket(run, era), area: visible });
  }

  return pickClues(candidates.map(c => ({ text: text(c.run), name: c.run.name, lo: c.lo, hi: c.hi, area: c.area })), era);
}

/** A state that could be a clue: its text, its name (the last tie-break), the map years it is on screen for (`lo` to `hi`), and its visible land. */
export type ClueCandidate = { text: string; name: string; lo: number; hi: number; area: number };

/**
 * Up to three clues in pick order, shared by the modern maps and the older eras (src/compile-eras.ts). Each pick is the candidate that leaves the fewest years
 * still possible (then the larger land, then the name), and must strictly narrow them, so a clue that adds nothing is left out.
 */
export function pickClues(candidates: ClueCandidate[], era: Era): string[] {
  const clues: string[] = [];
  let common = { lo: era.firstYear, hi: era.lastYear };
  const left = new Set(candidates);
  while (clues.length < 3) {
    let best: { c: ClueCandidate; lo: number; hi: number } | undefined;
    for (const c of left) {
      const lo = Math.max(common.lo, c.lo);
      const hi = Math.min(common.hi, c.hi);
      if (!best) { best = { c, lo, hi }; continue; }
      const width = hi - lo;
      const bestWidth = best.hi - best.lo;
      const wins = width < bestWidth || (width === bestWidth && (c.area > best.c.area || (c.area === best.c.area && c.name < best.c.name)));
      if (wins) best = { c, lo, hi };
    }
    if (!best || best.hi - best.lo >= common.hi - common.lo) break;
    clues.push(best.c.text);
    left.delete(best.c);
    common = { lo: best.lo, hi: best.hi };
  }
  return clues;
}
