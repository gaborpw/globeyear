// Compiles the pre-1880 snapshots into the same play and reveal files the modern maps use (see src/compile.ts), one pair per snapshot year.
// A snapshot has no periods table and no trusted areas, so it is grouped by name and ruler, cleaned into a flat map, put on the output lattice and made simple (src/lattice.ts),
// simplified by the first step of a fixed ladder that keeps the play file under the byte limit (and repaired again, since simplifying can leave a retraced line),
// and coloured last, from the shapes actually written. Nothing here is used by a game mode yet.
import { createHash } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { geoArea } from "d3-geo";
import type { Feature, FeatureCollection, MultiPolygon } from "geojson";
import { feature, neighbors } from "topojson-client";
import type { Topology } from "topojson-client";
import { areaKm2 } from "./atoms.ts";
import { PALETTE_SIZE, colourNames } from "./colours.ts";
import { MAX_PLAY_BYTES, shuffled } from "./compile.ts";
import { encode, repaired, reshape, simplified } from "./lattice.ts";
import { realEras, realSnapshot, snapshotSource } from "./real.ts";
import { MIN_VISIBLE_KM2 } from "./spans.ts";
import { ERAS, eraOf } from "./snapshots.ts";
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
  /** Groups that lost their whole shape to snapping to the lattice or to simplification, with the area in km2 of their cleaned shape (what they would have shown). */
  leftOutGroups: Array<{ name: string | null; km2: number }>;
  /** Groups with no land left once smaller groups are drawn over them: not a loss, the land is still drawn. Area in km2 is the source's. */
  coveredGroups: Array<{ name: string | null; km2: number }>;
  covered: number;
  /** Parts dropped because d3 would read them inside out (rule 11b), for the report. */
  partsDropped: number;
  /** Every group of the snapshot: shapes + covered + leftOut. */
  groups: number;
};
export type SnapshotRow = { year: number; era: Era; features: number; groups: number; shapes: number; covered: number; coveredLargestKm2: number; leftOut: number; leftOutLargestKm2: number; keptPercent: number; bytes: number; leftOutGroups: Array<{ name: string | null; km2: number }>; coveredGroups: Array<{ name: string | null; km2: number }>; partsDropped: number };

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const UNNAMED = "\u0000unclaimed";

type Group = { key: string; name: string | null; ruler: string | null; d: number; parts: number[][][][]; km2: number; cleanKm2: number; clean?: MultiPolygon };

/** The map id a snapshot's shuffle is seeded from: "m" and the first 12 hex characters of the SHA-256 of `snapshot:<year>`. */
export const snapshotMapId = (year: number): string => `m${createHash("sha256").update(`snapshot:${year}`).digest("hex").slice(0, 12)}`;

/** The owner whose colour a group takes: its ruler if any, else its name; unnamed land has none. */
const snapshotOwnerOf = (f: { name: string | null; ruler: string | null }): string | null => f.ruler ?? f.name;

/** One group per distinct name and ruler, plus one for all unnamed land, with its parts joined into one MultiPolygon. Sorted by key, then shuffled by the map id. */
function groupsOf(snapshot: Snapshot): Group[] {
  const byKey = new Map<string, Group>();
  for (const f of snapshot.features) {
    const key = f.name === null ? UNNAMED : JSON.stringify([f.name, f.ruler]);
    let g = byKey.get(key);
    if (!g) {
      g = { key, name: f.name, ruler: f.ruler, d: f.ruler === null ? 0 : 1, parts: [], km2: 0, cleanKm2: 0 };
      byKey.set(key, g);
    }
    g.parts.push(...f.geometry.coordinates);
  }
  for (const g of byKey.values()) g.km2 = areaKm2({ type: "MultiPolygon", coordinates: g.parts });
  return shuffled([...byKey.values()].sort((a, b) => cmp(a.key, b.key)), snapshotMapId(snapshot.year));
}

/** The groups' shapes as one feature collection, each feature numbered by `g`, so the answer can be lined up with the input again. */
const collection = (shapes: MultiPolygon[]): FeatureCollection => ({ type: "FeatureCollection", features: shapes.map((geometry, g) => ({ type: "Feature", properties: { g }, geometry })) });

