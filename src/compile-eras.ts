// Compiles the three older eras from Cliopatria (CC BY 4.0) into the same play and reveal files the modern maps use (src/compile.ts), one pair per distinct
// map, with an index per era: dist/eras/<era>/maps/<id>.play.json, <id>.reveal.json and dist/eras/<era>/index.json.
//
// How, per era (bounds in data/eras.json):
// 1. Tiles. Every plain polity row that lives in the era and Natural Earth's land (public domain) are cut into a mosaic (mapshaper -mosaic): pieces
//    that are each covered by the same set of rows. A piece that no land covers is Cliopatria land on Natural Earth's sea,
//    and is dropped: that is the clip to one coastline. A land piece that no row covers is land with no recorded polity, drawn in the neutral colour.
//    The tiles play the part of the modern build's atoms: they are repaired, simplified ONCE and repaired again, and every map of the era is merged
//    from that one layer, so two maps never disagree about a border they share.
// 2. Spans. src/cliopatria-spans.ts finds the distinct maps (a new one when a piece of at least MIN_VISIBLE_KM2 changes holder), with the empires table
//    (data/cliopatria-realms.json) setting rulers. Each span's map is drawn as the world of its first year.
// 3. Maps. In that year each tile goes to the smallest live row that covers it (the rule the span counting and the snapshot compiler use), grouped by
//    name and ruler; a colony takes its ruler's colour in the tint (`d` 1), and colours come from the finished shapes (colourByOwner).
// 4. Ids. A map id is hashed from its world, the live rows with their rulers, so a world that returns keeps its id (as src/spans.ts does for atoms).
// 5. Clues. Up to three "Name (from to to)" lines from Cliopatria's rows, chosen as the modern clues are (pickClues).
import { createHash } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { geoArea, geoLength } from "d3-geo";
import type { Feature, FeatureCollection, MultiPolygon } from "geojson";
import mapshaper from "mapshaper";
import { feature, merge } from "topojson-client";
import type { Topology } from "topojson-client";
import { topology } from "topojson-server";
import { aliasesFor } from "./aliases.ts";
import type { Released } from "./aliases.ts";
import { areaKm2 } from "./atoms.ts";
import { holdingsIn } from "./cliopatria.ts";
import type { ClioRow, Realm } from "./cliopatria.ts";
import { Painter, clioSpans } from "./cliopatria-spans.ts";
import type { ClioSpan } from "./cliopatria-spans.ts";
import { pickClues } from "./clues.ts";
import { colourByOwner } from "./compile-snapshots.ts";
import { MAX_PLAY_BYTES, shuffled } from "./compile.ts";
import { encode, repaired, simplified } from "./lattice.ts";
import { MIN_VISIBLE_KM2 } from "./spans.ts";
import { ERAS } from "./snapshots.ts";
import type { Era, Eras } from "./snapshots.ts";

/** Share of the tile layer's points mapshaper keeps, as the modern atoms once did (12%, now SIMPLIFY_INTERVAL_M). Each map is simplified again after merging (ERA_MAP_LADDER). */
export const ERA_SIMPLIFY_PERCENT = 12;

/** The credit Cliopatria's licence (CC BY 4.0) asks for, word for word as in docs/older-eras-proposal.md and the README. */
export const CLIOPATRIA_CREDIT =
  'Borders before 1880: Cliopatria v0.2.2, Seshat Global History Databank (Bennett et al., "Cliopatria - A geospatial database of world-wide political entities from 3400BCE to 2024CE", Scientific Data 12, 247, 2025, doi:10.1038/s41597-025-04516-9), CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), https://github.com/Seshat-Global-History-Databank/cliopatria. Changed by Globeyear: clipped to Natural Earth\'s coastline, simplified, recoloured (colonies in their empire\'s colour), with some names corrected, and grouped into maps; land with no recorded polity drawn from Natural Earth (public domain).';

type Shape = { type: string; arcs?: unknown; properties?: Record<string, unknown> | null };

