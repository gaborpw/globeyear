// Atoms: the fixed pieces of land the history table hands out to countries. A whole Natural Earth country is one atom;
// a "split" country is cut into its provinces instead, so a later table can give them to different owners in different years.
import { geoArea } from "d3-geo";
import type { Feature, FeatureCollection, Geometry } from "geojson";

export type Atom = { id: string; name: string; parent: string; areaKm2: number };

const EARTH_RADIUS_KM = 6371.0088;
// Province codes we trust as ids; anything else (Natural Earth has odd ones for China) falls back to adm1_code.
const CLEAN_ISO = /^[A-Z]{2}-[A-Z0-9]{1,3}$/;

type Props = Record<string, unknown>;

function str(props: Props | null | undefined, key: string): string {
  const v = props?.[key];
  if (typeof v !== "string" || v === "") throw new Error(`feature is missing property ${key}`);
  return v;
}

/** Area of a geometry in km². A ring wound the "wrong" way makes d3 return the whole globe minus the shape, so any polygon over a hemisphere is flipped back. */
export function areaKm2(geometry: Geometry): number {
  const polygons =
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : null;
  if (!polygons) throw new Error(`cannot measure a ${geometry.type}`);
  let steradians = 0;
  for (const coordinates of polygons) {
    const a = geoArea({ type: "Polygon", coordinates });
    steradians += a > 2 * Math.PI ? 4 * Math.PI - a : a;
  }
  return steradians * EARTH_RADIUS_KM ** 2;
}

/** Cuts the two Natural Earth files into atoms: `A0:<ADM0_A3>` per whole country and `A1:<ADM0_A3>:<province code>` per province of each country in `split`. */
export function buildAtoms(
  admin0: FeatureCollection,
  admin1: FeatureCollection,
  split: string[],
): { atoms: Atom[]; geo: FeatureCollection } {
  const atoms: Atom[] = [];
  const features: Feature[] = [];
  const seen = new Set<string>();
  const add = (id: string, name: string, parent: string, geometry: Geometry) => {
    if (seen.has(id)) throw new Error(`duplicate atom id ${id}`);
    seen.add(id);
    atoms.push({ id, name, parent, areaKm2: areaKm2(geometry) });
    features.push({ type: "Feature", properties: { id, name, parent }, geometry });
  };

  const splitSet = new Set(split);
  for (const f of admin0.features) {
    const code = str(f.properties, "ADM0_A3");
    if (!splitSet.has(code)) add(`A0:${code}`, str(f.properties, "NAME"), code, f.geometry);
  }

  const found = new Set<string>();
  for (const f of admin1.features) {
    const parent = str(f.properties, "adm0_a3");
    if (!splitSet.has(parent)) continue;
    found.add(parent);
    const iso = f.properties?.iso_3166_2;
    const code = typeof iso === "string" && CLEAN_ISO.test(iso) ? iso : str(f.properties, "adm1_code");
    add(`A1:${parent}:${code}`, str(f.properties, "name"), parent, f.geometry);
  }
  for (const code of split) if (!found.has(code)) throw new Error(`no provinces for ${code}`);

  return { atoms, geo: { type: "FeatureCollection", features } };
}