/** Lines a feature collection that came back from mapshaper up with the shapes that went in: undefined for a shape with nothing left. */
function aligned(out: FeatureCollection, count: number): Array<MultiPolygon | undefined> {
  const shapes: Array<MultiPolygon | undefined> = Array.from({ length: count }, () => undefined);
  for (const f of out.features) {
    const g = Number(f.properties?.g);
    if (f.geometry.type === "Polygon") shapes[g] = { type: "MultiPolygon", coordinates: [f.geometry.coordinates] };
    else if (f.geometry.type === "MultiPolygon" && f.geometry.coordinates.length > 0) shapes[g] = f.geometry;
  }
  return shapes;
}

/**
 * Cleans the groups into a flat map. `overlap-rule=min-area` gives land that two shapes both claim to the SMALLER one: the source layers a small state over a broad area,
 * and plain -clean would give it to the larger and delete the small state. Flat means draw order never matters, and borders are shared, which the colouring relies on.
 */
const clean = async (shapes: MultiPolygon[]) => aligned(await reshape(collection(shapes), "-clean overlap-rule=min-area", false), shapes.length);

const validArea = (a: number) => a > 0 && a < 2 * Math.PI;

/**
 * Colours from the geometry that is written, not from the source: two shapes are neighbours when they share a border in the finished play topology,
 * so what a player sees touching is what the colouring separates. `owners` (ruler, else name; null for unnamed land) and `d` line up with the play
 * file's geometries; owners are coloured with the shared rule, unnamed land is the neutral 8. Throws naming `label` when eight colours are not enough.
 * The era compiler (src/compile-eras.ts) colours its maps the same way.
 */
export function colourByOwner(label: string, play: Topology, owners: Array<string | null>, d: number[]): void {
  const geometries = play.objects.w.geometries!;
  const seen = new Map<string, [string, string]>();
  neighbors(geometries).forEach((list, i) => {
    const a = owners[i];
    if (a === null) return;
    for (const j of list) {
      const b = owners[j];
      if (b === null || a === b) continue;
      const pair: [string, string] = a < b ? [a, b] : [b, a];
      seen.set(JSON.stringify(pair), pair);
    }
  });
  let colours: Map<string, number>;
  try {
    colours = colourNames(owners.filter((o): o is string => o !== null), [...seen.values()].sort((p, q) => cmp(p[0], q[0]) || cmp(p[1], q[1])));
  } catch (e) {
    throw new Error(`${label}: ${(e as Error).message}`);
  }
  geometries.forEach((geometry, i) => {
    const owner = owners[i];
    geometry.properties = { c: owner === null ? PALETTE_SIZE : colours.get(owner)!, d: d[i] };
  });
}

const colourPlay = (year: number, play: Topology, kept: Array<{ g: Group }>): void =>
  colourByOwner(`snapshot ${year}`, play, kept.map(({ g }) => snapshotOwnerOf(g)), kept.map(({ g }) => g.d));

/**
 * Compiles the snapshot at one simplification step from the groups that have land (`live`, with `clean` and `cleanKm2` set) and their shapes on the lattice (`onLattice`,
 * lined up with `live`). Simplifying only removes points, so what was on the lattice and simple stays on it, but it can leave a retraced line, so the shapes are repaired
 * again. Groups whose whole shape is lost to snapping or simplification are left out and counted; losing 3000 km2 or more (MIN_VISIBLE_KM2, measured on the cleaned shape)
 * throws, because land a player could see must not vanish silently. Nothing is rounded after the repair (`encode` writes the lattice's own integers), so no part can
 * collapse later. The colours are set last, from the finished shapes.
 */
