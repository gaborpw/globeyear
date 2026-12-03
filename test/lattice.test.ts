// Tests for src/lattice.ts, which has no source files behind it: snapping to the output lattice, the ring fault definitions, the repair loop and the integer encoding.
import type { Feature, FeatureCollection } from "geojson";
import { feature, neighbors } from "topojson-client";
import type { Topology } from "topojson-client";
import { describe, expect, test } from "vitest";
import { LAT_STEP, LON_STEP, encode, faults, offLattice, repaired, repairedIn, ringFaults, snap, withoutFlatRings } from "../src/lattice.ts";
import type { RingFault } from "../src/lattice.ts";

// Lattice points are written to three decimals: lon = -179.982 + i * 0.036, lat = -89.991 + j * 0.018 (half a step in from the edge, so none is ever at 0, 90 or 180).
const lon = (i: number) => Number((-179.982 + i * LON_STEP).toFixed(3));
const lat = (j: number) => Number((-89.991 + j * LAT_STEP).toFixed(3));
/** A ring from lattice indexes, given as [i, j] pairs counted from the centre of the lattice, closed automatically. */
const ring = (...pts: Array<[number, number]>): number[][] => {
  const r = pts.map(([i, j]) => [lon(5000 + i), lat(5000 + j)]);
  return [...r, r[0]];
};
const square = (x: number, y: number, size = 10): number[][] => ring([x, y], [x, y + size], [x + size, y + size], [x + size, y]);
const fc = (...geometries: Array<{ type: "Polygon"; coordinates: number[][][] } | { type: "MultiPolygon"; coordinates: number[][][][] }>): FeatureCollection => ({
  type: "FeatureCollection",
  features: geometries.map((geometry, i) => ({ type: "Feature", properties: { n: i }, geometry })),
});
const polygon = (...rings: number[][][]) => ({ type: "Polygon" as const, coordinates: rings });

const decimals = (v: number) => (String(v).split(".")[1] ?? "").length;
const allPoints = (f: FeatureCollection): number[][] =>
  f.features.flatMap(x => (x.geometry.type === "Polygon" ? [x.geometry.coordinates] : x.geometry.type === "MultiPolygon" ? x.geometry.coordinates : []).flatMap(p => p.flatMap(r => r)));
/** The area of a ring on the lattice in square steps (shoelace), so tests compare areas without floating-point drift. */
const stepsArea = (r: number[][]) => {
  let a = 0;
  for (let i = 0; i + 1 < r.length; i++) {
    const [x0, y0] = [Math.round((r[i][0] + 180) / LON_STEP), Math.round((r[i][1] + 90) / LAT_STEP)];
    const [x1, y1] = [Math.round((r[i + 1][0] + 180) / LON_STEP), Math.round((r[i + 1][1] + 90) / LAT_STEP)];
    a += x0 * y1 - x1 * y0;
  }
  return Math.abs(a) / 2;
};
const ringsAreaOf = (f: FeatureCollection) =>
  f.features.reduce((sum, x) => sum + (x.geometry.type === "Polygon" ? [x.geometry.coordinates] : x.geometry.type === "MultiPolygon" ? x.geometry.coordinates : []).reduce((s, p) => s + stepsArea(p[0]) - p.slice(1).reduce((h, r) => h + stepsArea(r), 0), 0), 0);