export type EraLayer = {
  label: string;
  rows: ClioRow[];
  realms: Realm[];
  /** The simplified tiles on the lattice, object `t`; each geometry's `k` is its tile number. */
  topology: Topology;
  /** Tile number to its geometry in `topology`; a tile that lost its whole shape on the lattice or to simplification has none. */
  shapeOf: Map<number, Shape>;
  /** Tile number to the rows (their `row` numbers) that cover it, in ascending order. */
  tileRows: number[][];
  /** Tile number to its area in km2 before it was put on the lattice. */
  tileKm2: number[];
  /** How many unclaimed slivers took a neighbour's rows (absorbSlivers), and their land in km2. */
  absorbed: { tiles: number; km2: number };
};

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const LAND = -1;

/** Runs mapshaper on `fc` and reads the first output layer back as TopoJSON-decoded features, keeping every feature's properties (even null) and order. */
async function mapshaperRun(fc: FeatureCollection, commands: string): Promise<FeatureCollection> {
  const out = await mapshaper.applyCommands(`-quiet -i in.json ${commands} -o format=topojson no-quantization out.json`, { "in.json": JSON.stringify(fc) });
  const text = out["out.json"];
  if (text === undefined) return { type: "FeatureCollection", features: [] };
  const result = JSON.parse(String(text)) as Topology;
  const name = Object.keys(result.objects)[0];
  if (name === undefined) return { type: "FeatureCollection", features: [] };
  return feature(result, result.objects[name]) as FeatureCollection;
}

