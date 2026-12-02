// Prints one tab-separated line per atom (id, name, parent, region or "unclaimed", area in km²), sorted by region, parent, id.
// An argument keeps only lines containing it, case-insensitive: `node scripts/list-atoms.ts DEU`. The research tasks use it to find atom ids.
import { REGIONS } from "../src/regions.ts";
import { hasSources, realAtoms, realRegions, unclaimedIds } from "../src/real.ts";

if (!hasSources()) {
  console.error("sources missing: run npm run fetch");
  process.exit(1);
}

const regions = realRegions();
const unclaimed = new Set(unclaimedIds());
const regionOf = (id: string, parent: string): string =>
  unclaimed.has(id) ? "unclaimed" : (REGIONS.find((r) => regions[r].includes(parent)) ?? "no region");

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const rows = realAtoms()
  .map((a) => ({ ...a, region: regionOf(a.id, a.parent) }))
  .sort((a, b) => cmp(a.region, b.region) || cmp(a.parent, b.parent) || cmp(a.id, b.id));

const filter = process.argv[2]?.toLowerCase();
for (const a of rows) {
  const line = [a.id, a.name, a.parent, a.region, Math.round(a.areaKm2)].join("\t");
  if (filter === undefined || line.toLowerCase().includes(filter)) console.log(line);
}
