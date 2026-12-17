// Helpers for the fact tests the research tasks write: who held an atom on a 31 December, whether a polity existed, whether a region is fully covered,
// and who holds a place on a Cliopatria map.
import { holdingsIn } from "../../src/cliopatria.ts";
import type { ClioRow, Realm } from "../../src/cliopatria.ts";
import { CELLS_PER_DEGREE, rasterise } from "../../src/raster.ts";
import type { Problem } from "../../src/world.ts";
import { checkCoverage, worldAt } from "../../src/world.ts";
import type { Holder } from "../../src/world.ts";
import { atomsOfRegion } from "../../src/regions.ts";
import type { Region } from "../../src/regions.ts";
import { labelOf, principalAtoms } from "../../src/names.ts";
import type { Label } from "../../src/names.ts";
import { noStateEntries, realAtoms, realPeriods, realRegions, unclaimedIds } from "../../src/real.ts";
import { coverageFrom, lastFullYear } from "../../src/years.ts";

/** Who held `atom` on 31 December of `year`, or nothing. */
export function holder(year: number, atom: string): Holder | undefined {
  return worldAt(realPeriods(), `${year}-12-31`).get(atom);
}

/** What the player reads on the shape that holds `atom` on 31 December of `year`, as the reveal file gives it (name, ruler's name, occupied), or nothing. */
export function label(year: number, atom: string): Label | undefined {
  const date = `${year}-12-31`;
  const h = worldAt(realPeriods(), date).get(atom);
  return h && labelOf(h, date, realPeriods(), principalAtoms(realPeriods(), realAtoms()), realAtoms());
}

/** True when some atom is held by `polity` on 31 December of `year`. */
export function exists(year: number, polity: string): boolean {
  for (const h of worldAt(realPeriods(), `${year}-12-31`).values()) if (h.polity === polity) return true;
  return false;
}

/** Coverage problems for one region's atoms from its first year (1880 once the region is in REGIONS_FROM_EARLIEST, else 1945) to the newest full year. */
export function regionCoverage(region: Region): Problem[] {
  const atoms = atomsOfRegion(region, realAtoms(), realRegions());
  const ids = new Set(atoms.map((a) => a.id));
  // checkCoverage rejects atoms it doesn't know, so each period is cut down to this region's atoms first.
  const periods = realPeriods()
    .map((p) => ({ ...p, atoms: p.atoms.filter((id) => ids.has(id)) }))
    .filter((p) => p.atoms.length > 0);
  const noState = noStateEntries()
    .map((e) => ({ ...e, atoms: e.atoms.filter((id) => ids.has(id)) }))
    .filter((e) => e.atoms.length > 0);
  return checkCoverage(periods, atoms, unclaimedIds().filter((id) => ids.has(id)), coverageFrom(region), lastFullYear(), noState);
}

/** Name and ruler of the Cliopatria polity holding the grid cell of [lon, lat] in `year`: the smallest holding that covers it, as the compiler draws it. */
export function cliopatriaHolder(rows: ClioRow[], realms: Realm[], year: number, [lon, lat]: [number, number]): [string, string | null] | undefined {
  const j = Math.floor((lat + 90) * CELLS_PER_DEGREE), i = Math.floor((lon + 180) * CELLS_PER_DEGREE);
  const covering = holdingsIn(rows, year, realms).filter(h => {
    const runs = rasterise(h.geometry);
    for (let k = 0; k < runs.length; k += 3) if (runs[k] === j && runs[k + 1] <= i && i < runs[k + 2]) return true;
    return false;
  });
  const h = covering.at(-1);
  return h && [h.name, h.ruler];
}
