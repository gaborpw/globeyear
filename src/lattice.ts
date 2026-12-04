// The output lattice every play file is drawn on, and the repair that makes every shape on it simple. Both compilers use it.
// Why: d3 clips each shape at the horizon of the globe, and a ring that is not simple (it retraces a line, has a zero-width spike, crosses or overlaps itself)
// can make it join the clipped pieces the wrong way round and fill the whole visible disc in that shape's colour for a frame. The compilers used to simplify first
// and snap to a grid last, and snapping collapses small detail into exactly such rings. So the order here is: snap, repair with mapshaper's -clean until nothing is
// off the lattice and no ring has a fault, THEN simplify (which only removes points, so what is on the lattice and valid stays so), and repair once more.
// `encode` then writes the shapes as TopoJSON whose arcs are the lattice's own integers, so nothing is rounded after the checks.
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import mapshaper from "mapshaper";
import { feature } from "topojson-client";
import type { Topology } from "topojson-client";
import { topology } from "topojson-server";

/**
 * One step of the lattice in degrees of longitude and of latitude, and its first point: half a step in from -180 and from -90, so lattice points are -179.982 + i * 0.036
 * and -89.991 + j * 0.018 with i and j from 0 to 9999. Every point is exact at three decimals. The half-step shift is deliberate: d3 paints the whole visible disc when a
 * ring vertex lies exactly on the horizon, which round views (centred on the equator, a pole or a meridian) produce for a vertex at latitude 0 or +-90 or at longitude 0,
 * +-90 or +-180. On this lattice no vertex can have such a coordinate, and the pole is never a vertex. A source coordinate of exactly 180 or 90 snaps to the last point.
 */
export const LON_STEP = 0.036;
export const LAT_STEP = 0.018;
const LON_ORIGIN = -179.982;
const LAT_ORIGIN = -89.991;
const LAST = 9999;
/** The most rounds of snap and clean `repaired` tries before it gives up. */
export const MAX_ROUNDS = 8;

const clamp = (i: number) => Math.min(LAST, Math.max(0, i));
const lonIndex = (x: number) => clamp(Math.round((x - LON_ORIGIN) / LON_STEP));
const latIndex = (y: number) => clamp(Math.round((y - LAT_ORIGIN) / LAT_STEP));
// The lattice's own value, three decimals as text and back, is the one that survives a JSON round trip.
/** The longitude and latitude of lattice index i and j. */
export const lonOf = (i: number) => Number((LON_ORIGIN + i * LON_STEP).toFixed(3));
export const latOf = (j: number) => Number((LAT_ORIGIN + j * LAT_STEP).toFixed(3));

type Rings = number[][][];
const ringsOf = (g: Polygon | MultiPolygon): Rings[] => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);

function mapPoints(g: Polygon | MultiPolygon, f: (p: number[]) => number[]): Polygon | MultiPolygon {
  const ring = (r: number[][]) => r.map(f);
  return g.type === "Polygon" ? { type: "Polygon", coordinates: g.coordinates.map(ring) } : { type: "MultiPolygon", coordinates: g.coordinates.map(poly => poly.map(ring)) };
}

const onlyAreas = (fc: FeatureCollection): Array<Feature<Polygon | MultiPolygon>> => {
  const out: Array<Feature<Polygon | MultiPolygon>> = [];
  for (const f of fc.features) {
    if (f.geometry === null) continue;
    if (f.geometry.type !== "Polygon" && f.geometry.type !== "MultiPolygon") throw new Error(`lattice: a ${f.geometry.type} is not an area`);
    out.push(f as Feature<Polygon | MultiPolygon>);
  }
  return out;
};

/**
 * Every coordinate moved to the nearest lattice point and written to three decimals. A feature with no geometry is dropped.
 * With `every` above 1, to the nearest point whose indices are both multiples of `every` (a coarser grid that is still on the lattice).
 */
export function snap(fc: FeatureCollection, every = 1): FeatureCollection {
  const coarse = (i: number) => (every === 1 ? i : clamp(Math.round(i / every) * every));
  return {
    type: "FeatureCollection",
    features: onlyAreas(fc).map(f => ({ type: "Feature", properties: f.properties, geometry: mapPoints(f.geometry, p => [lonOf(coarse(lonIndex(p[0]))), latOf(coarse(latIndex(p[1])))]) })),
  };
}

/** How many coordinates are not lattice points. */
export function offLattice(fc: FeatureCollection): number {
  let n = 0;
  for (const f of onlyAreas(fc)) {
    mapPoints(f.geometry, p => {
      if (p[0] !== lonOf(lonIndex(p[0])) || p[1] !== latOf(latIndex(p[1]))) n++;
      return p;
    });
  }
  return n;
}