describe("snap and offLattice", () => {
  test("a point snaps to the nearest lattice point", () => {
    // 0.4 of a step either side of a lattice point still snaps to that point.
    const near = [lon(5100) + 0.4 * LON_STEP, lat(5200) - 0.4 * LAT_STEP];
    const out = snap(fc(polygon([near, [lon(5100), lat(5200)], [lon(5101), lat(5200)], near])));
    const first = (out.features[0].geometry as { coordinates: number[][][] }).coordinates[0][0];
    expect(first).toEqual([lon(5100), lat(5200)]);
  });

  test("a tie goes to one of its two neighbours, the same one every time, and a negative value snaps like a positive one", () => {
    const tie = lon(5100) + LON_STEP / 2;
    const run = () => (snap(fc(polygon([[tie, 0.5], [0, 0], [1, 1], [tie, 0.5]]))).features[0].geometry as { coordinates: number[][][] }).coordinates[0][0][0];
    expect([lon(5100), lon(5101)]).toContain(run());
    expect(run()).toBe(run());
    const out = (snap(fc(polygon([[-0.001, -0.0089], [-90.017, -45.5], [-0.001, 45.51], [-0.001, -0.0089]]))).features[0].geometry as { coordinates: number[][][] }).coordinates[0];
    expect(out[0]).toEqual([lon(4999), lat(4999)]);
    expect(out[0]).toEqual([-0.018, -0.009]);
    expect(out[1]).toEqual([lon(2499), lat(2472)]);
    expect(out[2]).toEqual([lon(4999), lat(7528)]);
  });

  test("no lattice point is on the equator, a pole, longitude 0, 90 or 180, and 180 or 90 snap to the last point", () => {
    for (let i = 0; i < 10000; i++) {
      expect([0, 90, -90, 180, -180]).not.toContain(lon(i));
      expect([0, 90, -90]).not.toContain(lat(i));
      expect(String(lon(i)).split(".")[1].length).toBeLessThanOrEqual(3);
    }
    expect(lon(0)).toBe(-179.982);
    expect(lat(0)).toBe(-89.991);
    const out = (snap(fc(polygon([[180, 90], [-180, -90], [0, 0], [180, 90]]))).features[0].geometry as { coordinates: number[][][] }).coordinates[0];
    expect(out[0]).toEqual([lon(9999), lat(9999)]);
    expect(out[1]).toEqual([lon(0), lat(0)]);
  });

  test("the output has at most three decimals, and offLattice is 0 after snap", () => {
    const messy = fc(polygon([[12.34567891, 1.23456789], [13.5, 7.7777777], [20.000001, 3.14159], [12.34567891, 1.23456789]]));
    const out = snap(messy);
    expect(offLattice(messy)).toBeGreaterThan(0);
    expect(offLattice(out)).toBe(0);
    for (const p of allPoints(out)) expect(Math.max(decimals(p[0]), decimals(p[1]))).toBeLessThanOrEqual(3);
  });

  test("offLattice counts exactly the points that are off", () => {
    // Four points: two on the lattice, one a hair off in longitude, one a hair off in latitude (a closing point counts too).
    const f = fc(polygon([[lon(10), lat(10)], [lon(10) + 0.001, lat(11)], [lon(11), lat(11) + 0.001], [lon(11), lat(10)], [lon(10), lat(10)]]));
    expect(offLattice(f)).toBe(2);
    expect(offLattice(fc(polygon(square(0, 0))))).toBe(0);
  });

  test("a feature with no geometry is dropped by snap", () => {
    const f: FeatureCollection = { type: "FeatureCollection", features: [{ type: "Feature", properties: { a: 1 }, geometry: null as never }, { type: "Feature", properties: { a: 2 }, geometry: polygon(square(0, 0)) }] };
    expect(snap(f).features.map(x => x.properties)).toEqual([{ a: 2 }]);
  });
});

