// Regions: which of four research regions each Natural Earth country code belongs to, so each research task owns a disjoint set of atoms.
// An atom belongs to the region of its parent code; the parents of the unclaimed atoms are in no region.
import type { Atom } from "./atoms.ts";

export type Region = "europe-ussr" | "africa" | "asia-middle-east" | "americas-oceania";
export const REGIONS: Region[] = ["europe-ussr", "africa", "asia-middle-east", "americas-oceania"];

const ADM0 = /^[A-Z0-9]{3}$/;

/** Checks the shape of data/regions.json: exactly the four region keys, each a list of three-character ADM0_A3 codes. */
export function loadRegions(json: unknown): Record<Region, string[]> {
  if (typeof json !== "object" || json === null || Array.isArray(json)) throw new Error("regions: expected an object");
  const obj = json as Record<string, unknown>;
  const unknown = Object.keys(obj).filter((k) => !(REGIONS as string[]).includes(k));
  if (unknown.length > 0) throw new Error(`regions: unknown region ${unknown.join(", ")}`);
  const out = {} as Record<Region, string[]>;
  for (const region of REGIONS) {
    const list = obj[region];
    if (!Array.isArray(list)) throw new Error(`regions: ${region} is missing or not a list`);
    for (const code of list) {
      if (typeof code !== "string" || !ADM0.test(code)) throw new Error(`regions: ${region} has a malformed code ${JSON.stringify(code)}`);
    }
    out[region] = list as string[];
  }
  return out;
}

/** The atoms whose parent country code is in the region, in id order. */
export function atomsOfRegion(region: Region, atoms: Atom[], regions: Record<Region, string[]>): Atom[] {
  const codes = new Set(regions[region]);
  return atoms.filter((a) => codes.has(a.parent)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Every way the region lists disagree with the atoms, sorted. Empty means each code is in exactly one region and the unclaimed parents in none. */
export function checkRegions(regions: Record<Region, string[]>, atoms: Atom[], unclaimed: string[]): string[] {
  const known = new Set(atoms.map((a) => a.parent));
  const left = new Set(unclaimed);
  const claimable = new Set(atoms.filter((a) => !left.has(a.id)).map((a) => a.parent));
  const homes = new Map<string, Region[]>();
  for (const region of REGIONS) {
    for (const code of new Set(regions[region])) homes.set(code, [...(homes.get(code) ?? []), region]);
  }
  const problems: string[] = [];
  for (const [code, rs] of homes) {
    if (!known.has(code)) problems.push(`${code} is not a Natural Earth code`);
    else if (!claimable.has(code)) for (const r of rs) problems.push(`${code} is unclaimed but listed in ${r}`);
    else if (rs.length > 1) problems.push(`${code} in two regions: ${[...rs].sort().join(", ")}`);
  }
  for (const code of claimable) if (!homes.has(code)) problems.push(`${code} in no region`);
  return problems.sort();
}
