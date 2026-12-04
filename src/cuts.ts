// Cut pieces: land a whole-country or province atom holds that the table must give to another holder before 1945, where no Natural Earth line
// follows the old border or 31 December front (docs/conventions.md, "Atoms"). data/cuts.geojson holds one polygon per piece: the piece is the
// polygon's overlap with its atom, so whatever the polygon covers outside the atom (sea, other countries) is ignored, and every piece is
// Natural Earth land. The rest of the atom keeps the atom's id. A piece's id is `<atom>~<piece>`, which src/spans.ts reads as part of the atom,
// so map ids do not change while the piece and the rest share a holder. A cut only says where; its dates always come from data/periods.csv.
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import mapshaper from "mapshaper";
import { feature } from "topojson-client";
import type { Topology } from "topojson-client";
import { z } from "zod";
import { PROVINCE_ATOM_ID, WHOLE_ATOM_ID, areaKm2 } from "./atoms.ts";
import type { Atom } from "./atoms.ts";
import { isCitableUrl } from "./periods.ts";

/** Licences a cut's line may come under: only those that let the maps be served without share-alike or a ban on commerce or changes. */
export const LICENCES = ["public-domain", "CC0-1.0", "CC-BY-4.0", "CC-BY-3.0-US"] as const;
export type Licence = (typeof LICENCES)[number];

export type Cut = {
  /** The piece's atom id: `<atom>~<piece>`. */
  id: string;
  atom: string;
  piece: string;
  name: string;
  /** The page or map the line was taken from. */
  source: string;
  licence: Licence;
  /** The attribution a CC BY licence asks for; null for public domain and CC0 when none is given. */
  credit: string | null;
  note: string;
  geometry: Polygon | MultiPolygon;
};

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const position = z.tuple([z.number().finite().min(-180).max(180), z.number().finite().min(-90).max(90)]);
// The closure check reads both ends, so it first makes sure there are ends: a short ring gets the "four points" message, not a crash.
const ring = z
  .array(position)
  .min(4, "a ring needs four points")
  .refine(r => r.length > 0 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1], "a ring is not closed");
const geometry = z.union([
  z.object({ type: z.literal("Polygon"), coordinates: z.array(ring).min(1) }).strict(),
  z.object({ type: z.literal("MultiPolygon"), coordinates: z.array(z.array(ring).min(1)).min(1) }).strict(),
]);
const featureSchema = z
  .object({
    type: z.literal("Feature"),
    properties: z
      .object({
        atom: z.string().refine(s => WHOLE_ATOM_ID.test(s) || PROVINCE_ATOM_ID.test(s), "not the id of a whole-country or province atom"),
        piece: z.string().regex(SLUG, "not a lowercase slug"),
        name: z.string().trim().min(1, "empty"),
        source: z.string().refine(isCitableUrl, "must be an https URL, not Wikipedia, Wikidata, Wikimedia or Omniatlas"),
        licence: z.enum(LICENCES, `must be one of ${LICENCES.join(", ")}`),
        credit: z.string(),
        note: z.string().optional(),
      })
      .strict()
      .superRefine((p, ctx) => {
        if (p.licence.startsWith("CC-BY") && p.credit.trim() === "") ctx.addIssue({ code: "custom", path: ["credit"], message: "a CC BY line needs its credit line" });
      }),
    geometry,
  })
  .strict();
const fileSchema = z.object({ type: z.literal("FeatureCollection"), features: z.array(z.unknown()) });

/** Checks data/cuts.geojson. Throws `cuts.geojson: features[N].<field>: <problem>` for the first problems found, never quoting coordinates. */
export function loadCuts(json: unknown): Cut[] {
  const file = fileSchema.safeParse(json);
  if (!file.success) throw new Error("cuts.geojson: not a GeoJSON FeatureCollection");
  const problems: string[] = [];
  const cuts: Cut[] = [];
  file.data.features.forEach((raw, i) => {
    const parsed = featureSchema.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues.slice(0, 3)) {
        const field = issue.path[0] === "properties" ? String(issue.path[1] ?? "properties") : String(issue.path[0] ?? "feature");
        problems.push(`cuts.geojson: features[${i}].${field}: ${issue.message}`);
      }
      return;
    }
    const p = parsed.data.properties;
    cuts.push({ id: `${p.atom}~${p.piece}`, atom: p.atom, piece: p.piece, name: p.name, source: p.source, licence: p.licence, credit: p.credit.trim() === "" ? null : p.credit, note: p.note ?? "", geometry: parsed.data.geometry as Polygon | MultiPolygon });
  });
  if (problems.length > 0) throw new Error([...new Set(problems)].join("\n"));
  const seen = new Set<string>();
  for (const c of cuts) {
    if (seen.has(c.id)) throw new Error(`cuts.geojson: ${c.id} is listed twice`);
    seen.add(c.id);
  }
  return cuts;
}

