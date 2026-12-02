// Shared by the snapshot and modern real-data tests: does one part of a play file make d3's geoPath draw a ring round the whole visible disc?
// A thin sliver sitting on the horizon of an orthographic view can (clipAngle 90), which paints every ocean in the part's colour, and neither
// geoArea nor geoContains notices. The probe puts the part's centroid on the horizon at twelve bearings and looks at what geoPath draws.
import { geoArea, geoCentroid, geoLength, geoOrthographic, geoPath } from "d3-geo";
import type { Polygon } from "geojson";
import type { Topology } from "topojson-client";
import { feature } from "topojson-client";

const SCALE = 470;
const SIZE = 500;
/** One grid cell of the play files' 1e4 quantization at the equator, in steradians. */
export const CELL = ((360 / 1e4) * Math.PI / 180) ** 2;

type Part = number[][][];
const poly = (part: Part): Polygon => ({ type: "Polygon", coordinates: part });
const rad = Math.PI / 180;

/** The point 90 degrees from `c` along `bearing` (degrees from north): that is where the view must be centred for `c` to sit on the horizon. */
function ninetyAway(c: [number, number], bearing: number): [number, number] {
  const lat = Math.asin(Math.cos(c[1] * rad) * Math.cos(bearing * rad));
  const lon = c[0] * rad + Math.atan2(Math.sin(bearing * rad) * Math.cos(c[1] * rad), -Math.sin(c[1] * rad) * Math.sin(lat));
  return [lon / rad, lat / rad];
}

/** True when, at any of twelve bearings (every 30 degrees), a ring drawn for this part spans more than 80% of the disc in both directions. */
export function flashesAtHorizon(part: Part): boolean {
  const shape = poly(part);
  const centroid = geoCentroid(shape);
  if (!Number.isFinite(centroid[0]) || !Number.isFinite(centroid[1])) return true;
  const limit = 0.8 * 2 * SCALE;
  for (let bearing = 0; bearing < 360; bearing += 30) {
    const centre = ninetyAway(centroid, bearing);
    const projection = geoOrthographic().rotate([-centre[0], -centre[1]]).translate([SIZE, SIZE]).scale(SCALE).clipAngle(90);
    const rings: number[][][] = [];
    const context = {
      beginPath() {},
      moveTo(x: number, y: number) { rings.push([[x, y]]); },
      lineTo(x: number, y: number) { rings[rings.length - 1].push([x, y]); },
      closePath() {},
      arc() {},
    };
    geoPath(projection, context)(shape);
    for (const ring of rings) {
      const xs = ring.map(p => p[0]);
      const ys = ring.map(p => p[1]);
      if (Math.max(...xs) - Math.min(...xs) > limit && Math.max(...ys) - Math.min(...ys) > limit) return true;
    }
  }
  return false;
}

/** Area divided by the square of the outer ring's length. */
export function thinnessOf(part: Part): number {
  const length = geoLength({ type: "LineString", coordinates: part[0] });
  return length > 0 ? geoArea(poly(part)) / (length * length) : 0;
}

/** Every part of every shape in a play file that is small (under 50 grid cells), thin (under 1e-3) or has fewer than 5 points: the ones that can flash. */
export function suspectParts(play: Topology): Part[] {
  const out: Part[] = [];
  for (const g of play.objects.w.geometries!) {
    const f = (feature(play, g) as { geometry: { type: string; coordinates: unknown } | null }).geometry;
    if (f === null) continue;
    const parts = (f.type === "Polygon" ? [f.coordinates] : f.coordinates) as Part[];
    for (const p of parts) if (geoArea(poly(p)) < 50 * CELL || thinnessOf(p) < 1e-3 || p[0].length < 5) out.push(p);
  }
  return out;
}
