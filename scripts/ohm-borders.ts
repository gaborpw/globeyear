// Drafting aid for cuts: writes the land borders between OpenHistoricalMap's country boundaries live on 31 December of a year, as GeoJSON lines.
// Not part of the build. Usage: node scripts/ohm-borders.ts <year 1880-1944> <out.geojson> [west,south,east,north]
// It asks OpenHistoricalMap's Overpass server three questions (every country boundary's tags; the live ones' geometry, inside the box if one
// is given; their ways' tags), keeps CC0 land borders only (src/ohm.ts), and keeps only the stretches over Natural Earth land, judged on the
// 0.1-degree grid of src/raster.ts, so the ends near a coast are rough. It needs the sources (npm run fetch). Behind a proxy, run it with
// NODE_USE_ENV_PROXY=1. Every line it writes still has to be checked against a dated source before it goes into data/cuts.geojson.
import { writeFileSync } from "node:fs";
import type { MultiPolygon } from "geojson";
import { COUNTRY_TAGS_QUERY, landBorders, liveOn, overpassQueries, parseBorderArgs, usableLicence } from "../src/ohm.ts";
import type { OhmRelation } from "../src/ohm.ts";
import { CELLS_PER_DEGREE, GRID_H, GRID_W, rasterise } from "../src/raster.ts";
import { realCollections } from "../src/real.ts";

const ENDPOINT = "https://overpass-api.openhistoricalmap.org/api/interpreter";

async function overpass(query: string): Promise<Array<Record<string, unknown>>> {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "globeyear-data ohm-borders" },
    body: new URLSearchParams({ data: query }),
    signal: AbortSignal.timeout(15 * 60_000),
  });
  if (!res.ok) throw new Error(`Overpass answered ${res.status}: it may be busy; try again in a few minutes`);
  // A busy or timed-out server can answer 200 with an XML error page; say so instead of a JSON parse error.
  const text = await res.text();
  try {
    return (JSON.parse(text) as { elements: Array<Record<string, unknown>> }).elements;
  } catch {
    const remark = /<remark>\s*([^<]{0,200})/.exec(text)?.[1]?.trim();
    throw new Error(`Overpass did not answer with JSON${remark ? ` (${remark})` : ""}: it may be busy; try again in a few minutes`);
  }
}

let args: ReturnType<typeof parseBorderArgs>;
try {
  args = parseBorderArgs(process.argv.slice(2));
} catch (e) {
  console.error((e as Error).message);
  process.exit(2);
}
const date = `${args.year}-12-31`;

// Natural Earth land on the grid, without Antarctica.
const land = new Uint8Array(GRID_W * GRID_H);
for (const f of realCollections().admin0.features) {
  if (f.properties?.ADM0_A3 === "ATA" || !f.geometry) continue;
  const g: MultiPolygon | null = f.geometry.type === "Polygon" ? { type: "MultiPolygon", coordinates: [f.geometry.coordinates] } : f.geometry.type === "MultiPolygon" ? f.geometry : null;
  if (!g) continue;
  const runs = rasterise(g);
  for (let k = 0; k < runs.length; k += 3) land.fill(1, runs[k] * GRID_W + runs[k + 1], runs[k] * GRID_W + runs[k + 2]);
}
const isLand = (lon: number, lat: number) => {
  const i = Math.min(GRID_W - 1, Math.max(0, Math.floor((lon + 180) * CELLS_PER_DEGREE)));
  const j = Math.min(GRID_H - 1, Math.max(0, Math.floor((lat + 90) * CELLS_PER_DEGREE)));
  return land[j * GRID_W + i] === 1;
};

async function main(): Promise<void> {
  const all = await overpass(COUNTRY_TAGS_QUERY);
  const ids = all
    .filter(e => e.type === "relation")
    .filter(e => {
      const tags = (e.tags ?? {}) as Record<string, string>;
      return usableLicence(tags.license) && liveOn(tags, date).live;
    })
    .map(e => Number(e.id));
  console.log(`${ids.length} of ${all.length} country boundaries live on ${date}`);
  if (ids.length === 0) return;
  const q = overpassQueries(ids, args.bbox);
  const relations = (await overpass(q.geometry)).filter(e => e.type === "relation") as unknown as OhmRelation[];
  const wayTags = new Map((await overpass(q.wayTags)).filter(e => e.type === "way").map(e => [Number(e.id), (e.tags ?? {}) as Record<string, string>]));
  const borders = landBorders(relations, wayTags, date, isLand);
  writeFileSync(args.out, JSON.stringify(borders));
  const flagged = borders.features.filter(f => f.properties.check.length > 0).length;
  const uncertain = borders.features.filter(f => f.properties.uncertain).length;
  console.log(`${borders.features.length} land border lines written to ${args.out}; ${flagged} to check for their source, ${uncertain} with uncertain dates`);
}

// Network failures are expected (a busy server), so they end with a plain message, not a stack trace.
main().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