/** Runs mapshaper over named input files and reads the one output layer back as GeoJSON with d3's winding (see reshape in src/lattice.ts). */
async function run(files: Record<string, FeatureCollection>, commands: string): Promise<FeatureCollection> {
  const inputs = Object.fromEntries(Object.entries(files).map(([name, fc]) => [name, JSON.stringify(fc)]));
  const out = await mapshaper.applyCommands(`-quiet -i ${Object.keys(files).join(" ")} combine-files ${commands} -o format=topojson no-quantization out.json`, inputs);
  const topo = JSON.parse(String(out["out.json"])) as Topology;
  const name = Object.keys(topo.objects)[0];
  if (name === undefined) return { type: "FeatureCollection", features: [] };
  const fc = feature(topo, topo.objects[name]) as FeatureCollection | Feature;
  return fc.type === "FeatureCollection" ? fc : { type: "FeatureCollection", features: [fc] };
}

type Point = [number, number];
const key = (p: number[]) => `${p[0]},${p[1]}`;
const ringsOf = (g: Polygon | MultiPolygon): number[][][] => (g.type === "Polygon" ? g.coordinates : g.coordinates.flat());

/** Squared distance from `p` to the segment a-b, in degrees (planar, as mapshaper cuts). */
function distance2(p: number[], a: number[], b: number[]): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = dx * dx + dy * dy;
  const s = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
  const [x, y] = [a[0] + s * dx - p[0], a[1] + s * dy - p[1]];
  return x * x + y * y;
}

/** How near a point must be to an edge, in degrees squared, to count as lying on it: mapshaper's intersection points sit on the line to about 1e-15. */
const ON_EDGE = 1e-14;

/** The points of `parts` that the cut put on an edge of `original`: new points (not vertices of `original`) that lie on one of its edges. Points inside the atom are not edge points. */
export function addedOnEdges(original: Polygon | MultiPolygon, parts: Array<Polygon | MultiPolygon>): Point[] {
  const known = new Set(ringsOf(original).flat().map(key));
  const edges = ringsOf(original).flatMap(r => r.slice(1).map((b, i) => [r[i], b]));
  const out: Point[] = [];
  const seen = new Set<string>();
  for (const p of parts.flatMap(g => ringsOf(g).flat())) {
    const k = key(p);
    if (known.has(k) || seen.has(k)) continue;
    seen.add(k);
    if (edges.some(e => distance2(p, e[0], e[1]) < ON_EDGE)) out.push([p[0], p[1]]);
  }
  return out;
}