export type RingFault = "tooFew" | "zeroArea" | "duplicate" | "spike" | "retrace" | "repeatedPoint" | "crossing" | "touch" | "overlap";

const cross = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

/** The sign of the cross product of the edge e with the vector from its start to point p: which side of the edge's line p is on (0 on the line). */
const sideOf = (x: number[], y: number[], e: number, p: number) => {
  const e2 = (e + 1) % x.length;
  return Math.sign(cross(x[e], y[e], x[e2], y[e2], x[p], y[p]));
};

/** Vertex v is known to be on the line of edge e. If it is inside the edge (not an end of it), record a `crossing` when the points before and after v are on opposite sides of the edge, else a `touch`. */
function vertexOnEdge(x: number[], y: number[], v: number, e: number, found: Set<RingFault>): void {
  const n = x.length, e2 = (e + 1) % n;
  if ((x[v] === x[e] && y[v] === y[e]) || (x[v] === x[e2] && y[v] === y[e2])) return; // an end of the edge: a shared vertex, judged with the repeated points
  if (x[v] < Math.min(x[e], x[e2]) || x[v] > Math.max(x[e], x[e2]) || y[v] < Math.min(y[e], y[e2]) || y[v] > Math.max(y[e], y[e2])) return;
  const before = sideOf(x, y, e, (v + n - 1) % n), after = sideOf(x, y, e, (v + 1) % n);
  if (before === 0 || after === 0) return; // an edge of the ring runs along e from v: that is an `overlap` (or a `retrace` or `spike` when it is next to e), reported on its own
  found.add(before * after < 0 ? "crossing" : "touch");
}

/**
 * Do the two visits a and b of a repeated vertex make the ring pass through itself there? Around the vertex the four edges (the one in and the one out of each visit) are sorted by angle,
 * with exact integer cross products: if they alternate between the two visits the ring crosses itself, and if each visit's pair is together it only touches. Edges that point the same way
 * (or a visit with a zero-length edge) have no order here; they are `overlap`, `spike` or `duplicate`, which are reported on their own.
 */
function interleaved(x: number[], y: number[], a: number, b: number): boolean {
  const n = x.length;
  const around = (visit: number, other: number, who: number) => {
    const p = other === 0 ? (visit + n - 1) % n : (visit + 1) % n;
    return { dx: x[p] - x[visit], dy: y[p] - y[visit], who };
  };
  const arms = [around(a, 0, 0), around(a, 1, 0), around(b, 0, 1), around(b, 1, 1)];
  if (arms.some(v => v.dx === 0 && v.dy === 0)) return false;
  const half = (v: { dx: number; dy: number }) => (v.dy > 0 || (v.dy === 0 && v.dx > 0) ? 0 : 1);
  const turn = (u: { dx: number; dy: number }, v: { dx: number; dy: number }) => u.dx * v.dy - u.dy * v.dx; // positive: v is anticlockwise of u
  arms.sort((u, v) => half(u) - half(v) || -Math.sign(turn(u, v)));
  for (let k = 0; k < 3; k++) if (half(arms[k]) === half(arms[k + 1]) && turn(arms[k], arms[k + 1]) === 0) return false;
  return arms[0].who !== arms[1].who && arms[1].who !== arms[2].who && arms[2].who !== arms[3].who;
}

/**
 * Do two non-adjacent edges of a ring (points x[], y[], edge i runs from point i to point i+1, cyclic) properly cross, lie on one line and share more than a point, or does a vertex of
 * one lie on the inside of the other? A vertex on the inside of an edge is a `crossing` when the ring goes through that edge there (the points before and after the vertex are on
 * opposite sides of it) and a `touch` when it stays on one side.
 * Edges go into a grid of cells about one edge wide on average; a pair is tested only in the cell holding the larger of their two bounding-box corners,
 * so it is tested once and a long coast costs little. All numbers are lattice integers, so every product is exact.
 */