const areas = (fc: FeatureCollection) => fc.features.filter(f => f.geometry !== null && (f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon"));

/**
 * The era's tile layer: the plain polity rows that live in any year from `from` to `to`, and `land` (Natural Earth's countries, dissolved into one shape), cut
 * into a mosaic; small unclaimed slivers go to a neighbour (absorbSlivers); tiles off the land are dropped (the clip to Natural Earth's coastline); the rest are repaired, simplified at `percent` and repaired again.
 */
export async function eraLayer(rows: ClioRow[], realms: Realm[], land: FeatureCollection, from: number, to: number, percent: number, label: string): Promise<EraLayer> {
  const live = rows.filter(r => r.type === "POLITY" && !r.composite && r.from <= to && r.to >= from);
  const dissolved = areas(await mapshaperRun({ type: "FeatureCollection", features: areas(land).map(f => ({ type: "Feature", properties: {}, geometry: f.geometry })) }, "-dissolve"));
  const input: FeatureCollection = {
    type: "FeatureCollection",
    features: [
      ...live.map((r): Feature => ({ type: "Feature", properties: { rid: r.row }, geometry: r.geometry })),
      ...dissolved.map((f): Feature => ({ type: "Feature", properties: { rid: LAND }, geometry: f.geometry })),
    ],
  };
  // The mosaic is cut from the source coordinates, not from shapes already on the lattice: snapping first closes narrow straits (the Danish ones at 0.036
  // degrees), and the mosaic then labelled the enclosed Baltic Sea as land held by every polity round its shore.
  const mosaic = await mapshaperRun(input, "-mosaic calc='rows = collect(rid)'");
  const tiles: Feature[] = [];
  const tileRows: number[][] = [];
  const tileKm2: number[] = [];
  for (const f of areas(mosaic)) {
    const covering = f.properties?.rows;
    // A tile with no rows is a gap the mosaic found inside the shapes (a hole no input covers); one without LAND lies on Natural Earth's sea.
    if (!Array.isArray(covering) || !covering.includes(LAND)) continue;
    const k = tiles.length;
    tiles.push({ type: "Feature", properties: { k }, geometry: f.geometry });
    tileRows.push([...new Set(covering.filter((r: number) => r !== LAND) as number[])].sort((a, b) => a - b));
    tileKm2.push(areaKm2(f.geometry!));
  }
  const absorbed = absorbSlivers({ type: "FeatureCollection", features: tiles }, tileRows, tileKm2);
  const onLattice = await repaired({ type: "FeatureCollection", features: tiles }, "", `${label} tiles`);
  const flat = await repaired(await simplified(onLattice, percent), "", `${label} tiles, simplified`);
  const t = topology({ t: flat });
  const shapeOf = new Map<number, Shape>();
  for (const g of t.objects.t.geometries!) {
    const hasShape = g.type !== null && g.arcs !== undefined && merge(t, [g]).coordinates.length > 0;
    if (hasShape) shapeOf.set(Number(g.properties?.k), g);
  }
  return { label, rows, realms, topology: t, shapeOf, tileRows, tileKm2, absorbed };
}

/** An unclaimed tile at most this large (km2) is absorbed when it is thin. */
export const SLIVER_MAX_KM2 = 30_000;
/** Thin: compactness (4 pi area / perimeter squared, 1 for a circle) under this. A strip 500 km long and 5 km wide is about 0.03. */
export const SLIVER_COMPACTNESS = 0.1;
const EARTH_RADIUS_KM = 6371.0088;

/**
 * Gives each unclaimed land tile that is small (under MIN_VISIBLE_KM2) or thin (under SLIVER_MAX_KM2 and SLIVER_COMPACTNESS) and borders a tile some row covers
 * the rows of the neighbour it shares the longest border with, repeating while that changes anything. These tiles are the strips between Cliopatria's coast and
 * Natural Earth's, and the gaps where two polities' borders do not meet: without this, every coast and many borders would be lined with neutral slivers that
 * nobody could see but every play file would carry. Changes `tileRows` in place and returns the number of tiles and the km2 absorbed.
 */
export function absorbSlivers(tiles: FeatureCollection, tileRows: number[][], tileKm2: number[]): { tiles: number; km2: number } {
  const t = topology({ t: tiles });
  const arcKm = t.arcs.map(arc => geoLength({ type: "LineString", coordinates: arc }) * EARTH_RADIUS_KM);
  const arcsOf = (g: { type: string; arcs?: unknown }): number[] => {
    const flat: number[] = [];
    const walk = (x: unknown) => (Array.isArray(x) ? x.forEach(walk) : typeof x === "number" && flat.push(x < 0 ? ~x : x));
    walk(g.arcs);
    return flat;
  };
  const geometries = t.objects.t.geometries!;
  const owners = new Map<number, number[]>();
  const perimeter = geometries.map((g, i) => {
    let km = 0;
    for (const a of arcsOf(g)) {
      km += arcKm[a];
      const list = owners.get(a) ?? [];
      if (!list.includes(i)) list.push(i);
      owners.set(a, list);
    }
    return km;
  });
  const kOf = geometries.map(g => Number(g.properties?.k));
  const sliver = (i: number) => {
    const k = kOf[i];
    const km2 = tileKm2[k];
    return km2 < MIN_VISIBLE_KM2 || (km2 < SLIVER_MAX_KM2 && (4 * Math.PI * km2) / perimeter[i] ** 2 < SLIVER_COMPACTNESS);
  };
  const absorbed = new Set<number>();
  for (let pass = 0; pass < 10; pass++) {
    let changed = 0;
    geometries.forEach((g, i) => {
      const k = kOf[i];
      if (tileRows[k].length > 0 || !sliver(i)) return;
      const shared = new Map<number, number>();
      for (const a of arcsOf(g)) for (const j of owners.get(a) ?? []) if (j !== i && tileRows[kOf[j]].length > 0) shared.set(j, (shared.get(j) ?? 0) + arcKm[a]);
      let best = -1, longest = 0;
      for (const [j, km] of shared) if (km > longest || (km === longest && j < best)) [best, longest] = [j, km];
      if (best < 0) return;
      tileRows[k] = tileRows[kOf[best]];
      absorbed.add(k);
      changed++;
    });
    if (changed === 0) break;
  }
  let km2 = 0;
  for (const k of absorbed) km2 += tileKm2[k];
  return { tiles: absorbed.size, km2 };
}

/** The text a map id is hashed from: `name|ruler|from|to` of every plain row live in `year`, with its ruler, sorted (plain string order) and joined by `;`. */
export function eraFingerprint(rows: ClioRow[], realms: Realm[], year: number): string {
  const byRow = new Map(rows.map(r => [r.row, r]));
  return holdingsIn(rows, year, realms)
    .map(h => {
      const r = byRow.get(h.row)!;
      return `${h.name}|${h.ruler ?? ""}|${r.from}|${r.to}`;
    })
    .sort(cmp)
    .join(";");
}

/** "m" and the first 12 hex characters of the SHA-256 of `cliopatria:` and the fingerprint, so an older-era id never equals a modern one. */
export const eraMapId = (rows: ClioRow[], realms: Realm[], year: number): string =>
  "m" + createHash("sha256").update(`cliopatria:${eraFingerprint(rows, realms, year)}`, "utf8").digest("hex").slice(0, 12);

export type EraMap = {
  id: string;
  year: number;
  play: Topology;
  /** The step of ERA_MAP_LADDER the map was simplified at. */
  percent: number;
  reveal: { names: Array<{ name: string | null; ruler: string | null }> };
  /** Land each name holds on this map, in km2 measured on the tiles before the lattice (all rulers of one name together). */
  visibleKm2: Map<string, number>;
  /** Groups with land whose whole shape was lost on the lattice or to simplification, with that land in km2. */
  leftOut: Array<{ name: string | null; km2: number }>;
};

/**
 * Shares of the points mapshaper keeps when a map, merged from the era's tiles, is simplified once more on its own; a map takes the first that fits under
 * MAX_PLAY_BYTES. The second pass is needed because merging leaves a point wherever the borders of other years once met the map's borders (the tiles' nodes),
 * and those points, not detail, are most of a merged file: one medieval map held 57,000 points in 8,800 arcs at any share of the tile layer.
 */
export const ERA_MAP_LADDER = [60, 50, 40, 30, 20, 15, 10];

/**
 * One map: the world of `year` on the era's tiles, merged by name and ruler, simplified by the first step of ERA_MAP_LADDER that fits under the byte limit and
 * repaired (a step whose rings the repair cannot all make simple counts as not fitting). Throws naming the map when a group of MIN_VISIBLE_KM2 or more lost its whole shape, no step fits, or eight colours are not enough.
 */
export async function compileEraMap(layer: EraLayer, year: number, id: string): Promise<EraMap> {
  const holdings = holdingsIn(layer.rows, year, layer.realms);
  const rank = new Map(holdings.map((h, i) => [h.row, i]));
  type Group = { key: string; name: string | null; ruler: string | null; tiles: number[]; km2: number };
  const groups = new Map<string, Group>();
  layer.tileRows.forEach((covering, k) => {
    // The smallest live row keeps the tile: holdings are largest first, so the highest rank wins.
    let best = -1;
    for (const r of covering) {
      const i = rank.get(r);
      if (i !== undefined && i > best) best = i;
    }
    const h = best < 0 ? undefined : holdings[best];
    const key = h ? JSON.stringify([h.name, h.ruler]) : "\u0000unclaimed";
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, name: h?.name ?? null, ruler: h?.ruler ?? null, tiles: [], km2: 0 }));
    g.tiles.push(k);
    g.km2 += layer.tileKm2[k];
  });
  const visibleKm2 = new Map<string, number>();
  for (const g of groups.values()) if (g.name !== null) visibleKm2.set(g.name, (visibleKm2.get(g.name) ?? 0) + g.km2);

  const label = `${layer.label} map ${id} (${year})`;
  const lost = (g: Group) => {
    if (g.km2 >= MIN_VISIBLE_KM2) throw new Error(`${label}: ${g.name ?? "unclaimed land"} (${Math.round(g.km2)} km2) lost its whole shape`);
    return { name: g.name, km2: g.km2 };
  };
  const merged: Array<{ g: Group; shape: MultiPolygon }> = [];
  const leftOut: EraMap["leftOut"] = [];
  for (const g of shuffled([...groups.values()].sort((a, b) => cmp(a.key, b.key)), id)) {
    const parts = g.tiles.map(k => layer.shapeOf.get(k)).filter((s): s is Shape => s !== undefined);
    const shape = parts.length > 0 ? merge(layer.topology, parts as never) : undefined;
    if (!shape || shape.coordinates.length === 0) leftOut.push(lost(g));
    else merged.push({ g, shape });
  }
  const input: FeatureCollection = { type: "FeatureCollection", features: merged.map(({ shape }, i): Feature => ({ type: "Feature", properties: { i }, geometry: shape })) };
  const failed: string[] = [];
  for (const percent of ERA_MAP_LADDER) {
    const out = new Map<number, MultiPolygon>();
    let fc: FeatureCollection;
    try {
      fc = await repaired(await simplified(input, percent), "", `${label} at ${percent}%`);
    } catch (e) {
      // A step whose rings cannot all be made simple is skipped like one that is too big; the next, simpler step is tried.
      failed.push((e as Error).message);
      continue;
    }
    for (const f of fc.features) {
      const g = f.geometry;
      const shape: MultiPolygon | undefined = g?.type === "Polygon" ? { type: "MultiPolygon", coordinates: [g.coordinates] } : g?.type === "MultiPolygon" ? g : undefined;
      if (shape) out.set(Number(f.properties?.i), shape);
    }
    const kept: Array<{ g: Group; shape: MultiPolygon }> = [];
    const gone: EraMap["leftOut"] = [];
    merged.forEach(({ g }, i) => {
      // A part d3 would read inside out (a thin sliver whose great-circle edges wind it the other way round) is dropped, as in the snapshots (rule 11b).
      const good = (out.get(i)?.coordinates ?? []).filter(part => {
        const a = geoArea({ type: "Polygon", coordinates: part });
        return a > 0 && a < 2 * Math.PI;
      });
      if (good.length === 0) gone.push(lost(g));
      else kept.push({ g, shape: { type: "MultiPolygon", coordinates: good } });
    });
    const play = encode({ type: "FeatureCollection", features: kept.map(({ g, shape }): Feature<MultiPolygon> => ({ type: "Feature", properties: { c: 0, d: g.ruler === null ? 0 : 1 }, geometry: shape })) }, "w");
    if (Buffer.byteLength(JSON.stringify(play)) >= MAX_PLAY_BYTES) continue;
    colourByOwner(label, play, kept.map(({ g }) => (g.name === null ? null : g.ruler ?? g.name)), kept.map(({ g }) => (g.ruler === null ? 0 : 1)));
    return { id, year, play, percent, reveal: { names: kept.map(({ g }) => ({ name: g.name, ruler: g.ruler })) }, visibleKm2, leftOut: [...leftOut, ...gone] };
  }
  throw new Error(`${label}: no step of ${ERA_MAP_LADDER.join(", ")}% fits under ${MAX_PLAY_BYTES} bytes${failed.length > 0 ? ` (${failed.join("; ")})` : ""}`);
}