async function compileAt(snapshot: Snapshot, live: Group[], covered: Group[], onLattice: Array<MultiPolygon | undefined>, percent: number): Promise<BuiltSnapshot> {
  const have = live.map((g, i) => ({ g, shape: onLattice[i] })).filter((x): x is { g: Group; shape: MultiPolygon } => x.shape !== undefined);
  const shapes = aligned(await repaired(await simplified(collection(have.map(x => x.shape)), percent), "overlap-rule=min-area", `snapshot ${snapshot.year} at ${percent}%`), have.length);
  const dropped: Group[] = live.filter(g => !have.some(h => h.g === g));
  // A part can be simple on the lattice and still wound inside out for d3, whose edges are great circles: a thin sliver whose middle point lies on the other side of the
  // great circle between its ends than it does on the flat map. geoArea then says nearly the whole globe, and d3 would fill it. Such a part is dropped (rule 11b).
  const kept: Array<{ g: Group; shape: MultiPolygon }> = [];
  let partsDropped = 0;
  have.forEach(({ g }, i) => {
    const shape = shapes[i];
    const good = shape === undefined ? [] : shape.coordinates.filter(part => validArea(geoArea({ type: "Polygon", coordinates: part })));
    partsDropped += (shape?.coordinates.length ?? 0) - good.length;
    if (good.length === 0) dropped.push(g);
    else kept.push({ g, shape: { type: "MultiPolygon", coordinates: good } });
  });
  for (const g of dropped) {
    if (g.cleanKm2 >= MIN_VISIBLE_KM2) throw new Error(`snapshot ${snapshot.year}: ${g.name ?? "unclaimed land"} (${Math.round(g.cleanKm2)} km2) lost its whole shape at ${percent}%`);
  }
  const play = encode({ type: "FeatureCollection", features: kept.map(({ g, shape }): Feature<MultiPolygon> => ({ type: "Feature", properties: { c: 0, d: g.d }, geometry: shape })) }, "w");
  colourPlay(snapshot.year, play, kept);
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
    partsDropped,
    groups: live.length + covered.length,
  };
}

/** Builds one snapshot at the first ladder step whose play file is under MAX_PLAY_BYTES; throws naming the year when none is. */
export async function buildSnapshot(snapshot: Snapshot): Promise<BuiltSnapshot> {
  if (snapshot.features.length === 0) throw new Error(`snapshot ${snapshot.year} has no shapes`);
  const groups = groupsOf(snapshot);
  // Covered: no land left after cleaning the source's own shapes, before anything is snapped or simplified, because smaller groups lie over all of it. Their land is still drawn, under those names.
  const flat = await clean(groups.map(g => ({ type: "MultiPolygon" as const, coordinates: g.parts })));
  const live: Group[] = [];
  const covered: Group[] = [];
  groups.forEach((g, i) => {
    const shape = flat[i];
    if (shape === undefined) covered.push(g);
    else {
      g.clean = shape;
      g.cleanKm2 = areaKm2(shape);
      live.push(g);
    }
  });
  // On the lattice, once for every step of the ladder; a group that has nothing left here (a shape thinner than a lattice cell) is left out at every step.
  const onLattice = aligned(await repaired(collection(live.map(g => g.clean!)), "overlap-rule=min-area", `snapshot ${snapshot.year}`), live.length);
  for (const percent of SNAPSHOT_LADDER) {
    const built = await compileAt(snapshot, live, covered, onLattice, percent);
    if (built.shapes > 0 && Buffer.byteLength(JSON.stringify(built.play)) < MAX_PLAY_BYTES) return built;
  }
  throw new Error(`snapshot ${snapshot.year}: no step of ${SNAPSHOT_LADDER.join(", ")}% fits under ${MAX_PLAY_BYTES} bytes`);
}

/** Writes snapshots/<year>.play.json, <year>.reveal.json and index.json under `outDir` from the real files, removing only its own old folder first. */
export async function buildSnapshots(outDir: string): Promise<{ count: number; largestPlayBytes: number; rows: SnapshotRow[] }> {
  const eras = realEras();
  const years = ERAS.flatMap(era => eras[era].snapshots);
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
    rows.push({ year, era: eraOf(year, eras), features: snapshot.features.length, groups: built.groups, shapes: built.shapes, covered: built.covered, coveredLargestKm2: coveredLargest, leftOut: built.leftOut, leftOutLargestKm2: largest, keptPercent: built.percent, bytes, leftOutGroups: built.leftOutGroups, coveredGroups: built.coveredGroups, partsDropped: built.partsDropped });
  }
  const index = {
    source: snapshotSource(),
    eras: Object.fromEntries(ERAS.map(era => [era, eras[era].snapshots])),
    snapshots: rows.map(r => ({ year: r.year, era: r.era, shapes: r.shapes, covered: r.covered, coveredLargestKm2: r.coveredLargestKm2, leftOut: r.leftOut, leftOutLargestKm2: r.leftOutLargestKm2, keptPercent: r.keptPercent })),
  };
  await writeFile(join(dir, "index.json"), JSON.stringify(index));
  return { count: rows.length, largestPlayBytes, rows };
}