describe("ringFaults", () => {
  const kinds = (r: number[][]): RingFault[] => ringFaults(r);

  test("a plain square, a concave ring and a ring with collinear points going straight on have no fault", () => {
    expect(kinds(square(0, 0))).toEqual([]);
    expect(kinds(ring([0, 0], [0, 10], [5, 5], [10, 10], [10, 0]))).toEqual([]);
    expect(kinds(ring([0, 0], [0, 5], [0, 10], [10, 10], [10, 0]))).toEqual([]);
  });

  test("fewer than 3 distinct points is tooFew and nothing else", () => {
    expect(kinds(ring([0, 0], [4, 4]))).toEqual(["tooFew"]);
    expect(kinds(ring([0, 0], [0, 0], [0, 0]))).toEqual(["tooFew"]);
  });

  test("a ring of three points on one line has zero area, and goes out and back on that line", () => {
    // Out and straight back: (0,0) (5,0) (10,0): the shoelace sum is 0, and the ring goes out and returns on the same line, so it also retraces.
    expect(kinds(ring([0, 0], [5, 0], [10, 0]))).toEqual(["zeroArea", "retrace"]);
  });

  test("two equal consecutive points are a duplicate, and a repeated point too", () => {
    expect(kinds(ring([0, 0], [0, 10], [0, 10], [10, 10], [10, 0]))).toEqual(["duplicate", "repeatedPoint"]);
  });

  test("a zero-width spike is a spike, a repeated point and, as its tip reverses, no retrace of its own", () => {
    // The ring goes up to (5,20) and straight back down to (5,10): the points before and after (5,20) are equal.
    expect(kinds(ring([0, 0], [0, 10], [5, 10], [5, 20], [5, 10], [10, 10], [10, 0]))).toEqual(["spike", "repeatedPoint"]);
  });

  test("a line walked out along and then back over itself is a retrace", () => {
    // (0,10) (5,10) (3,10) (10,10): at (5,10) the direction reverses on one line, and no point repeats.
    expect(kinds(ring([0, 0], [0, 10], [5, 10], [3, 10], [10, 10], [10, 0]))).toEqual(["retrace", "overlap"]);
  });

  test("a point that occurs twice is repeatedPoint, and a ring touching itself at one vertex has only that", () => {
    // Two squares joined at the single vertex (10,10): a figure of eight that touches without crossing.
    expect(kinds(ring([0, 0], [0, 10], [10, 10], [10, 20], [20, 20], [20, 10], [10, 10], [10, 0]))).toEqual(["repeatedPoint"]);
  });

  test("a ring that touches itself at one vertex without passing through has only repeatedPoint, whichever way round it is walked", () => {
    // An hourglass: the two visits to (10,10) use the corners NW and NE, then SE and SW, so their edges do not interleave around the vertex.
    const hourglass = ring([0, 0], [0, 20], [10, 10], [20, 20], [20, 0], [10, 10]);
    expect(kinds(hourglass)).toEqual(["repeatedPoint"]);
    expect(kinds([...hourglass].reverse())).toEqual(["repeatedPoint"]);
  });

  test("a ring that passes through itself at a shared vertex (a figure eight) is a crossing as well as a repeatedPoint", () => {
    // The two visits to (10,10) come in from SW and out to NNE, then in from SE and out to NW: around the vertex the edges go in, other, out, other.
    const eight = ring([0, 0], [10, 10], [20, 30], [20, 0], [10, 10], [0, 20]);
    expect(kinds(eight)).toEqual(["repeatedPoint", "crossing"]);
    expect(kinds([...eight].reverse())).toEqual(["repeatedPoint", "crossing"]);
  });

  test("a vertex on the inside of another edge of the ring is a touch, when the ring stays on one side of that edge", () => {
    // The vertex (5,10) lies on the edge (0,10)-(10,10), and the points before and after it are both below that edge.
    const pinched = ring([0, 0], [0, 10], [10, 10], [10, 0], [7, 0], [5, 10], [3, 0]);
    expect(kinds(pinched)).toEqual(["touch"]);
    expect(kinds([...pinched].reverse())).toEqual(["touch"]);
  });

  test("a vertex on the inside of another edge of the ring is a crossing when the ring goes through that edge there", () => {
    // The vertex (5,5) lies on the edge (10,0)-(0,10), with the points before and after it on opposite sides of that edge, and no two edges cross properly.
    const through = ring([-2, -2], [5, 5], [10, 10], [10, 0], [0, 10]);
    expect(kinds(through)).toEqual(["crossing"]);
    expect(kinds([...through].reverse())).toEqual(["crossing"]);
  });

  test("two edges that cross are a crossing", () => {
    // A lopsided bow tie: (0,0) (10,10) (10,0) (0,12). The even one, (0,10) at the end, has two lobes of equal and opposite area, so its shoelace sum is 0 and it is also zeroArea.
    expect(kinds(ring([0, 0], [10, 10], [10, 0], [0, 12]))).toEqual(["crossing"]);
    expect(kinds(ring([0, 0], [10, 10], [10, 0], [0, 10]))).toEqual(["zeroArea", "crossing"]);
  });

  test("two edges on one line that share more than a point are an overlap", () => {
    // An L whose far arm doubles back along the first edge's line without touching at a vertex: edges (0,0)-(10,0) and (8,0)-(2,0)... built as a closed loop.
    expect(kinds(ring([0, 0], [10, 0], [10, 5], [8, 5], [8, 0], [2, 0], [2, 5], [0, 5]))).toEqual(["overlap"]);
  });

  test("a long ring with one crossing far apart is found", () => {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < 400; i++) pts.push([i, 0]);
    pts.push([400, 300]);
    for (let i = 399; i >= 0; i--) pts.push([i, i === 200 ? -5 : 1 + (i % 2)]); // goes below the first edge row at one place only
    pts.push([0, 1]);
    expect(kinds(ring(...pts))).toContain("crossing");
  });

  test("faults lists the ring and feature of each fault and nothing else", () => {
    const bowtie = ring([0, 0], [10, 10], [10, 0], [0, 12]);
    const out = faults(fc(polygon(square(0, 0)), { type: "MultiPolygon", coordinates: [polygon(square(20, 0)).coordinates, polygon(square(40, 0), bowtie).coordinates] }));
    expect(out).toEqual([{ feature: 1, ring: 2, faults: ["crossing"] }]);
  });
});

