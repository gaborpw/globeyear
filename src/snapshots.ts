// The older eras' raw material: one world snapshot per year from the GPL-3.0 historical-basemaps dataset, loaded and checked here.
// A snapshot keeps only what the game may use (a name, who rules it, how sure the border is, and the shape); everything else upstream carries is dropped.
// src/compile-snapshots.ts turns a Snapshot into the play and reveal files; src/real.ts reads the real files from disk.
import type { MultiPolygon } from "geojson";
import { z } from "zod";

export type Era = "classical-ancient" | "medieval" | "early-modern";
export const ERAS: Era[] = ["classical-ancient", "medieval", "early-modern"];
export type Snapshot = { year: number; features: Array<{ name: string | null; ruler: string | null; precision: 1 | 2 | 3; geometry: MultiPolygon }> };

/** One era: its first and last year (Globeyear's count, no year 0) and the historical-basemaps snapshot years that belong to it. */
export type EraBounds = { from: number; to: number; snapshots: number[] };
export type Eras = Record<Era, EraBounds>;

/** The year in a snapshot file name (or path): `world_bc1500.geojson` is -1500, `world_1492.geojson` is 1492; anything else throws. */
export function yearFromFilename(name: string): number {
  const m = /(?:^|[\\/])world_(bc)?(\d+)\.geojson$/.exec(name);
  if (!m) throw new Error(`not a snapshot file name: ${name}`);
  const n = Number(m[2]);
  if (n === 0) throw new Error(`there is no year 0: ${name}`);
  return m[1] ? 0 - n : n;
}

/** The era a year belongs to; throws for a year outside every era. */
export function eraOf(year: number, eras: Eras): Era {
  for (const era of ERAS) if (year >= eras[era].from && year <= eras[era].to) return era;
  throw new Error(`year ${year} is in no era`);
}

/**
 * Checks data/eras.json: exactly the three era keys in order, each `{ from, to, snapshots }` and nothing else. `from` and `to` are whole years, never 0, `from` at most
 * `to`, and each era follows on from the one before (medieval starts the year after classical-ancient ends; across 1 BC the next year is AD 1). `snapshots` is a strictly
 * ascending list of whole years inside its era's bounds. The bounds are Peter's: the ancient era starts at 1000 BC (decision E2, 3 December 2026).
 */
export function loadEras(json: unknown): Eras {
  if (typeof json !== "object" || json === null || Array.isArray(json)) throw new Error("eras: expected an object");
  const obj = json as Record<string, unknown>;
  const unknown = Object.keys(obj).filter(k => !(ERAS as string[]).includes(k));
  if (unknown.length > 0) throw new Error(`eras: unknown era ${unknown.join(", ")}`);
  const out = {} as Eras;
  for (const era of ERAS) {
    const e = obj[era];
    if (typeof e !== "object" || e === null || Array.isArray(e)) throw new Error(`eras: ${era} is missing or not an object`);
    const { from, to, snapshots, ...rest } = e as Record<string, unknown>;
    const extra = Object.keys(rest);
    if (extra.length > 0) throw new Error(`eras: ${era} has unknown keys ${extra.join(", ")}`);
    for (const [key, y] of [["from", from], ["to", to]] as const) {
      if (typeof y !== "number" || !Number.isInteger(y)) throw new Error(`eras: ${era} ${key} is not a whole number`);
      if (y === 0) throw new Error(`eras: ${era} ${key} is year 0, which Globeyear does not have`);
    }
    if ((to as number) < (from as number)) throw new Error(`eras: ${era} ends before it starts`);
    if (!Array.isArray(snapshots)) throw new Error(`eras: ${era} snapshots is missing or not a list`);
    snapshots.forEach((y: unknown, i: number) => {
      if (typeof y !== "number" || !Number.isInteger(y)) throw new Error(`eras: ${era} has a snapshot year that is not a whole number: ${JSON.stringify(y)}`);
      if (y < (from as number) || y > (to as number)) throw new Error(`eras: snapshot year ${y} is outside ${era} (${from} to ${to})`);
      if (i > 0 && y === snapshots[i - 1]) throw new Error(`eras: ${era} repeats year ${y}`);
      if (i > 0 && y < snapshots[i - 1]) throw new Error(`eras: ${era} is not sorted: ${y} follows ${snapshots[i - 1]}`);
    });
    out[era] = { from: from as number, to: to as number, snapshots: snapshots as number[] };
  }
  for (let i = 1; i < ERAS.length; i++) {
    const before = out[ERAS[i - 1]], e = out[ERAS[i]];
    const next = before.to === -1 ? 1 : before.to + 1;
    if (e.from !== next) throw new Error(`eras: ${ERAS[i]} does not follow on from ${ERAS[i - 1]}: it starts in ${e.from}, not ${next}`);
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
