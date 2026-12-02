// Compiles the pre-1880 snapshots into the same play and reveal files the modern maps use (see src/compile.ts), one pair per snapshot year.
// A snapshot has no periods table and no trusted areas, so it is grouped by name and ruler, coloured per snapshot with the shared colour rule,
// and simplified by the first step of a fixed ladder that keeps the play file under the byte limit. Nothing here is used by a game mode yet.
import { createHash } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { geoArea } from "d3-geo";
import type { Feature, FeatureCollection, MultiPolygon } from "geojson";
import mapshaper from "mapshaper";
import { feature, neighbors } from "topojson-client";
import type { Topology } from "topojson-client";
import { topology } from "topojson-server";
import { areaKm2 } from "./atoms.ts";
import { PALETTE_SIZE, colourNames } from "./colours.ts";
import { MAX_PLAY_BYTES, QUANTIZATION, shuffled } from "./compile.ts";
import { realEras, realSnapshot, snapshotSource } from "./real.ts";
import { MIN_VISIBLE_KM2 } from "./spans.ts";
import { eraOf } from "./snapshots.ts";
import type { Era, Snapshot } from "./snapshots.ts";

/** Shares of the points mapshaper keeps, tried in this order; a snapshot takes the first that fits under MAX_PLAY_BYTES. */
export const SNAPSHOT_LADDER = [100, 60, 40, 25, 15, 10, 6, 4, 2.5, 1.5, 1];

export type BuiltSnapshot = {
  year: number;
  play: Topology;
  reveal: { names: Array<{ name: string | null; ruler: string | null }> };
  percent: number;
  shapes: number;
  leftOut: number;
  /** Groups that lost their whole shape to simplification or quantization, with the area in km2 of their cleaned shape (what they would have shown). */
  leftOutGroups: Array<{ name: string | null; km2: number }>;
  /** Groups with no land left once smaller groups are drawn over them: not a loss, the land is still drawn. Area in km2 is the source's. */
  coveredGroups: Array<{ name: string | null; km2: number }>;
  covered: number;
  /** Every group of the snapshot: shapes + covered + leftOut. */
  groups: number;
};
export type SnapshotRow = { year: number; era: Era; features: number; groups: number; shapes: number; covered: number; coveredLargestKm2: number; leftOut: number; leftOutLargestKm2: number; keptPercent: number; bytes: number; leftOutGroups: Array<{ name: string | null; km2: number }>; coveredGroups: Array<{ name: string | null; km2: number }> };

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const UNNAMED = "\u0000unclaimed";

type Group = { key: string; name: string | null; ruler: string | null; c: number; d: number; parts: number[][][][]; km2: number; cleanKm2: number };

/** The map id a snapshot's shuffle is seeded from: "m" and the first 12 hex characters of the SHA-256 of `snapshot:<year>`. */
export const snapshotMapId = (year: number): string => `m${createHash("sha256").update(`snapshot:${year}`).digest("hex").slice(0, 12)}`;

/** The owner whose colour a feature takes: its ruler if any, else its name; unnamed land has none. */
const ownerOf = (f: { name: string | null; ruler: string | null }): string | null => f.ruler ?? f.name;

/**
 * Owners that touch, found on the snapshot's own quantized topology. Hand-drawn borders share exact points only sometimes,
 * so two polities that touch on the real map may not be found here and may end up with one colour; that is accepted for these eras.
 */
function ownerNeighbours(snapshot: Snapshot): Array<[string, string]> {
  const fc: FeatureCollection = { type: "FeatureCollection", features: snapshot.features.map((f, i) => ({ type: "Feature", properties: { i }, geometry: f.geometry })) };
  const geometries = topology({ s: fc }, QUANTIZATION).objects.s.geometries!;
  const seen = new Map<string, [string, string]>();
  neighbors(geometries).forEach((list, i) => {
    const a = ownerOf(snapshot.features[i]);
    if (a === null) return;
    for (const j of list) {
      const b = ownerOf(snapshot.features[j]);
      if (b === null || a === b) continue;
      const pair: [string, string] = a < b ? [a, b] : [b, a];
      seen.set(JSON.stringify(pair), pair);
    }
  });
  return [...seen.values()].sort((p, q) => cmp(p[0], q[0]) || cmp(p[1], q[1]));
}