/** A year as a clue prints it: `509 BC`, `1066`, and `AD 14` when the other end of the same clue is BC. */
const yearText = (y: number, otherIsBc: boolean) => (y < 0 ? `${-y} BC` : otherIsBc ? `AD ${y}` : `${y}`);
/** A year on a line with no gap at year 0 (1 BC is 0, AD 1 is 1), so pickClues's widths (hi minus lo) count no year 0 across 1 BC and AD 1. */
const onLine = (y: number) => (y < 0 ? y + 1 : y);
/** Cliopatria's first and last years: a run that reaches one is cut there by the data, not by history. */
const DATA_FIRST = -3400;
const DATA_LAST = 2024;

/** The years a name lasts without a break, around `year`: its rows chained while each starts by the year after the one before ends. Cliopatria's year 0 is 1 BC. */
function nameRun(rows: ClioRow[], name: string, year: number): { from: number; to: number } | undefined {
  const own = rows.filter(r => r.name === name && r.type === "POLITY" && !r.composite).sort((a, b) => a.from - b.from);
  const at = own.findIndex(r => r.from <= year && year <= r.to);
  if (at < 0) return undefined;
  let from = own[at].from, to = own[at].to;
  for (let i = at - 1; i >= 0 && own[i].to + 1 >= from; i--) from = Math.min(from, own[i].from);
  for (let i = at + 1; i < own.length && own[i].from <= to + 1; i++) to = Math.max(to, own[i].to);
  return { from, to: to === 0 ? -1 : to };
}