describe("repaired", () => {
  test("a square with a zero-width spike comes back simple and with the same area", async () => {
    const spiked = ring([0, 0], [0, 10], [5, 10], [5, 20], [5, 10], [10, 10], [10, 0]);
    const input = fc(polygon(spiked));
    expect(faults(input).length).toBeGreaterThan(0);
    const out = await repaired(input);
    expect(out.features).toHaveLength(1);
    expect(faults(out)).toEqual([]);
    expect(offLattice(out)).toBe(0);
    expect(ringsAreaOf(out)).toBe(100);
  });

  test("two overlapping squares come back flat, with no shared interior, and every ring simple", async () => {
    const out = await repaired(fc(polygon(square(0, 0, 10)), polygon(square(5, 5, 10))), "overlap-rule=min-area");
    expect(out.features).toHaveLength(2);
    expect(faults(out)).toEqual([]);
    expect(offLattice(out)).toBe(0);
    // Flat: the squares are 100 steps each and share 25; with the overlap given to one of them, the two areas add up to the union, 175.
    expect(ringsAreaOf(out)).toBe(175);
  });

  test("it stops at once on input that is already clean: one round, the same shapes", async () => {
    const input = fc(polygon(square(0, 0, 10)), polygon(square(10, 0, 10)));
    const { fc: out, rounds } = await repairedIn(input);
    expect(rounds).toBe(1);
    expect(ringsAreaOf(out)).toBe(200);
    expect(out.features.map(f => f.properties)).toEqual([{ n: 0 }, { n: 1 }]);
  });

  test("input off the lattice needs no more than a few rounds and ends on the lattice", async () => {
    const f = fc(polygon([[1.1111, 1.1111], [1.1111, 9.9999], [9.9999, 9.9999], [9.9999, 1.1111], [1.1111, 1.1111]]));
    const { fc: out, rounds } = await repairedIn(f);
    expect(rounds).toBeLessThanOrEqual(3);
    expect(offLattice(out)).toBe(0);
    expect(faults(out)).toEqual([]);
  });
});

test("a ring whose points all lie on one line is dropped, with its polygon when it is the outer ring and its feature when nothing is left; a bow tie of zero signed area is kept", () => {
  const x = (i: number) => -179.982 + i * LON_STEP, y = (j: number) => -89.991 + j * LAT_STEP;
  const r = (...pts: Array<[number, number]>) => [...pts, pts[0]].map(([i, j]) => [Number(x(i).toFixed(3)), Number(y(j).toFixed(3))]);
  const box = r([0, 0], [0, 10], [10, 10], [10, 0]);
  const line = r([2, 2], [4, 4], [6, 6], [4, 4]);
  const bowTie = r([20, 0], [30, 10], [30, 0], [20, 10]);
  const input = {
    type: "FeatureCollection" as const,
    features: [
      { type: "Feature" as const, properties: { n: 0 }, geometry: { type: "MultiPolygon" as const, coordinates: [[box, line], [line], [bowTie]] } },
      { type: "Feature" as const, properties: { n: 1 }, geometry: { type: "Polygon" as const, coordinates: [line] } },
    ],
  };
  const out = withoutFlatRings(input);
  expect(out.features[0].geometry).toEqual({ type: "MultiPolygon", coordinates: [[box], [bowTie]] });
  // A feature with nothing left is dropped, as reshape drops one.
  expect(out.features.map(f => f.properties)).toEqual([{ n: 0 }]);
});