/** One group per distinct name and ruler, plus one for all unnamed land, each with its colour and its parts joined into one MultiPolygon. Sorted by key, then shuffled by the map id. */
function groupsOf(snapshot: Snapshot): Group[] {
  const colours = colourNames(
    snapshot.features.map(ownerOf).filter((o): o is string => o !== null),
    ownerNeighbours(snapshot),
  );
  const byKey = new Map<string, Group>();
  for (const f of snapshot.features) {
    const key = f.name === null ? UNNAMED : JSON.stringify([f.name, f.ruler]);
    let g = byKey.get(key);
    if (!g) {
      const owner = ownerOf(f);
      g = { key, name: f.name, ruler: f.ruler, c: owner === null ? PALETTE_SIZE : colours.get(owner)!, d: f.ruler === null ? 0 : 1, parts: [], km2: 0, cleanKm2: 0 };
      byKey.set(key, g);
    }
    g.parts.push(...f.geometry.coordinates);
  }
  for (const g of byKey.values()) g.km2 = areaKm2({ type: "MultiPolygon", coordinates: g.parts });
  return shuffled([...byKey.values()].sort((a, b) => cmp(a.key, b.key)), snapshotMapId(snapshot.year));
}

/**
 * Cleans every group's shape at once and, with a percentage, simplifies it, so shared borders stay consistent; undefined for a group with no shape left.
 * `overlap-rule=min-area` gives land that two shapes both claim to the SMALLER one: the source layers a small state over a broad area, and plain -clean
 * would give it to the larger and delete the small state. The result is flat (no overlaps), so draw order never matters.
 */
async function cleaned(groups: Group[], percent: number | null): Promise<Array<MultiPolygon | undefined>> {
  const fc: FeatureCollection = {
    type: "FeatureCollection",
    features: groups.map((g, i) => ({ type: "Feature", properties: { g: i }, geometry: { type: "MultiPolygon", coordinates: g.parts } })),
  };
  const simplify = percent === null ? "" : ` -simplify ${percent}% keep-shapes`;
  // -quiet keeps mapshaper from printing.
  // TopoJSON out, not GeoJSON: mapshaper's GeoJSON writer winds outer rings the other way round from d3, which would draw each shape as the whole globe minus itself;
  // topojson-client's feature() below keeps the winding d3 wants.
  const out = await mapshaper.applyCommands(`-quiet -i in.json -clean overlap-rule=min-area${simplify} -o format=topojson no-quantization out.json`, { "in.json": JSON.stringify(fc) });
  const result = JSON.parse(String(out["out.json"])) as Topology;
  const shapes: Array<MultiPolygon | undefined> = groups.map(() => undefined);
  for (const g of result.objects[Object.keys(result.objects)[0]].geometries!) {
    if (g.type === "null" || g.arcs === undefined) continue;
    const geometry = (feature(result, g) as Feature).geometry;
    if (geometry === null) continue;
    const i = Number(g.properties?.g);
    if (geometry.type === "Polygon") shapes[i] = { type: "MultiPolygon", coordinates: [geometry.coordinates] };
    else if (geometry.type === "MultiPolygon" && geometry.coordinates.length > 0) shapes[i] = geometry;
  }
  return shapes;
}

const validArea = (a: number) => a > 0 && a < 2 * Math.PI;

/**
 * Compiles the snapshot at one simplification step from the groups that have land (`live`, with `cleanKm2` set). Groups whose whole shape is lost
 * to simplification or quantization are left out and counted; losing 3000 km2 or more (MIN_VISIBLE_KM2, measured on the cleaned shape) throws,
 * because land a player could see must not vanish silently.
 * Quantization to the play file's grid collapses a part smaller than a cell to a ring of zero area, or winds it the wrong way so d3 reads it as the whole globe
 * minus a speck; so after quantizing, every part whose own area is not strictly between 0 and 2*pi is dropped, and the file is built again until none is left.
 * Each pass either drops something or ends, so this ends.
 */