/**
 * Up to three clues for a span ("Roman Republic (509 BC to 27 BC)"), from the names on its map that hold MIN_VISIBLE_KM2 or more and last, under that name,
 * through the whole span. The years printed are Cliopatria's; a name that reaches the data's first year prints "until", its last year "since".
 */
export function eraClues(span: ClioSpan, rows: ClioRow[], visibleKm2: Map<string, number>, era: { from: number; to: number }): string[] {
  const candidates = [];
  for (const [name, area] of visibleKm2) {
    if (area < MIN_VISIBLE_KM2) continue;
    const run = nameRun(rows, name, span.startYear);
    if (!run || run.to < span.endYear) continue;
    const bc = run.from < 0 !== run.to < 0;
    const text =
      run.from <= DATA_FIRST ? `${name} (until ${yearText(run.to, false)})`
      : run.to >= DATA_LAST ? `${name} (since ${yearText(run.from, false)})`
      : run.from === run.to ? `${name} (${yearText(run.from, false)})`
      : `${name} (${yearText(run.from, bc)} to ${yearText(run.to, bc)})`;
    candidates.push({ text, name, lo: onLine(Math.max(run.from, era.from)), hi: onLine(Math.min(run.to, era.to)), area });
  }
  return pickClues(candidates, { firstYear: onLine(era.from), lastYear: onLine(era.to) });
}

