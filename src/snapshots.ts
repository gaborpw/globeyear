// The older eras' raw material: one world snapshot per year from the GPL-3.0 historical-basemaps dataset, loaded and checked here.
// A snapshot keeps only what the game may use (a name, who rules it, how sure the border is, and the shape); everything else upstream carries is dropped.
// src/compile-snapshots.ts turns a Snapshot into the play and reveal files; src/real.ts reads the real files from disk.
import type { MultiPolygon } from "geojson";
import { z } from "zod";

export type Era = "classical-ancient" | "medieval" | "early-modern";
export const ERAS: Era[] = ["classical-ancient", "medieval", "early-modern"];
export type Snapshot = { year: number; features: Array<{ name: string | null; ruler: string | null; precision: 1 | 2 | 3; geometry: MultiPolygon }> };

/** Each era's years, from `from` up to but not including `before`. The snapshots stop at 1879 because the modern table starts in 1945 and 1880 to 1944 is a later plan. */
const BOUNDS: Record<Era, { from: number; before: number }> = {
  "classical-ancient": { from: -3000, before: 500 },
  medieval: { from: 500, before: 1492 },
  "early-modern": { from: 1492, before: 1880 },
};

/** The year in a snapshot file name (or path): `world_bc1500.geojson` is -1500, `world_1492.geojson` is 1492; anything else throws. */
export function yearFromFilename(name: string): number {
  const m = /(?:^|[\\/])world_(bc)?(\d+)\.geojson$/.exec(name);
  if (!m) throw new Error(`not a snapshot file name: ${name}`);
  const n = Number(m[2]);
  if (n === 0) throw new Error(`there is no year 0: ${name}`);
  return m[1] ? 0 - n : n;
}

/** The era a snapshot year belongs to; throws for a year outside every era. */
export function eraOf(year: number): Era {
  for (const era of ERAS) if (year >= BOUNDS[era].from && year < BOUNDS[era].before) return era;
  throw new Error(`year ${year} is in no era`);
}

/** Checks the shape of data/eras.json: exactly the three era keys, each a strictly ascending list of integer years inside that era's bounds, no year in two eras. */
export function loadEras(json: unknown): Record<Era, number[]> {
  if (typeof json !== "object" || json === null || Array.isArray(json)) throw new Error("eras: expected an object");
  const obj = json as Record<string, unknown>;
  const unknown = Object.keys(obj).filter(k => !(ERAS as string[]).includes(k));
  if (unknown.length > 0) throw new Error(`eras: unknown era ${unknown.join(", ")}`);
  const out = {} as Record<Era, number[]>;
  const owner = new Map<number, Era>();
  for (const era of ERAS) {
    const list = obj[era];
    if (!Array.isArray(list)) throw new Error(`eras: ${era} is missing or not a list`);
    for (const y of list) {
      if (typeof y !== "number" || !Number.isInteger(y)) throw new Error(`eras: ${era} has a year that is not a whole number: ${JSON.stringify(y)}`);
      const other = owner.get(y);
      if (other !== undefined && other !== era) throw new Error(`eras: year ${y} is in two eras: ${other} and ${era}`);
      owner.set(y, era);
    }
    out[era] = list as number[];
  }
  for (const era of ERAS) {
    const { from, before } = BOUNDS[era];
    out[era].forEach((y, i) => {
      if (y < from || y >= before) throw new Error(`eras: year ${y} is outside ${era} (${from} up to ${before})`);
      if (i > 0 && y === out[era][i - 1]) throw new Error(`eras: ${era} repeats year ${y}`);
      if (i > 0 && y < out[era][i - 1]) throw new Error(`eras: ${era} is not sorted: ${y} follows ${out[era][i - 1]}`);
    });
  }
  return out;
}

const position = z.array(z.number()).min(2);
const ring = z.array(position).min(4);
const polygon = z.array(ring).min(1);
const featureShape = z.object({ properties: z.record(z.string(), z.unknown()).nullish(), geometry: z.unknown().optional() });
const collection = z.object({ type: z.literal("FeatureCollection"), features: z.array(featureShape) });
const geometryShape = z.discriminatedUnion("type", [
  z.object({ type: z.literal("Polygon"), coordinates: polygon }),
  z.object({ type: z.literal("MultiPolygon"), coordinates: z.array(polygon) }),
]);

/** A property as trimmed text; anything that is not text, or is blank, is no text at all. */
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

/**
 * Loads one parsed snapshot file. Only name, ruler, precision and shape survive.
 * The ruler is SUBJECTO only for a named feature whose SUBJECTO differs from its NAME; precision is BORDERPRECISION when it is 1, 2 or 3, else 1.
 * A feature without a Polygon or MultiPolygon is an error naming its index, because a hole in the map must not pass unnoticed.
 */
export function loadSnapshot(geojson: unknown, year: number): Snapshot {
  const parsed = collection.safeParse(geojson);
  if (!parsed.success) throw new Error(`snapshot ${year}: not a GeoJSON FeatureCollection: ${parsed.error.issues[0]?.message ?? "invalid"}`);
  const features = parsed.data.features.map((f, i) => {
    const g = geometryShape.safeParse(f.geometry);
    if (!g.success) throw new Error(`snapshot ${year}: feature ${i} has no usable Polygon or MultiPolygon geometry`);
    const props = f.properties ?? {};
    const name = text(props.NAME);
    const subject = text(props.SUBJECTO);
    const p = props.BORDERPRECISION;
    return {
      name,
      ruler: name !== null && subject !== null && subject !== name ? subject : null,
      precision: (p === 1 || p === 2 || p === 3 ? p : 1) as 1 | 2 | 3,
      geometry: g.data.type === "Polygon" ? { type: "MultiPolygon" as const, coordinates: [g.data.coordinates] } : { type: "MultiPolygon" as const, coordinates: g.data.coordinates },
    };
  });
  return { year, features };
}