function edgeFaults(x: number[], y: number[], found: Set<RingFault>): void {
  const n = x.length;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, x[i]); maxX = Math.max(maxX, x[i]);
    minY = Math.min(minY, y[i]); maxY = Math.max(maxY, y[i]);
  }
  const cell = Math.max(1, Math.ceil(Math.sqrt(((maxX - minX + 1) * (maxY - minY + 1)) / n)));
  const key = (cx: number, cy: number) => cx * 100_003 + cy;
  const grid = new Map<number, number[]>();
  const lox = new Array<number>(n), loy = new Array<number>(n), hix = new Array<number>(n), hiy = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    lox[i] = Math.min(x[i], x[j]); hix[i] = Math.max(x[i], x[j]);
    loy[i] = Math.min(y[i], y[j]); hiy[i] = Math.max(y[i], y[j]);
    for (let cx = Math.floor((lox[i] - minX) / cell); cx <= Math.floor((hix[i] - minX) / cell); cx++) {
      for (let cy = Math.floor((loy[i] - minY) / cell); cy <= Math.floor((hiy[i] - minY) / cell); cy++) {
        const k = key(cx, cy);
        const list = grid.get(k);
        if (list) list.push(i);
        else grid.set(k, [i]);
      }
    }
  }
  for (const [k, list] of grid) {
    for (let p = 0; p < list.length; p++) {
      for (let q = p + 1; q < list.length; q++) {
        const i = Math.min(list[p], list[q]), j = Math.max(list[p], list[q]);
        if (j - i === 1 || (i === 0 && j === n - 1)) continue; // adjacent edges: spike and retrace cover them
        if (hix[i] < lox[j] || hix[j] < lox[i] || hiy[i] < loy[j] || hiy[j] < loy[i]) continue;
        const rx = Math.floor((Math.max(lox[i], lox[j]) - minX) / cell), ry = Math.floor((Math.max(loy[i], loy[j]) - minY) / cell);
        if (key(rx, ry) !== k) continue;
        const i2 = (i + 1) % n, j2 = (j + 1) % n;
        if ((x[i] === x[i2] && y[i] === y[i2]) || (x[j] === x[j2] && y[j] === y[j2])) continue; // a duplicate point has no direction; it is reported as `duplicate`
        const d1 = cross(x[i], y[i], x[i2], y[i2], x[j], y[j]), d2 = cross(x[i], y[i], x[i2], y[i2], x[j2], y[j2]);
        const d3 = cross(x[j], y[j], x[j2], y[j2], x[i], y[i]), d4 = cross(x[j], y[j], x[j2], y[j2], x[i2], y[i2]);
        if (d1 === 0 && d2 === 0 && d3 === 0 && d4 === 0) {
          const alongX = x[i] !== x[i2];
          const lo = alongX ? Math.max(lox[i], lox[j]) : Math.max(loy[i], loy[j]);
          const hi = alongX ? Math.min(hix[i], hix[j]) : Math.min(hiy[i], hiy[j]);
          if (hi > lo) found.add("overlap");
        } else if (Math.sign(d1) * Math.sign(d2) < 0 && Math.sign(d3) * Math.sign(d4) < 0) {
          found.add("crossing");
        } else {
          // At most one vertex of each edge can be on the other's line here (two would make the edges collinear, handled above). One that is, and is neither end of that edge, is inside it.
          if (d1 === 0) vertexOnEdge(x, y, j, i, found);
          if (d2 === 0) vertexOnEdge(x, y, j2, i, found);
          if (d3 === 0) vertexOnEdge(x, y, i, j, found);
          if (d4 === 0) vertexOnEdge(x, y, i2, j, found);
        }
      }
    }
  }
}

/**
 * What is wrong with a closed ring (first point equals last), judged on the lattice's integer indexes so no floating-point comparison is involved; [] means simple.
 * - tooFew: fewer than 3 distinct points. Nothing else is reported then.
 * - zeroArea: the shoelace sum is 0. duplicate: two consecutive points are equal.
 * - spike: the points before and after a point are equal (also a repeatedPoint, which is reported too).
 * - retrace: three consecutive points are collinear and the direction reverses.
 * - repeatedPoint: a point occurs twice, closing point not counted. A ring that touches itself at one shared vertex, its edges not interleaving there, has this and nothing more.
 * - crossing: two non-adjacent edges properly cross, or the ring passes through itself at a vertex: at a repeated point where the two visits' edges interleave around it
 *   (a figure eight), or at a vertex on the inside of another edge with the ring on opposite sides of that edge before and after it. Such a ring also has repeatedPoint at a repeated point.
 * - touch: a vertex lies on the inside of a non-adjacent edge and the ring stays on one side of that edge. Unlike repeatedPoint it is not accepted anywhere.
 * - overlap: two non-adjacent edges are collinear and share more than a point.
 */