/** `g` with each point of `points` that lies on one of its edges (and is not already a vertex) put into that edge, in order along it, so a border two shapes share stays shared point for point. */
export function withAdded(g: Polygon | MultiPolygon, points: Point[]): Polygon | MultiPolygon {
  // A loop, not Math.min(...points): a big country has more points than a call may take arguments.
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const r of ringsOf(g)) for (const [x, y] of r) [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
  const near = points.filter(p => p[0] >= x0 - 1e-7 && p[0] <= x1 + 1e-7 && p[1] >= y0 - 1e-7 && p[1] <= y1 + 1e-7);
  if (near.length === 0) return g;
  const fix = (ring: number[][]): number[][] => {
    const vertices = new Set(ring.map(key));
    const out: number[][] = [ring[0]];
    for (let i = 1; i < ring.length; i++) {
      const [a, b] = [ring[i - 1], ring[i]];
      // A point within ON_EDGE of an end of the edge is that end. Put in, it would make an edge of almost no length, and as it lies near both
      // edges at that corner it would go into both and make a spike (as at the mouth of the Laita).
      const on = near.filter(p => !vertices.has(key(p)) && distance2(p, a, b) < ON_EDGE && distance2(p, a, a) >= ON_EDGE && distance2(p, b, b) >= ON_EDGE);
      const d = (p: number[]) => (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2;
      out.push(...on.sort((p, q) => d(p) - d(q)), b);
    }
    return out;
  };
  return g.type === "Polygon" ? { type: "Polygon", coordinates: g.coordinates.map(fix) } : { type: "MultiPolygon", coordinates: g.coordinates.map(p => p.map(fix)) };
}

const areaOf = (fc: FeatureCollection) => fc.features.reduce((s, f) => s + (f.geometry ? areaKm2(f.geometry) : 0), 0);

/** How close the pieces and the rest must add up to the atom, as a share of its area: more means two cuts overlap or land was lost. */
const AREA_TOLERANCE = 1e-6;

/**
 * Cuts each atom named in `cuts` into its pieces and the rest, in one mapshaper union per atom so a piece and the rest share their border
 * point for point. Returns new lists in the same order, each cut atom followed by its pieces (sorted by id); atoms that no cut names are
 * returned as they are. Throws `<piece id>: ...` for a cut whose atom does not exist, that misses its atom, that covers all of it, or that
 * overlaps another cut of the same atom.
 */
export async function cutAtoms(atoms: Atom[], geo: FeatureCollection, cuts: Cut[]): Promise<{ atoms: Atom[]; geo: FeatureCollection }> {
  if (cuts.length === 0) return { atoms, geo };
  const byAtom = new Map<string, Cut[]>();
  const index = new Map(geo.features.map((f, i) => [String(f.properties?.id), i]));
  for (const c of cuts) {
    if (!index.has(c.atom)) throw new Error(`${c.id}: no atom ${c.atom}`);
    byAtom.set(c.atom, [...(byAtom.get(c.atom) ?? []), c]);
  }
  const outAtoms: Atom[] = [];
  const outFeatures: Feature[] = [];
  const added: Point[] = [];
  for (let i = 0; i < atoms.length; i++) {
    const atom = atoms[i];
    const own = byAtom.get(atom.id);
    const f = geo.features[index.get(atom.id) ?? -1];
    if (f === undefined || f.properties?.id !== atom.id) throw new Error(`atom ${atom.id} has no shape`);
    if (!own) {
      outAtoms.push(atom);
      outFeatures.push(f);
      continue;
    }
    const knives: FeatureCollection = {
      type: "FeatureCollection",
      features: own.map(c => ({ type: "Feature", properties: { pieceId: c.id }, geometry: c.geometry })),
    };
    const atomLayer = (g: Feature["geometry"]): FeatureCollection => ({ type: "FeatureCollection", features: [{ type: "Feature", properties: { atomId: atom.id }, geometry: g }] });
    const parts = await run(
      { "atom.json": atomLayer(f.geometry), "knives.json": knives },
      `-union target=atom,knives -filter 'atomId !== null' -each 'key = pieceId === null ? atomId : pieceId' -dissolve2 key`,
    );
    const shapes = new Map(parts.features.map(p => [String(p.properties?.key), p.geometry as Polygon | MultiPolygon]));
    // d3 measures each edge as a great circle, and splitting an edge that is not a meridian changes the area it encloses. So every area here
    // is measured on the same boundary: the atom with the points the cuts put on its edges added, which is exactly the outline of its parts.
    const points = addedOnEdges(f.geometry as Polygon | MultiPolygon, [...shapes.values()]);
    added.push(...points);
    const outline = withAdded(f.geometry as Polygon | MultiPolygon, points);
    const total = areaKm2(outline);
    // Each cut alone: it must overlap its atom and leave some of it, and the overlaps of all cuts together must not exceed what is cut off.
    let overlaps = 0;
    for (const c of own) {
      const knife: FeatureCollection = { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: c.geometry }] };
      const inside = areaOf(await run({ "atom.json": atomLayer(outline), "knife.json": knife }, "-clip knife target=atom"));
      if (inside <= 0) throw new Error(`${c.id}: does not overlap ${atom.id}`);
      if (inside >= total * (1 - AREA_TOLERANCE)) throw new Error(`${c.id}: covers all of ${atom.id}`);
      overlaps += inside;
    }
    const rest = shapes.get(atom.id);
    if (!rest) throw new Error(`${own[0].id}: covers all of ${atom.id}`);
    const pieces = [...own].sort((a, b) => (a.id < b.id ? -1 : 1));
    const cutOff = pieces.reduce((s, c) => s + (shapes.get(c.id) ? areaKm2(shapes.get(c.id)!) : 0), 0);
    if (overlaps > cutOff + total * AREA_TOLERANCE) {
      throw new Error(`${pieces.map(c => c.id).join(" and ")}: cuts of ${atom.id} overlap (${Math.round(overlaps - cutOff)} km2 in more than one)`);
    }
    const restKm2 = areaKm2(rest);
    if (Math.abs(restKm2 + cutOff - total) > total * AREA_TOLERANCE) throw new Error(`${atom.id}: its pieces and the rest do not add up to the atom`);
    outAtoms.push({ ...atom, areaKm2: restKm2 });
    outFeatures.push({ type: "Feature", properties: { ...f.properties }, geometry: rest });
    for (const c of pieces) {
      const g = shapes.get(c.id)!;
      outAtoms.push({ id: c.id, name: c.name, parent: atom.parent, areaKm2: areaKm2(g) });
      outFeatures.push({ type: "Feature", properties: { id: c.id, name: c.name, parent: atom.parent }, geometry: g });
    }
  }
  // Where a cut meets the atom's border, the atom on the other side gets the same point, so the two still share that border point for point.
  if (added.length > 0) {
    for (let i = 0; i < outFeatures.length; i++) {
      const f = outFeatures[i];
      // A point lies on an edge of the atom it was cut from, which that atom's own pieces have already split, so applying every point to
      // every shape only ever reaches a neighbour's edge, cut or not.
      if (f.geometry.type !== "Polygon" && f.geometry.type !== "MultiPolygon") continue;
      const g = withAdded(f.geometry, added);
      if (JSON.stringify(g) === JSON.stringify(f.geometry)) continue;
      // The new point changes the area d3 measures for an edge that is not a meridian, so the record follows its shape.
      outFeatures[i] = { ...f, geometry: g };
      outAtoms[i] = { ...outAtoms[i], areaKm2: areaKm2(g) };
    }
  }
  return { atoms: outAtoms, geo: { type: "FeatureCollection", features: outFeatures } };
}
