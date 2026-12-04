// Tests for fitting a split country's provinces to its outline (src/conform.ts), so a split never moves a country's coast or borders.
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon } from "geojson";
import { describe, expect, test } from "vitest";
import { areaKm2 } from "../src/atoms.ts";
import type { Atom } from "../src/atoms.ts";
import { conformProvinces } from "../src/conform.ts";
import { addedOnEdges, withAdded } from "../src/cuts.ts";
import { asReleasedCodes, hasSources, loadSplitList, realAtoms, realCollections, realGeo, splitCodes } from "../src/real.ts";

const square = (x0: number, y0: number, x1: number, y1: number): Polygon => ({ type: "Polygon", coordinates: [[[x0, y0], [x0, y1], [x1, y1], [x1, y0], [x0, y0]]] });
const feature = (props: Record<string, unknown>, g: Geometry): Feature => ({ type: "Feature", properties: props, geometry: g });

describe("conformProvinces", () => {
  // Country XXX is the square 0..10 by 0..10, its neighbour YYY the square 10..20. XXX's provinces overshoot the outline on the west
  // (from -1), stop short of the north edge (at 9) and run into YYY (to 10.5 on the east): all three must come back to the outline.
  const admin0: FeatureCollection = { type: "FeatureCollection", features: [feature({ ADM0_A3: "XXX" }, square(0, 0, 10, 10)), feature({ ADM0_A3: "YYY" }, square(10, 0, 20, 10))] };
  const geo: FeatureCollection = {
    type: "FeatureCollection",
    features: [
      feature({ id: "A1:XXX:X-W", name: "West", parent: "XXX" }, square(-1, 0, 4, 9)),
      feature({ id: "A1:XXX:X-E", name: "East", parent: "XXX" }, square(4, 0, 10.5, 9)),
      feature({ id: "A0:YYY", name: "Y", parent: "YYY" }, square(10, 0, 20, 10)),
    ],
  };
  const atoms: Atom[] = geo.features.map(f => ({ id: String(f.properties!.id), name: String(f.properties!.name), parent: String(f.properties!.parent), areaKm2: areaKm2(f.geometry) }));

  test("the provinces tile the outline exactly, and the neighbour keeps its land", async () => {
    const out = await conformProvinces(atoms, geo, admin0, ["XXX"]);
    const shape = (id: string) => out.geo.features.find(f => f.properties?.id === id)!.geometry as Polygon | MultiPolygon;
    const outline = admin0.features[0].geometry as Polygon;
    const sides = [shape("A1:XXX:X-W"), shape("A1:XXX:X-E")];
    const whole = areaKm2(withAdded(outline, addedOnEdges(outline, sides)));
    expect(Math.abs(sides.reduce((s, g) => s + areaKm2(g), 0) - whole)).toBeLessThan(whole * 1e-6);
    for (const g of sides) for (const [x, y] of (g.type === "Polygon" ? g.coordinates : g.coordinates.flat()).flat()) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(10);
      expect(y).toBeLessThanOrEqual(10);
    }
    // The strip north of 9 is outline land no province covered: each part of it joins the province it lies against.
    expect(areaKm2(shape("A1:XXX:X-W"))).toBeGreaterThan(areaKm2(square(0, 0, 4, 9)));
    expect(Math.abs(areaKm2(shape("A0:YYY")) - areaKm2(square(10, 0, 20, 10)))).toBeLessThan(1e-6 * areaKm2(square(10, 0, 20, 10)));
    expect(out.atoms.find(a => a.id === "A1:XXX:X-E")!.areaKm2).toBeCloseTo(areaKm2(shape("A1:XXX:X-E")), 6);
  });

  test("a country with no outline, or a province wholly outside it, is an error", async () => {
    await expect(conformProvinces(atoms, geo, admin0, ["ZZZ"])).rejects.toThrow("no outline for ZZZ");
    const outside: FeatureCollection = { ...geo, features: [...geo.features, feature({ id: "A1:XXX:X-F", name: "Far", parent: "XXX" }, square(30, 30, 31, 31))] };
    const more = [...atoms, { id: "A1:XXX:X-F", name: "Far", parent: "XXX", areaKm2: 1 }];
    await expect(conformProvinces(more, outside, admin0, ["XXX"])).rejects.toThrow("A1:XXX:X-F lies outside the outline of XXX");
  });

  // Natural Earth's provinces can overlap. One that lies wholly inside another keeps nothing when the provinces are joined, and would
  // otherwise keep its own unfitted shape.
  test("a province that loses all its land to another province when they are joined is an error", async () => {
    const inner: FeatureCollection = { ...geo, features: [...geo.features, feature({ id: "A1:XXX:X-I", name: "Inner", parent: "XXX" }, square(1, 1, 2, 2))] };
    const more = [...atoms, { id: "A1:XXX:X-I", name: "Inner", parent: "XXX", areaKm2: 1 }];
    await expect(conformProvinces(more, inner, admin0, ["XXX"])).rejects.toThrow("province A1:XXX:X-I of XXX has no shape after fitting");
  });
});

