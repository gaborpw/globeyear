// Shared by the snapshot and modern real-data tests: does one part of a play file make d3's geoPath draw a ring round the whole visible disc?
// A thin sliver sitting on the horizon of an orthographic view can (clipAngle 90), which paints every ocean in the part's colour, and neither
// geoArea nor geoContains notices. The probe puts the part's centroid on the horizon at twelve bearings and looks at what geoPath draws.
import { geoArea, geoCentroid, geoLength, geoOrthographic, geoPath } from "d3-geo";
import type { Polygon } from "geojson";
import type { Topology } from "topojson-client";
import { feature } from "topojson-client";
import { geoContains } from "d3-geo";
import { PALETTE_SIZE } from "../src/colours.ts";
import { LAT_STEP, LON_STEP, latOf, lonOf, ringFaults } from "../src/lattice.ts";

const SCALE = 470;
const SIZE = 500;
/** A square of 0.036 degrees at the equator, in steradians: the size of one cell of the old 1e4 grid, kept so that "small" means what it did when suspectParts was written (the lattice's own cell is half as tall). */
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

/**
 * Every ring of a play file, read from the file's own integer arcs (absolute integers, no floating point, shared arcs reversed as the geometry says) and judged by `ringFaults`.
 * Returns how many rings there were, how many have a repeated point (allowed: a ring touching itself at one vertex), the rings with any other fault, and the parts (polygons,
 * as degrees) that have a ring with a repeated point, which the horizon probe must clear too. Integers are turned into lattice degrees only to call `ringFaults`, which works
 * on the integer index again, so a file on another grid is still judged on its own integers.
 */
export function checkPlay(play: Topology): { rings: number; repeated: number; faulty: string[]; repeatedParts: Part[] } {
  const arcs = play.arcs.map(a => {
    let x = 0, y = 0;
    return a.map(([dx, dy]) => [(x += dx), (y += dy)]);
  });
  const ringOf = (idx: number[]) => {
    const pts: number[][] = [];
    for (const i of idx) {
      const a = i < 0 ? arcs[~i].slice().reverse() : arcs[i];
      for (let k = pts.length ? 1 : 0; k < a.length; k++) pts.push([lonOf(a[k][0]), latOf(a[k][1])]);
    }
    return pts;
  };
  let rings = 0, repeated = 0;
  const faulty: string[] = [];
  const repeatedParts: Part[] = [];
  play.objects.w.geometries!.forEach((g, gi) => {
    const polygons = g.type === "Polygon" ? [g.arcs as number[][]] : g.type === "MultiPolygon" ? (g.arcs as number[][][]) : [];
    const parts: Part[] = [];
    const f = (feature(play, g) as { geometry: { type: string; coordinates: unknown } | null }).geometry;
    if (f !== null) parts.push(...((f.type === "Polygon" ? [f.coordinates] : f.coordinates) as Part[]));
    polygons.forEach((polygon, pi) => {
      let hasRepeat = false;
      polygon.forEach((idx, ri) => {
        rings++;
        const found = ringFaults(ringOf(idx));
        if (found.includes("repeatedPoint")) {
          repeated++;
          hasRepeat = true;
        }
        const other = found.filter(k => k !== "repeatedPoint");
        if (other.length > 0) faulty.push(`geometry ${gi} part ${pi} ring ${ri}: ${other.join("+")}`);
      });
      if (hasRepeat && parts[pi] !== undefined) repeatedParts.push(parts[pi]);
    });
  });
  return { rings, repeated, faulty, repeatedParts };
}

/** View centres (lon, lat) where round numbers meet the lattice: the axes, the poles and a few in between. */
export const AXIS_VIEWS: Array<[number, number]> = [[0, 0], [90, 0], [180, 0], [270, 0], [45, 0], [0, 90], [0, -90], [0, 45], [180, -45]];

/**
 * What would a browser paint? Draws the part with geoPath (orthographic, clipAngle 90, centred at `centre`) into a recording context, then decides for nine pixels whether each is
 * inside the drawn path under the NON-ZERO winding rule, as a canvas fill does, and compares with geoContains for the place the pixel shows. True when two or more disagree
 * (one is tolerated: a pixel can fall exactly on a seam). d3 paints the whole disc when a ring vertex lies exactly on the horizon, which round view centres on a round lattice produce.
 */
