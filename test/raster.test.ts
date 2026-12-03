// Tests for the 0.1-degree grid that measures land without exact polygon overlay: which cells a shape fills, and how much area that is.
import type { MultiPolygon } from "geojson";
import { expect, test } from "vitest";
import { areaKm2 } from "../src/atoms.ts";
import { CELL_KM2, GRID_H, GRID_W, rasterise, runsKm2 } from "../src/raster.ts";

const box = (x: number, y: number, w: number, h: number) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
const multi = (...polygons: number[][][][]): MultiPolygon => ({ type: "MultiPolygon", coordinates: polygons });
const cells = (runs: Int32Array) => {
  let n = 0;
  for (let k = 0; k < runs.length; k += 3) n += runs[k + 2] - runs[k + 1];
  return n;
};

test("the grid's cells add up to the whole globe", () => {
  expect(GRID_W).toBe(3600);
  expect(GRID_H).toBe(1800);
  const globe = CELL_KM2.reduce((s, a) => s + a, 0) * GRID_W;
  expect(globe / (4 * Math.PI * 6371.0088 ** 2)).toBeCloseTo(1, 9);
});

test("a 10-degree square fills exactly the cells whose centres it holds, and measures within 0.5% of its true area", () => {
  const g = multi([box(0, 0, 10, 10)]);
  const runs = rasterise(g);
  expect(cells(runs)).toBe(10000);
  expect(Math.abs(runsKm2(runs) / areaKm2(g) - 1)).toBeLessThan(0.005);
});

test("winding does not matter, holes are left out, and parts add up", () => {
  const ccw = box(0, 0, 10, 10);
  expect(rasterise(multi([[...ccw].reverse()]))).toEqual(rasterise(multi([ccw])));
  expect(cells(rasterise(multi([box(0, 0, 10, 10), box(2, 2, 2, 2)])))).toBe(10000 - 400);
  expect(cells(rasterise(multi([box(0, 0, 10, 10)], [box(20, 0, 5, 10)])))).toBe(10000 + 5000);
});

test("shapes on the edges of the map stay inside the grid", () => {
  expect(cells(rasterise(multi([box(-180, -90, 10, 10)])))).toBe(10000);
  expect(cells(rasterise(multi([box(170, 80, 10, 10)])))).toBe(10000);
});

test("a sliver between two rows of cell centres fills nothing", () => {
  expect(cells(rasterise(multi([box(0, 0.06, 10, 0.03)])))).toBe(0);
});