describe("the split list", () => {
  // `git show v0.1.0:data/split-countries.json`: the countries split in release v0.1.0, whose provinces keep Natural Earth's edges.
  const V010 = ["DEU", "YEM", "VNM", "MYS", "IDN", "IND", "CAN", "CMR", "CHN", "MAR", "RUS"];

  test("the countries whose provinces are kept as released are exactly those split in v0.1.0", () => {
    expect(asReleasedCodes()).toEqual(V010);
  });

  test("a list without asReleased, or with a country there that is not split, is refused", () => {
    expect(loadSplitList({ countries: ["DEU", "FRA"], asReleased: ["DEU"], why: {} })).toEqual({ countries: ["DEU", "FRA"], asReleased: ["DEU"] });
    expect(() => loadSplitList({ countries: ["DEU"] })).toThrow("split-countries.json: asReleased:");
    expect(() => loadSplitList({ countries: ["DEU"], asReleased: ["DEU", "FRA"] })).toThrow("split-countries.json: asReleased: FRA is not in countries");
  });
});

// Points and edges of the real shapes, put in 0.1-degree cells so a big country's thousands of points are each checked against a few neighbours.
type Shape = Polygon | MultiPolygon;
const ringsOf = (g: Shape): number[][][] => (g.type === "Polygon" ? g.coordinates : g.coordinates.flat());
const key = (p: number[]) => `${p[0]},${p[1]}`;
/** How near a point must be to an edge to lie on it, in degrees squared, as src/cuts.ts decides it. */
const ON_EDGE = 1e-14;
const CELL = 0.1;
const cellOf = (x: number, y: number) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
/** The keys of the cells around `p`: its own and the eight next to it, so anything within a tenth of a cell is found. */
const around = (p: number[]) => [-1, 0, 1].flatMap(i => [-1, 0, 1].map(j => cellOf(p[0] + i * CELL, p[1] + j * CELL)));
function distance2(p: number[], a: number[], b: number[]): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = dx * dx + dy * dy;
  const s = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
  const [x, y] = [a[0] + s * dx - p[0], a[1] + s * dy - p[1]];
  return x * x + y * y;
}
/** The squared distance, in degrees, from `p` to the nearest edge of `g`, or Infinity past a tenth of a cell. */
function edgeDistance2(g: Shape): (p: number[]) => number {
  const cells = new Map<string, number[][][]>();
  for (const r of ringsOf(g)) {
    for (let i = 1; i < r.length; i++) {
      const [a, b] = [r[i - 1], r[i]];
      for (let x = Math.floor(Math.min(a[0], b[0]) / CELL); x <= Math.floor(Math.max(a[0], b[0]) / CELL); x++) {
        for (let y = Math.floor(Math.min(a[1], b[1]) / CELL); y <= Math.floor(Math.max(a[1], b[1]) / CELL); y++) cells.set(`${x},${y}`, [...(cells.get(`${x},${y}`) ?? []), [a, b]]);
      }
    }
  }
  return p => Math.min(Infinity, ...around(p).flatMap(k => (cells.get(k) ?? []).map(([a, b]) => distance2(p, a, b))));
}
/** True when `p` lies strictly inside `g` (even-odd over all its rings); a point on an edge is not inside. */
function strictlyInside(p: number[], g: Shape, toEdge: (p: number[]) => number): boolean {
  if (toEdge(p) < ON_EDGE) return false;
  let inside = false;
  for (const r of ringsOf(g)) {
    for (let i = 1; i < r.length; i++) {
      const [a, b] = [r[i - 1], r[i]];
      if (a[1] > p[1] !== b[1] > p[1] && p[0] < a[0] + ((p[1] - a[1]) * (b[0] - a[0])) / (b[1] - a[1])) inside = !inside;
    }
  }
  return inside;
}