export function paintsWrongly(part: Part, centre: [number, number]): boolean {
  const size = 1000, scale = 470;
  const shape = poly(part);
  const projection = geoOrthographic().rotate([-centre[0], -centre[1]]).translate([size / 2, size / 2]).scale(scale).clipAngle(90);
  const rings: number[][][] = [];
  const context = {
    beginPath() {},
    moveTo(x: number, y: number) { rings.push([[x, y]]); },
    lineTo(x: number, y: number) { rings[rings.length - 1].push([x, y]); },
    closePath() {},
    arc() {},
  };
  geoPath(projection, context)(shape);
  const winding = (px: number, py: number) => {
    let w = 0;
    for (const r of rings) {
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [x1, y1] = r[j], [x2, y2] = r[i];
        const side = (x2 - x1) * (py - y1) - (px - x1) * (y2 - y1);
        if (y1 <= py) { if (y2 > py && side > 0) w++; } else if (y2 <= py && side < 0) w--;
      }
    }
    return w;
  };
  let wrong = 0;
  for (const [fx, fy] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5], [0.35, 0.35], [-0.35, -0.35], [0.6, -0.3], [-0.3, 0.6]]) {
    const px = size / 2 + fx * scale, py = size / 2 + fy * scale;
    const at = projection.invert!([px, py]);
    if (!at) continue;
    if ((winding(px, py) !== 0) !== geoContains(shape, at)) wrong++;
  }
  return wrong >= 2;
}

/** The views for one part: the nine fixed ones, plus (when `own`) its own centroid on the horizon at eight bearings. */
function viewsOf(part: Part, own: boolean): Array<[number, number]> {
  if (!own) return AXIS_VIEWS;
  const centroid = geoCentroid(poly(part));
  if (!Number.isFinite(centroid[0]) || !Number.isFinite(centroid[1])) return AXIS_VIEWS;
  return [...AXIS_VIEWS, ...[0, 45, 90, 135, 180, 225, 270, 315].map(b => ninetyAway(centroid, b))];
}

/** Every part of a play file, as polygons in degrees, with the colour of its shape. */
export function allParts(play: Topology): Array<{ part: Part; c: number }> {
  const out: Array<{ part: Part; c: number }> = [];
  for (const g of play.objects.w.geometries!) {
    const f = (feature(play, g) as { geometry: { type: string; coordinates: unknown } | null }).geometry;
    if (f === null) continue;
    for (const part of (f.type === "Polygon" ? [f.coordinates] : f.coordinates) as Part[]) out.push({ part, c: (g.properties as { c: number }).c });
  }
  return out;
}

/** Parts that are the neutral shape's, or have a vertex within one lattice cell of latitude 0 or +-90, or of longitude 0, +-90 or +-180: where d3 can meet an exact coincidence. */
export function axisParts(play: Topology): Part[] {
  const near = (v: number, targets: number[], step: number) => targets.some(t => Math.abs(v - t) <= step * 1.001);
  return allParts(play).filter(({ part, c }) => c === PALETTE_SIZE || part.some(ring => ring.some(p => near(p[1], [0, 90, -90], LAT_STEP) || near(p[0], [0, 90, -90, 180, -180], LON_STEP)))).map(x => x.part);
}

/** The parts (of `parts`) that paint wrongly at some view, described for a failure message. */
export function wrongPainters(parts: Part[], own: boolean): string[] {
  const bad: string[] = [];
  for (const part of parts) {
    const views = viewsOf(part, own).filter(v => paintsWrongly(part, v));
    if (views.length > 0) bad.push(`${Math.round(geoArea(poly(part)) * 6371.0088 ** 2)} km2, ${part[0].length} points, first ${JSON.stringify(part[0][0])}, wrong at ${views.slice(0, 3).map(v => v.map(x => x.toFixed(0)).join(",")).join(" ")}`);
  }
  return bad;
}