export function ringFaults(ring: number[][]): RingFault[] {
  const closed = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
  const pts = closed ? ring.slice(0, -1) : ring;
  const x = pts.map(p => lonIndex(p[0])), y = pts.map(p => latIndex(p[1]));
  const n = x.length;
  const visits = new Map<number, number[]>();
  const found = new Set<RingFault>();
  for (let i = 0; i < n; i++) {
    const k = x[i] * 100_003 + y[i];
    const list = visits.get(k);
    if (list) {
      found.add("repeatedPoint");
      list.push(i);
    } else visits.set(k, [i]);
  }
  if (visits.size < 3) return ["tooFew"];
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const a = (i + n - 1) % n, c = (i + 1) % n;
    area2 += x[i] * y[c] - x[c] * y[i];
    if (x[i] === x[c] && y[i] === y[c]) found.add("duplicate");
    else if (x[a] === x[c] && y[a] === y[c]) found.add("spike");
    else if (cross(x[a], y[a], x[i], y[i], x[c], y[c]) === 0 && (x[i] - x[a]) * (x[c] - x[i]) + (y[i] - y[a]) * (y[c] - y[i]) < 0) found.add("retrace");
  }
  if (area2 === 0) found.add("zeroArea");
  for (const list of visits.values()) {
    for (let p = 0; p < list.length && !found.has("crossing"); p++) {
      for (let q = p + 1; q < list.length; q++) if (interleaved(x, y, list[p], list[q])) found.add("crossing");
    }
  }
  edgeFaults(x, y, found);
  const order: RingFault[] = ["tooFew", "zeroArea", "duplicate", "spike", "retrace", "repeatedPoint", "crossing", "touch", "overlap"];
  return order.filter(k => found.has(k));
}

/** Every ring with a fault: which feature (index into `features`), which ring (counting the rings of the feature in order, outer ring first), and what is wrong. */
export function faults(fc: FeatureCollection): Array<{ feature: number; ring: number; faults: RingFault[] }> {
  const out: Array<{ feature: number; ring: number; faults: RingFault[] }> = [];
  fc.features.forEach((f, feature) => {
    if (f.geometry === null || (f.geometry.type !== "Polygon" && f.geometry.type !== "MultiPolygon")) return;
    let ring = 0;
    for (const poly of ringsOf(f.geometry)) {
      for (const r of poly) {
        const found = ringFaults(r);
        if (found.length > 0) out.push({ feature, ring, faults: found });
        ring++;
      }
    }
  });
  return out;
}

/**
 * Runs mapshaper commands over a feature collection and reads the answer back as one, in the same order minus every feature that has nothing left.
 * TopoJSON out, not GeoJSON: mapshaper's GeoJSON writer winds outer rings the other way round from d3, which would draw each shape as the whole globe minus itself;
 * topojson-client's feature() keeps the winding d3 wants. precision=0.001 keeps lattice points exact (`rounded` false leaves every coordinate as mapshaper computed it,
 * for work done before anything is on the lattice, where rounding to 0.001 would erase a speck). -quiet keeps mapshaper from printing.
 */
