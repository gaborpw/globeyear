// The compiler: turns the table and the atom shapes into the files the game serves.
// Per distinct map it writes a play file (TopoJSON of coloured shapes, no names or years), a reveal file (the names, in the same order),
// and one index. The atoms are put on the output lattice and made simple (src/lattice.ts), simplified ONCE, repaired again, and every map is merged from that same layer,
// so two maps never disagree about a border they share.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { geoArea } from "d3-geo";
import type { Feature, FeatureCollection, MultiPolygon } from "geojson";
import { feature, merge, neighbors } from "topojson-client";
import type { Topology } from "topojson-client";
import { topology } from "topojson-server";
import { aliasesFor } from "./aliases.ts";
import type { Atom } from "./atoms.ts";
import { clueEra, cluesFor } from "./clues.ts";
import { PALETTE_SIZE, assignColours, colourOf, ownerPairs, rowsFrom } from "./colours.ts";
import { encode, repaired, simplified, simplifiedTo } from "./lattice.ts";
import { labelOf, principalAtoms } from "./names.ts";
import type { Label } from "./names.ts";
import type { Period } from "./periods.ts";
import { hasSources, noStateEntries, realAtoms, realGeo, realPeriods, realPins, realReleased, unclaimedIds } from "./real.ts";
import { distinctMaps } from "./spans.ts";
import type { MapSpan } from "./spans.ts";
import type { NoState } from "./unclaimed.ts";
import { noStateOn } from "./unclaimed.ts";
import { FIRST_YEAR, SEAM_YEAR, lastFullYear } from "./years.ts";
import { worldAt } from "./world.ts";

/** A play file must stay under this many bytes: the game fetches one on every round, often on a phone. */
export const MAX_PLAY_BYTES = 350_000;
/**
 * How far mapshaper may move a coast or border when it simplifies the lattice atoms, in metres (its weighted Visvalingam "interval"). It was a
 * share of the points (12%) until the countries split for 1880: a share is taken over every point of the layer, so each new province line
 * pushed the threshold up and coarsened every coast on the globe (46.9 km at the Oslofjord, Denmark -1%). A distance does not depend on
 * how many lines there are. This one is the threshold that 12% gave on the atoms of release v0.1.0: on those atoms it keeps exactly the same
 * points and writes the same layer. Measured at 12%: a largest play file of 335,252 bytes with 40,877 points; 12.5% would reach about
 * 347 KB, 13% is 358,352 (over) and 20% is 522,217.
 */
export const SIMPLIFY_INTERVAL_M = 4635.94;

/** The most land a group or atom may lose to simplification without stopping the build. */
export const MIN_LOST_KM2 = 50;