describe.skipIf(!hasSources())("the real split countries", () => {
  const released = new Set(asReleasedCodes());
  const fitted = () => splitCodes().filter(c => !released.has(c));
  const outlineOf = (code: string) => realCollections().admin0.features.find(f => f.properties?.ADM0_A3 === code)!.geometry as Shape;
  const partsOf = (code: string) => realGeo().features.filter(f => f.properties?.parent === code).map(f => f.geometry as Shape);

  test("each country split for 1880 is exactly its outline, cut pieces included", () => {
    expect(fitted().length).toBeGreaterThan(0);
    for (const code of fitted()) {
      const outline = outlineOf(code);
      const whole = areaKm2(withAdded(outline, addedOnEdges(outline, partsOf(code))));
      const sum = realAtoms().filter(a => a.parent === code).reduce((s, a) => s + a.areaKm2, 0);
      // They agree to 2.2e-7 of a country at most (Italy).
      expect(Math.abs(sum - whole) / whole, code).toBeLessThan(1e-6);
    }
  });

  // Areas can agree while the lines differ (a province's coast that runs out to sea here and short of it there), so the points are checked too.
  test("the outer edge of each such country's atoms runs along its outline: every point is an outline point or lies on an outline edge", () => {
    for (const code of fitted()) {
      const outline = outlineOf(code);
      const vertices = new Set(ringsOf(outline).flat().map(key));
      const toOutline = edgeDistance2(outline);
      // An edge that only one of the country's atoms has is on the country's outer edge; an edge two of them share is a line inside it.
      const edges = new Map<string, number[][]>();
      for (const g of partsOf(code)) {
        for (const r of ringsOf(g)) {
          for (let i = 1; i < r.length; i++) {
            const k = [key(r[i - 1]), key(r[i])].sort().join(" ");
            edges.set(k, edges.has(k) ? [] : [r[i - 1], r[i]]);
          }
        }
      }
      const outer = [...edges.values()].flat();
      expect(outer.length, code).toBeGreaterThan(0);
      const off = outer.filter(p => !vertices.has(key(p)) && toOutline(p) >= ON_EDGE);
      expect(off.slice(0, 3), `${code}: ${off.length} points off the outline`).toEqual([]);
    }
  });

  test("every outline point on a land border with a neighbour is a point of one of the country's atoms", () => {
    const owners = new Map<string, Set<string>>();
    for (const f of realCollections().admin0.features) {
      for (const p of ringsOf(f.geometry as Shape).flat()) owners.set(key(p), (owners.get(key(p)) ?? new Set()).add(String(f.properties?.ADM0_A3)));
    }
    for (const code of fitted()) {
      const kept = new Set(partsOf(code).flatMap(g => ringsOf(g).flat()).map(key));
      const border = [...new Set(ringsOf(outlineOf(code)).flat().map(key))].filter(k => owners.get(k)!.size > 1);
      expect(border.length, code).toBeGreaterThan(0);
      const lost = border.filter(k => !kept.has(k));
      expect(lost.slice(0, 3), `${code}: ${lost.length} of ${border.length} border points lost`).toEqual([]);
    }
  });

  test("the provinces around Liechtenstein, San Marino, the Vatican and Andorra stop at their border and keep its every point", () => {
    const hosts: Record<string, string> = { LIE: "AUT", SMR: "ITA", VAT: "ITA", AND: "FRA" };
    for (const [code, host] of Object.entries(hosts)) {
      expect(fitted(), code).toContain(host);
      const small = outlineOf(code);
      const toBorder = edgeDistance2(small);
      const provinces = partsOf(host);
      // No point of the host's provinces lies inside the small country, so none of them covers any of its land.
      const inside = provinces.flatMap(g => ringsOf(g).flat()).filter(p => strictlyInside(p, small, toBorder));
      expect(inside.slice(0, 3), `${code}: ${inside.length} points of ${host}'s provinces inside it`).toEqual([]);
      // Every point of the border the two outlines share is a point of the host's provinces, so the border is the same line on both sides.
      const hostOutline = new Set(ringsOf(outlineOf(host)).flat().map(key));
      const shared = ringsOf(small).flat().map(key).filter(k => hostOutline.has(k));
      expect(shared.length, code).toBeGreaterThan(0);
      const kept = new Set(provinces.flatMap(g => ringsOf(g).flat()).map(key));
      const lost = shared.filter(k => !kept.has(k));
      expect(lost.slice(0, 3), `${code}: ${lost.length} of ${shared.length} border points missing from ${host}'s provinces`).toEqual([]);
    }
  });
});
