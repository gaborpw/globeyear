// Tests for fitting a split country's provinces to its outline (src/conform.ts), so a split never moves a country's coast or borders.
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon } from "geojson";
import { describe, expect, test } from "vitest";
import { areaKm2 } from "../src/atoms.ts";
import type { Atom } from "../src/atoms.ts";
import { conformProvinces } from "../src/conform.ts";
import { addedOnEdges, withAdded } from "../src/cuts.ts";
import { asReleasedCodes, hasSources, realAtoms, realCollections, realGeo, splitCodes } from "../src/real.ts";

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
});

describe.skipIf(!hasSources())("the real split countries", () => {
  test("each country split for 1880 is exactly its outline, cut pieces included", () => {
    const released = new Set(asReleasedCodes());
    const geo = realGeo();
    for (const code of splitCodes().filter(c => !released.has(c))) {
      const outline = realCollections().admin0.features.find(f => f.properties?.ADM0_A3 === code)!.geometry as Polygon | MultiPolygon;
      const parts = geo.features.filter(f => f.properties?.parent === code).map(f => f.geometry as Polygon | MultiPolygon);
      const whole = areaKm2(withAdded(outline, addedOnEdges(outline, parts)));
      const sum = realAtoms().filter(a => a.parent === code).reduce((s, a) => s + a.areaKm2, 0);
      // mapshaper's clip drops specks under its snapping distance, at most about 1e-6 of a country (Lithuania 1.04e-6).
      expect(Math.abs(sum - whole) / whole, code).toBeLessThan(2e-6);
    }
  });

  test("a neighbour of a split country keeps its outline: Liechtenstein, San Marino and Andorra", () => {
    for (const code of ["LIE", "SMR", "AND"]) {
      const raw = realCollections().admin0.features.find(f => f.properties?.ADM0_A3 === code)!.geometry as Polygon | MultiPolygon;
      const now = realGeo().features.find(f => f.properties?.id === `A0:${code}`)!.geometry as Polygon | MultiPolygon;
      // Only points the split put on its edges are new, and d3 measures an edge with a new point as two great circles: compare like with like.
      const same = areaKm2(withAdded(raw, addedOnEdges(raw, [now])));
      expect(Math.abs(areaKm2(now) - same) / same, code).toBeLessThan(1e-9);
      const kept = new Set((now.type === "Polygon" ? now.coordinates : now.coordinates.flat()).flat().map(p => `${p[0]},${p[1]}`));
      for (const p of (raw.type === "Polygon" ? raw.coordinates : raw.coordinates.flat()).flat()) expect(kept.has(`${p[0]},${p[1]}`), code).toBe(true);
    }
  });
});