export type Group = { polity: string | null; name: string | null; ruler: string | null; occupied: boolean; atoms: string[] };
export type Compiled = {
  id: string;
  year: number;
  play: unknown;
  /** One entry per shape; `occupied: true` appears only on occupied land, so the files of maps with no occupation read as before. */
  reveal: { names: Array<Label | { name: null; ruler: null }> };
  groups: Group[];
  leftOut: Array<{ name: string | null; km2: number; atoms: string[] }>;
};
type Shape = { type: string; arcs?: unknown; properties?: Record<string, unknown> | null };
export type Tuning = { percent: number } | { intervalM: number };
export type Layer = {
  atoms: Atom[];
  periods: Period[];
  unclaimed: Set<string>;
  /** Land with no recorded state on given dates before 1945: neutral land on those dates only. */
  noState: NoState[];
  /** The simplified atom layer, one geometry per atom id; an atom that lost its whole shape has none. */
  simplified: Topology;
  geometryOf: Map<string, Shape>;
  /** Colours and principal atoms of the maps from SEAM_YEAR on (or from the layer's first year, when that is later). */
  colours: Map<string, number>;
  principal: Map<string, string>;
  /**
   * The colours and principal atoms of the maps before SEAM_YEAR, when the layer reaches back past it; else undefined. They are worked out
   * on their own, so the maps from 1945 are drawn byte for byte as before the earlier years came in, and the earlier maps still give
   * neighbours different colours.
   */
  earlier?: { colours: Map<string, number>; principal: Map<string, string> };
};

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seeded Fisher-Yates copy of `items`. The seed is the number in the 8 hex characters after the `m` of the map id, so the order is the same on every build and says nothing about the groups. */
export function shuffled<T>(items: T[], id: string): T[] {
  const out = [...items];
  const rand = mulberry32(parseInt(id.slice(1, 9), 16));
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Map id to the year it is drawn from: the last year of its last span, so names in a reveal are the newest ones within the answer span. */
export function yearOfMap(spans: MapSpan[]): Map<string, number> {
  const years = new Map<string, number>();
  for (const s of spans) years.set(s.id, Math.max(years.get(s.id) ?? s.endYear, s.endYear));
  return years;
}

/** Every pair of touching atoms, found on the unsimplified shapes (which share exact border points), each pair once and sorted. */
function atomNeighbours(geo: FeatureCollection): Array<[string, string]> {
  const ids = geo.features.map(f => String(f.properties?.id));
  const objects = topology({ a: geo }).objects.a.geometries!;
  const pairs: Array<[string, string]> = [];
  neighbors(objects).forEach((list, i) => {
    for (const j of list) if (i < j) pairs.push(ids[i] < ids[j] ? [ids[i], ids[j]] : [ids[j], ids[i]]);
  });
  return pairs.sort((p, q) => cmp(p[0], q[0]) || cmp(p[1], q[1]));
}

/**
 * Puts the atoms on the lattice and repairs them, simplifies that layer once and repairs it again, finds neighbours on the unsimplified atoms and assigns the colours.
 * Snapping comes first because simplification only removes points: a shape that is on the lattice and simple before it stays so after it, and each repair is cheap
 * on rings that are already nearly right. Snapping last (as this once did) collapsed small detail into spikes and crossings, which can make a globe flash.
 */
export async function prepare(
  geo: FeatureCollection,
  atoms: Atom[],
  periods: Period[],
  unclaimed: string[],
  from: number,
  to: number,
  tuning: Tuning = { intervalM: SIMPLIFY_INTERVAL_M },
  noState: NoState[] = [],
): Promise<Layer> {
  const pairs = atomNeighbours(geo);
  const seam = from < SEAM_YEAR && to >= SEAM_YEAR;
  const modernFrom = seam ? SEAM_YEAR : from;
  const colours = assignColours(rowsFrom(periods, modernFrom), ownerPairs(periods, pairs, modernFrom, to));
  const earlier = seam
    ? { colours: assignColours(rowsFrom(periods, from, SEAM_YEAR - 1), ownerPairs(periods, pairs, from, SEAM_YEAR - 1)), principal: principalAtoms(periods, atoms, from) }
    : undefined;
  const onLattice = await repaired(geo, "", "modern atoms");
  const flat = await repaired(await ("percent" in tuning ? simplified(onLattice, tuning.percent) : simplifiedTo(onLattice, tuning.intervalM)), "", "modern atoms, simplified");
  // No quantization: the points are already lattice points, and `encode` writes the integers at the end.
  const simplifiedTopology = topology({ a: flat });
  const geometryOf: Layer["geometryOf"] = new Map();
  for (const g of simplifiedTopology.objects.a.geometries!) {
    // A geometry can keep arcs and still merge to nothing (its ring collapsed to under four points), so shape means a non-empty merge.
    const hasShape = g.type !== "null" && g.arcs !== undefined && merge(simplifiedTopology, [g]).coordinates.length > 0;
    if (hasShape) geometryOf.set(String(g.properties?.id), g);
  }
  // An atom that lost its whole shape is dropped from its group without a word, so only a negligible one may: nothing a player could see vanishes silently.
  for (const a of atoms) {
    if (!geometryOf.has(a.id) && a.areaKm2 >= MIN_LOST_KM2) {
      throw new Error(`atom ${a.id} (${Math.round(a.areaKm2)} km2) has no shape after simplification`);
    }
  }
  return { atoms, periods, unclaimed: new Set(unclaimed), noState, simplified: simplifiedTopology, geometryOf, colours, principal: principalAtoms(periods, atoms, modernFrom), earlier };
}

const keyOf = (polity: string | null, name: string | null, ruler: string | null, occupied: boolean) => JSON.stringify(occupied ? [polity, name, ruler, true] : [polity, name, ruler]);

/** Compiles one map from the world on 31 December of `year`: groups, shapes, colours, reveal names. */
export function compileMap(id: string, year: number, layer: Layer): Compiled {
  const date = `${year}-12-31`;
  const world = worldAt(layer.periods, date);
  const areaOf = new Map(layer.atoms.map(a => [a.id, a.areaKm2]));
  const noState = noStateOn(layer.noState, date);
  const { colours, principal } = year < SEAM_YEAR && layer.earlier ? layer.earlier : layer;
  const byKey = new Map<string, Group & { key: string; km2: number; c: number; d: number }>();
  const add = (key: string, make: () => Omit<Group, "atoms"> & { c: number; d: number }, atom: string) => {
    let g = byKey.get(key);
    if (!g) {
      g = { ...make(), atoms: [], key, km2: 0 };
      byKey.set(key, g);
    }
    g.atoms.push(atom);
    g.km2 += areaOf.get(atom) ?? 0;
  };
  for (const a of layer.atoms) {
    const holder = world.get(a.id);
    if (holder) {
      add(keyOf(holder.polity, holder.name, holder.ruler, holder.occupied), () => ({ polity: holder.polity, name: holder.name, ruler: holder.ruler, occupied: holder.occupied, c: colourOf(holder, colours), d: holder.ruler === null ? 0 : 1 }), a.id);
    } else if (layer.unclaimed.has(a.id) || noState.has(a.id)) {
      add("\u0000unclaimed", () => ({ polity: null, name: null, ruler: null, occupied: false, c: PALETTE_SIZE, d: 0 }), a.id);
    } else {
      throw new Error(`atom ${a.id} has no holder on ${date} and is not unclaimed (map ${id}, year ${year})`);
    }
  }

  const groups = shuffled([...byKey.values()].sort((a, b) => cmp(a.key, b.key)), id);
  const leftOut: Compiled["leftOut"] = [];
  // A group whose whole shape is lost is left out and reported. Nothing is rounded after this point (encode writes the lattice's own integers), so no shape can collapse later.
  const features: Feature<MultiPolygon>[] = [];
  const kept: typeof groups = [];
  for (const g of groups) {
    const parts = g.atoms.map(a => layer.geometryOf.get(a)).filter((x): x is NonNullable<typeof x> => x !== undefined);
    const merged = parts.length > 0 ? merge(layer.simplified, parts) : undefined;
    if (!merged || merged.coordinates.length === 0) {
      leftOut.push({ name: g.name, km2: g.km2, atoms: g.atoms });
      continue;
    }
    kept.push(g);
    features.push({ type: "Feature", properties: { c: g.c, d: g.d }, geometry: merged });
  }
  const play = encode({ type: "FeatureCollection", features }, "w");
  play.objects.w.geometries!.forEach((g, i) => {
    const f = feature(play, g) as Feature;
    if (f.geometry === null || geoArea(f) === 0) throw new Error(`map ${id}: the shape of ${kept[i].name ?? "unclaimed land"} is empty after encoding`);
  });
  return {
    id,
    year,
    play,
    reveal: { names: kept.map(g => (g.polity === null || g.name === null ? { name: null, ruler: null } : labelOf({ polity: g.polity, name: g.name, ruler: g.ruler, occupied: g.occupied }, date, layer.periods, principal, layer.atoms))) },
    groups: kept.map(g => ({ polity: g.polity, name: g.name, ruler: g.ruler, occupied: g.occupied, atoms: g.atoms })),
    leftOut,
  };
}

/**
 * Writes dist-style output under `outDir`: maps/<id>.play.json, maps/<id>.reveal.json and index.json, from the real data. Removes only its own old files first.
 * The index's `aliases` name, for each map id of a published release (data/released-ids.json) that this build no longer draws at some of its years, the id
 * it draws there now (src/aliases.ts).
 */
export async function buildAll(outDir: string): Promise<{ maps: number; spans: number; aliases: number; largestPlayBytes: number; leftOut: string[] }> {
  if (!hasSources()) throw new Error("sources missing: run npm run fetch");
  const atoms = realAtoms();
  const periods = realPeriods();
  const last = lastFullYear();
  const spans = distinctMaps(periods, atoms, FIRST_YEAR, last, realPins());
  const layer = await prepare(realGeo(), atoms, periods, unclaimedIds(), FIRST_YEAR, last, undefined, noStateEntries());

  await rm(join(outDir, "maps"), { recursive: true, force: true });
  await rm(join(outDir, "index.json"), { force: true });
  await mkdir(join(outDir, "maps"), { recursive: true });

  let largestPlayBytes = 0;
  const leftOut: string[] = []; // one line per group, however many maps lose it
  const years = yearOfMap(spans);
  for (const [id, year] of years) {
    const out = compileMap(id, year, layer);
    const play = JSON.stringify(out.play);
    const bytes = Buffer.byteLength(play);
    if (bytes >= MAX_PLAY_BYTES) throw new Error(`play file ${id} is ${bytes} bytes, over ${MAX_PLAY_BYTES}`);
    largestPlayBytes = Math.max(largestPlayBytes, bytes);
    for (const l of out.leftOut) {
      if (l.km2 >= MIN_LOST_KM2) throw new Error(`map ${id}: ${l.name} (${Math.round(l.km2)} km2) lost its whole shape at this resolution`);
      const line = `${l.name ?? "unclaimed"} (${l.km2.toFixed(2)} km2)`;
      if (!leftOut.includes(line)) leftOut.push(line);
    }
    await writeFile(join(outDir, "maps", `${id}.play.json`), play);
    await writeFile(join(outDir, "maps", `${id}.reveal.json`), JSON.stringify(out.reveal));
  }
  const index = {
    era: "modern",
    firstYear: FIRST_YEAR,
    lastYear: last,
    maps: spans.map(s => ({ id: s.id, startYear: s.startYear, endYear: s.endYear, clues: cluesFor(s, periods, atoms, clueEra(s, last)) })),
    aliases: aliasesFor(realReleased().eras.modern, spans),
  };
  await writeFile(join(outDir, "index.json"), JSON.stringify(index));
  return { maps: years.size, spans: spans.length, aliases: index.aliases.length, largestPlayBytes, leftOut: leftOut.sort() };
}
