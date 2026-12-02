// A fixed 0.1-degree grid over the globe, for measuring land where exact polygon overlay would be slow: which shapes cover a cell, and how much
// area a set of cells is. Used to count the distinct Cliopatria maps (src/cliopatria-spans.ts), whose shapes, unlike the modern atoms, share no
// fixed pieces. A cell is filled when its centre is inside the shape (even-odd rule per polygon, so winding does not matter and holes are left
// out). At 0.1 degrees a cell is about 124 km2 at the equator; Cliopatria's own areas agree with the grid's to 0.4% on average.
import type { MultiPolygon } from "geojson";

export const CELLS_PER_DEGREE = 10;
export const GRID_W = 360 * CELLS_PER_DEGREE;
export const GRID_H = 180 * CELLS_PER_DEGREE;
const EARTH_RADIUS_KM = 6371.0088;
const RAD = Math.PI / 180;

/** The area in km2 of one cell in grid row j (row 0 is the band from -90 to -89.9). */
export const CELL_KM2 = Float64Array.from({ length: GRID_H }, (_, j) => {
  const south = -90 + j / CELLS_PER_DEGREE, north = -90 + (j + 1) / CELLS_PER_DEGREE;
  return EARTH_RADIUS_KM ** 2 * (RAD / CELLS_PER_DEGREE) * (Math.sin(north * RAD) - Math.sin(south * RAD));
});

/** The first cell index whose centre is at or past `v` degrees along an axis starting at `origin`. */
const firstCentre = (v: number, origin: number) => Math.ceil((v - origin) * CELLS_PER_DEGREE - 0.5);

/**
 * The cells a shape fills, as runs: flat triples (row j, first column i0, end column i1 exclusive). Each polygon is scanned row by row at the
 * cells' centre latitude; the crossings of its rings are paired in order, so a hole's crossings cut it out. Parts may give overlapping runs.
 */
export function rasterise(geometry: MultiPolygon): Int32Array {
  const runs: number[] = [];
  for (const polygon of geometry.coordinates) {
    const rows = new Map<number, number[]>();
    for (const ring of polygon) {
      for (let k = 1; k < ring.length; k++) {
        const [x0, y0] = ring[k - 1], [x1, y1] = ring[k];
        if (y0 === y1) continue;
        // Half-open in latitude, so a vertex shared by two edges is crossed once.
        const j0 = Math.max(0, firstCentre(Math.min(y0, y1), -90));
        const j1 = Math.min(GRID_H, firstCentre(Math.max(y0, y1), -90));
        for (let j = j0; j < j1; j++) {
          const y = -90 + (j + 0.5) / CELLS_PER_DEGREE;
          const x = x0 + ((y - y0) * (x1 - x0)) / (y1 - y0);
          let xs = rows.get(j);
          if (!xs) rows.set(j, (xs = []));
          xs.push(x);
        }
      }
    }
    for (const [j, xs] of [...rows].sort((a, b) => a[0] - b[0])) {
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, firstCentre(xs[k], -180));
        const i1 = Math.min(GRID_W, firstCentre(xs[k + 1], -180));
        if (i1 > i0) runs.push(j, i0, i1);
      }
    }
  }
  return Int32Array.from(runs);
}

/** The area in km2 of a set of runs (overlapping runs counted twice). */
export function runsKm2(runs: Int32Array): number {
  let km2 = 0;
  for (let k = 0; k < runs.length; k += 3) km2 += (runs[k + 2] - runs[k + 1]) * CELL_KM2[runs[k]];
  return km2;
}