export type EraSummary = { era: Era; maps: number; spans: number; aliases: number; largestPlayBytes: number; smallestPercent: number; leftOut: string[] };

/**
 * Writes eras/<era>/maps/<id>.play.json and .reveal.json and eras/<era>/index.json under `outDir` for the three eras, and eras/LICENSE.md (Cliopatria's licence
 * file, word for word) and eras/CREDITS.md (the credit line). Removes only its own old folder first. `source` is where the rows come from (the manifest's pin).
 * Each index's `aliases` name, for each map id of a published release (`released`, data/released-ids.json) that the era no longer draws at some of its
 * years, the id it draws there now (src/aliases.ts).
 */
export async function buildEras(
  outDir: string,
  input: { rows: ClioRow[]; realms: Realm[]; land: FeatureCollection; eras: Eras; source: { repository: string; commit: string; licence: string }; licenceText: string; released: Released },
): Promise<EraSummary[]> {
  const dir = join(outDir, "eras");
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "LICENSE.md"), input.licenceText);
  await writeFile(join(dir, "CREDITS.md"), `${CLIOPATRIA_CREDIT}\n`);
  const painter = new Painter(input.rows, input.realms);
  const out: EraSummary[] = [];
  for (const era of ERAS) {
    const { from, to } = input.eras[era];
    const spans = clioSpans(input.rows, from, to, MIN_VISIBLE_KM2, painter);
    const layer = await eraLayer(input.rows, input.realms, input.land, from, to, ERA_SIMPLIFY_PERCENT, era);
    await mkdir(join(dir, era, "maps"), { recursive: true });
    const written = new Map<string, EraMap>();
    const leftOut = new Set<string>();
    let largestPlayBytes = 0;
    let smallestPercent = 100;
    const maps = [];
    for (const span of spans) {
      const id = eraMapId(input.rows, input.realms, span.startYear);
      let map = written.get(id);
      if (!map) {
        map = await compileEraMap(layer, span.startYear, id);
        const play = JSON.stringify(map.play);
        const bytes = Buffer.byteLength(play);
        if (bytes >= MAX_PLAY_BYTES) throw new Error(`${era} map ${id} (${span.startYear}) is ${bytes} bytes, over ${MAX_PLAY_BYTES}`);
        largestPlayBytes = Math.max(largestPlayBytes, bytes);
        smallestPercent = Math.min(smallestPercent, map.percent);
        await writeFile(join(dir, era, "maps", `${id}.play.json`), play);
        await writeFile(join(dir, era, "maps", `${id}.reveal.json`), JSON.stringify(map.reveal));
        written.set(id, map);
        for (const l of map.leftOut) leftOut.add(`${l.name ?? "unclaimed"} (${l.km2.toFixed(0)} km2)`);
      }
      maps.push({ id, startYear: span.startYear, endYear: span.endYear, clues: eraClues(span, input.rows, map.visibleKm2, { from, to }) });
    }
    const aliases = aliasesFor(input.released.eras[era], maps);
    const index = { era, firstYear: from, lastYear: to, source: input.source, credit: CLIOPATRIA_CREDIT, maps, aliases };
    await writeFile(join(dir, era, "index.json"), JSON.stringify(index));
    out.push({ era, maps: written.size, spans: spans.length, aliases: aliases.length, largestPlayBytes, smallestPercent, leftOut: [...leftOut].sort() });
  }
  return out;
}