export async function reshape(fc: FeatureCollection, commands: string, rounded = true): Promise<FeatureCollection> {
  const out = await mapshaper.applyCommands(`-quiet -i in.json ${commands} -o format=topojson no-quantization ${rounded ? "precision=0.001 " : ""}out.json`, { "in.json": JSON.stringify(fc) });
  const text = out["out.json"];
  if (text === undefined) return { type: "FeatureCollection", features: [] };
  const result = JSON.parse(String(text)) as Topology;
  const name = Object.keys(result.objects)[0];
  if (name === undefined) return { type: "FeatureCollection", features: [] };
  const read = feature(result, result.objects[name]) as FeatureCollection;
  return { type: "FeatureCollection", features: read.features.filter(f => f.geometry !== null && (f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon")) };
}

/** Simplifies to this percent of the points, keeping every shape. Only removes points, so a shape on the lattice stays on it. */
export const simplified = (fc: FeatureCollection, percent: number): Promise<FeatureCollection> => reshape(fc, `-simplify ${percent}% keep-shapes`);

/** Simplifies so that no point moves more than mapshaper's `interval` of this many metres, keeping every shape. Only removes points, as `simplified`. */
export const simplifiedTo = (fc: FeatureCollection, intervalM: number): Promise<FeatureCollection> => reshape(fc, `-simplify interval=${intervalM} keep-shapes`);

/** True when every point of the ring lies on one straight line (in lattice steps, so exactly): a ring with no area at all, not a bow tie whose two lobes cancel. */
function flatRing(ring: number[][]): boolean {
  const x = ring.map(p => lonIndex(p[0])), y = ring.map(p => latIndex(p[1]));
  for (let i = 1; i < x.length; i++) if (x[i] !== x[0] || y[i] !== y[0]) {
    for (let k = i + 1; k < x.length; k++) if (cross(x[0], y[0], x[i], y[i], x[k], y[k]) !== 0) return false;
    return true;
  }
  return true;
}

/**
 * The shapes without their flat rings (every point on one line, so no land), dropping a polygon whose outer ring is flat and, as `reshape` does, a feature
 * with nothing left; the rest keep their order and properties. mapshaper's -clean can leave such a ring (one was a four-point sliver off Texel in an
 * early-modern map), and the ring check rightly refuses it as zeroArea and retrace, so the repair drops it rather than give up.
 */
export function withoutFlatRings(fc: FeatureCollection): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: fc.features.flatMap((f): Feature[] => {
      const g = f.geometry;
      if (g === null || (g.type !== "Polygon" && g.type !== "MultiPolygon")) return [f];
      const polygons = ringsOf(g).filter(poly => !flatRing(poly[0])).map(poly => poly.filter(r => !flatRing(r)));
      if (polygons.length === 0) return [];
      return [{ ...f, geometry: g.type === "Polygon" && polygons.length === 1 ? { type: "Polygon", coordinates: polygons[0] } : { type: "MultiPolygon", coordinates: polygons } }];
    }),
  };
}

/** `repaired`, and how many rounds it took. Tests use the count to show the loop stops at once on clean input. */
export async function repairedIn(fc: FeatureCollection, cleanOptions = "", label = ""): Promise<{ fc: FeatureCollection; rounds: number }> {
  let current = fc;
  let off = 0;
  let bad = 0;
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    current = withoutFlatRings(await reshape(snap(current), `-clean ${cleanOptions}`));
    off = offLattice(current);
    // A ring that only touches itself at one vertex is allowed (repeatedPoint): -clean leaves such rings as they are and they do not make d3 flash.
    bad = faults(current).filter(f => f.faults.some(k => k !== "repeatedPoint")).length;
    if (off === 0 && bad === 0) return { fc: current, rounds: round };
  }
  throw new Error(`lattice: ${label === "" ? "" : `${label}: `}still ${bad} rings with faults and ${off} points off the lattice after ${MAX_ROUNDS} rounds`);
}

/** The shapes on the lattice with every ring simple: snap, `-clean` (with `cleanOptions`), measure, and repeat until nothing is off the lattice and no ring has a fault (`-clean` adds points where edges cross, which can be off the lattice). Throws after 8 rounds, naming `label` (what was being repaired: a layer, a snapshot year) when one is given. */
export async function repaired(fc: FeatureCollection, cleanOptions = "", label = ""): Promise<FeatureCollection> {
  return (await repairedIn(fc, cleanOptions, label)).fc;
}

/** One arc as lattice integers, delta-encoded: the first point absolute, every other the step from the one before. Throws on a point that is not on the lattice. */
const delta = (arc: number[][], context: string): number[][] => {
  let px = 0, py = 0;
  return arc.map(([lon, lat]) => {
    const i = lonIndex(lon), j = latIndex(lat);
    if (lon !== lonOf(i) || lat !== latOf(j)) throw new Error(`lattice: ${context} point ${lon},${lat} is not on the lattice`);
    const d = [i - px, j - py];
    px = i;
    py = j;
    return d;
  });
};

/**
 * TopoJSON of the shapes with arcs written as lattice integers, delta-encoded (the first point absolute, then steps), and the transform that turns them back into degrees:
 * x = value * 0.036 - 179.982, y = value * 0.018 - 89.991. Lossless for input on the lattice, and it throws on a coordinate that is not. The topology is built WITHOUT topojson-server's
 * own quantization, so equal lattice points share arcs and a border between two shapes is one arc, which the colouring finds with `neighbors`.
 */
export function encode(fc: FeatureCollection, objectName: string): Topology {
  const exact = topology({ [objectName]: fc });
  let minI = Infinity, maxI = -Infinity, minJ = Infinity, maxJ = -Infinity;
  for (const arc of exact.arcs) {
    for (const [lon, lat] of arc) {
      const i = lonIndex(lon), j = latIndex(lat);
      minI = Math.min(minI, i); maxI = Math.max(maxI, i);
      minJ = Math.min(minJ, j); maxJ = Math.max(maxJ, j);
    }
  }
  const arcs = exact.arcs.map(arc => delta(arc, objectName));
  const bbox = arcs.length === 0 ? [0, 0, 0, 0] : [lonOf(minI), latOf(minJ), lonOf(maxI), latOf(maxJ)];
  return { type: "Topology", transform: { scale: [LON_STEP, LAT_STEP], translate: [LON_ORIGIN, LAT_ORIGIN] }, bbox, objects: exact.objects, arcs };
}