async function compileAt(snapshot: Snapshot, live: Group[], covered: Group[], percent: number): Promise<BuiltSnapshot> {
  const shapes = await cleaned(live, percent);
  let kept = live.map((g, i) => ({ g, shape: shapes[i] })).filter((x): x is { g: Group; shape: MultiPolygon } => x.shape !== undefined);
  const dropped: Group[] = live.filter((_, i) => shapes[i] === undefined);
  for (;;) {
    const features: Feature<MultiPolygon>[] = kept.map(({ g, shape }) => ({ type: "Feature", properties: { c: g.c, d: g.d }, geometry: shape }));
    const play = topology({ w: { type: "FeatureCollection", features } }, QUANTIZATION);
    let changed = false;
    const next: typeof kept = [];
    play.objects.w.geometries!.forEach((geometry, i) => {
      const f = (feature(play, geometry) as Feature).geometry;
      const parts = f === null ? [] : f.type === "Polygon" ? [f.coordinates] : f.type === "MultiPolygon" ? f.coordinates : [];
      const good = parts.filter(c => validArea(geoArea({ type: "Polygon", coordinates: c })));
      if (good.length === parts.length && good.length > 0) {
        next.push(kept[i]);
        return;
      }
      changed = true;
      if (good.length === 0) dropped.push(kept[i].g);
      else next.push({ g: kept[i].g, shape: { type: "MultiPolygon", coordinates: good } });
    });
    if (!changed) {
      for (const g of dropped) {
        if (g.cleanKm2 >= MIN_VISIBLE_KM2) throw new Error(`snapshot ${snapshot.year}: ${g.name ?? "unclaimed land"} (${Math.round(g.cleanKm2)} km2) lost its whole shape at ${percent}%`);
      }
      return {
        year: snapshot.year,
        play,
        reveal: { names: kept.map(({ g }) => ({ name: g.name, ruler: g.ruler })) },
        percent,
        shapes: kept.length,
        leftOut: dropped.length,
        leftOutGroups: dropped.map(g => ({ name: g.name, km2: g.cleanKm2 })),
        coveredGroups: covered.map(g => ({ name: g.name, km2: g.km2 })),
        covered: covered.length,
        groups: live.length + covered.length,
      };
    }
    kept = next;
  }
}

/** Builds one snapshot at the first ladder step whose play file is under MAX_PLAY_BYTES; throws naming the year when none is. */
export async function buildSnapshot(snapshot: Snapshot): Promise<BuiltSnapshot> {
  if (snapshot.features.length === 0) throw new Error(`snapshot ${snapshot.year} has no shapes`);
  const groups = groupsOf(snapshot);
  // Covered: no land left after cleaning, with no simplification yet, because smaller groups lie over all of it. Their land is still drawn, under those names.
  const flat = await cleaned(groups, null);
  const live: Group[] = [];
  const covered: Group[] = [];
  groups.forEach((g, i) => {
    const shape = flat[i];
    if (shape === undefined) covered.push(g);
    else {
      g.cleanKm2 = areaKm2(shape);
      live.push(g);
    }
  });
  for (const percent of SNAPSHOT_LADDER) {
    const built = await compileAt(snapshot, live, covered, percent);
    if (built.shapes > 0 && Buffer.byteLength(JSON.stringify(built.play)) < MAX_PLAY_BYTES) return built;
  }
  throw new Error(`snapshot ${snapshot.year}: no step of ${SNAPSHOT_LADDER.join(", ")}% fits under ${MAX_PLAY_BYTES} bytes`);
}

/** Writes snapshots/<year>.play.json, <year>.reveal.json and index.json under `outDir` from the real files, removing only its own old folder first. */
export async function buildSnapshots(outDir: string): Promise<{ count: number; largestPlayBytes: number; rows: SnapshotRow[] }> {
  const eras = realEras();
  const years = Object.values(eras).flat().sort((a, b) => a - b);
  const dir = join(outDir, "snapshots");
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const rows: SnapshotRow[] = [];
  let largestPlayBytes = 0;
  for (const year of years) {
    const snapshot = realSnapshot(year);
    const built = await buildSnapshot(snapshot);
    const play = JSON.stringify(built.play);
    const bytes = Buffer.byteLength(play);
    largestPlayBytes = Math.max(largestPlayBytes, bytes);
    await writeFile(join(dir, `${year}.play.json`), play);
    await writeFile(join(dir, `${year}.reveal.json`), JSON.stringify(built.reveal));
    const largest = Math.round(Math.max(0, ...built.leftOutGroups.map(g => g.km2)));
    const coveredLargest = Math.round(Math.max(0, ...built.coveredGroups.map(g => g.km2)));
    rows.push({ year, era: eraOf(year), features: snapshot.features.length, groups: built.groups, shapes: built.shapes, covered: built.covered, coveredLargestKm2: coveredLargest, leftOut: built.leftOut, leftOutLargestKm2: largest, keptPercent: built.percent, bytes, leftOutGroups: built.leftOutGroups, coveredGroups: built.coveredGroups });
  }
  const index = {
    source: snapshotSource(),
    eras,
    snapshots: rows.map(r => ({ year: r.year, era: r.era, shapes: r.shapes, covered: r.covered, coveredLargestKm2: r.coveredLargestKm2, leftOut: r.leftOut, leftOutLargestKm2: r.leftOutLargestKm2, keptPercent: r.keptPercent })),
  };
  await writeFile(join(dir, "index.json"), JSON.stringify(index));
  return { count: rows.length, largestPlayBytes, rows };
}