describe("encode", () => {
  const a = polygon(square(0, 0, 10));
  const b = polygon(square(10, 0, 10)); // shares the edge x = 10 with a

  test("the round trip through topojson-client gives back the input coordinates, to three decimals", () => {
    const input = fc(a, b, { type: "MultiPolygon", coordinates: [polygon(square(-30, -30, 7)).coordinates, polygon(square(40, 40, 3), ring([41, 41], [41, 42], [42, 42], [42, 41])).coordinates] });
    const topology = encode(input, "w");
    const back = feature(topology, topology.objects.w) as FeatureCollection;
    expect(back.features).toHaveLength(3);
    const round = (g: unknown): unknown => (Array.isArray(g) ? g.map(round) : typeof g === "number" ? Number(g.toFixed(3)) : g);
    back.features.forEach((f, i) => {
      // topojson stitches rings from arcs, so a ring may start at another point of itself (and then closes there): compare the sets of points, and the ring counts.
      const set = (x: Feature, fix: (p: number[]) => unknown) => [...new Set(allPoints({ type: "FeatureCollection", features: [x] }).map(p => String(fix(p))))].sort();
      expect(set(f, p => round(p))).toEqual(set(input.features[i], p => p));
      const rings = (x: Feature) => (x.geometry.type === "Polygon" ? [x.geometry.coordinates] : (x.geometry as { coordinates: number[][][][] }).coordinates).flat().length;
      expect(rings(f)).toBe(rings(input.features[i]));
      expect(f.properties).toEqual({ n: i });
    });
  });

  test("the arcs are integers and delta-encoded, and the top-level keys are exactly these", () => {
    const topology = encode(fc(a, b), "w");
    expect(Object.keys(topology).sort()).toEqual(["arcs", "bbox", "objects", "transform", "type"]);
    expect(topology.transform).toEqual({ scale: [LON_STEP, LAT_STEP], translate: [-179.982, -89.991] });
    expect(topology.bbox).toEqual([lon(5000), lat(5000), lon(5020), lat(5010)]);
    for (const arc of topology.arcs) for (const p of arc) for (const v of p) expect(Number.isInteger(v)).toBe(true);
    // The first point of an arc is absolute (the shared edge starts at a corner of both squares, index 5010 across and 5000 or 5010 up); the rest are small steps.
    expect(topology.arcs.some(arc => arc[0][0] === 5010 && arc[0][1] === 5010)).toBe(true);
    expect(topology.arcs.some(arc => arc.slice(1).every(p => Math.abs(p[0]) <= 10 && Math.abs(p[1]) <= 10))).toBe(true);
  });

  test("two squares sharing an edge share an arc", () => {
    const topology = encode(fc(a, b), "w");
    const n = neighbors(topology.objects.w.geometries!);
    expect(n).toEqual([[1], [0]]);
    expect(topology.arcs.length).toBe(3);
  });

  test("an off-lattice coordinate throws", () => {
    const off = fc(polygon([[0.0004, 0], [0.0004, 1], [1, 1], [0.0004, 0]]));
    expect(() => encode(off, "w")).toThrow(/lattice/);
  });

  test("a topology of shapes does not change their ring direction", () => {
    // A square wound clockwise (the way d3 wants an outer ring) is still clockwise after the round trip.
    const clockwise = square(0, 0, 10);
    const topology = encode(fc(polygon(clockwise)), "w");
    const back = (feature(topology, topology.objects.w.geometries![0]) as Feature).geometry as { coordinates: number[][][] };
    const signed = (r: number[][]) => r.slice(0, -1).reduce((s, p, i) => s + (r[i + 1][0] - p[0]) * (r[i + 1][1] + p[1]), 0);
    expect(Math.sign(signed(back.coordinates[0]))).toBe(Math.sign(signed(clockwise)));
  });

  test("it carries no more than the topology it was given: object, geometries and their properties", () => {
    const topology: Topology = encode(fc(a), "w");
    expect(Object.keys(topology.objects)).toEqual(["w"]);
    expect(topology.objects.w.geometries!.map(g => g.properties)).toEqual([{ n: 0 }]);
  });
});
