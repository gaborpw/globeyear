// Provinces that keep their country's outline. Natural Earth draws a country's provinces (admin-1) with their own coasts and borders, which
// differ from the country's outline (admin-0) that its neighbours and the modern maps use. A country split after release v0.1.0 has its
// provinces clipped to its outline, and the outline's land that no province covers is given to the nearest province, so the provinces tile
// the outline exactly: the country's coasts and its borders with every neighbour stay the outline's own, and only the province lines inside
// the country are new. The countries split before v0.1.0 keep Natural Earth's provinces as they are, so the released maps keep their shape.
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import mapshaper from "mapshaper";
import { areaKm2 } from "./atoms.ts";
import type { Atom } from "./atoms.ts";
import { addedOnEdges, withAdded } from "./cuts.ts";

type Shape = Polygon | MultiPolygon;
const polygonsOf = (g: Shape): number[][][][] => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);

async function layers(files: Record<string, FeatureCollection>, commands: string): Promise<Record<string, FeatureCollection>> {
  const inputs = Object.fromEntries(Object.entries(files).map(([name, fc]) => [name, JSON.stringify(fc)]));
  const out = await mapshaper.applyCommands(`-quiet -i ${Object.keys(files).join(" ")} combine-files ${commands}`, inputs);
  // An empty layer may be left out, and a layer without attributes comes back as a GeometryCollection: both are read as feature lists.
  const read = (text: string): FeatureCollection => {
    const j = JSON.parse(text) as FeatureCollection | { type: "GeometryCollection"; geometries: Shape[] };
    return j.type === "FeatureCollection" ? j : { type: "FeatureCollection", features: j.geometries.map(geometry => ({ type: "Feature", properties: {}, geometry })) };
  };
  const named = Object.fromEntries(Object.entries(out).map(([name, text]) => [name.replace(/\.json$/, ""), read(String(text))]));
  return new Proxy(named, { get: (o, k) => o[String(k)] ?? { type: "FeatureCollection", features: [] } });
}

/** Squared planar distance in degrees from `p` to the segment a-b, longitude scaled by the cosine of the latitude. */
function distance2(p: number[], a: number[], b: number[]): number {
  const c = Math.cos((p[1] * Math.PI) / 180);
  const [ax, ay, bx, by] = [(a[0] - p[0]) * c, a[1] - p[1], (b[0] - p[0]) * c, b[1] - p[1]];
  const [dx, dy] = [bx - ax, by - ay];
  const len = dx * dx + dy * dy;
  const s = len === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len));
  const [x, y] = [ax + s * dx, ay + s * dy];
  return x * x + y * y;
}

/** The province whose edge is nearest to most of the gap's points; ties go to the smaller id. */
function nearestProvince(gap: Shape, provinces: Array<{ id: string; g: Shape; box: number[] }>): string {
  const points = polygonsOf(gap).flat(2);
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  const near = provinces.filter(p => p.box[0] <= x1 + 1 && p.box[2] >= x0 - 1 && p.box[1] <= y1 + 1 && p.box[3] >= y0 - 1);
  const candidates = near.length > 0 ? near : provinces;
  const votes = new Map<string, number>();
  for (const pt of points) {
    let best = { id: "", d: Infinity };
    for (const p of candidates) {
      for (const ring of polygonsOf(p.g).flat()) {
        for (let i = 1; i < ring.length; i++) {
          const d = distance2(pt, ring[i - 1], ring[i]);
          if (d < best.d || (d === best.d && p.id < best.id)) best = { id: p.id, d };
        }
      }
    }
    votes.set(best.id, (votes.get(best.id) ?? 0) + 1);
  }
  return [...votes].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
}

/** The size, in degrees, of the cells a gap is cut into before its parts are given to provinces. */
export const GAP_CELL = 0.25;

/** The gaps cut along a grid of GAP_CELL-degree cells that covers each gap's box, one feature per piece. */
async function gapCells(gaps: FeatureCollection): Promise<FeatureCollection> {
  const live = gaps.features.filter(f => f.geometry);
  if (live.length === 0) return { type: "FeatureCollection", features: [] };
  const grid: Feature[] = [];
  const seen = new Set<string>();
  for (const f of live) {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of polygonsOf(f.geometry as Shape).flat(2)) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    for (let i = Math.floor(x0 / GAP_CELL); i * GAP_CELL < x1; i++) {
      for (let j = Math.floor(y0 / GAP_CELL); j * GAP_CELL < y1; j++) {
        if (seen.has(`${i},${j}`)) continue;
        seen.add(`${i},${j}`);
        const [a, b, c, d] = [i * GAP_CELL, j * GAP_CELL, (i + 1) * GAP_CELL, (j + 1) * GAP_CELL];
        grid.push({ type: "Feature", properties: { cell: `${i},${j}` }, geometry: { type: "Polygon", coordinates: [[[a, b], [c, b], [c, d], [a, d], [a, b]]] } });
      }
    }
  }
  const g: FeatureCollection = { type: "FeatureCollection", features: live.map((f, k) => ({ type: "Feature", properties: { gap: k }, geometry: f.geometry })) };
  const { cut } = await layers({ "g.json": g, "grid.json": { type: "FeatureCollection", features: grid } }, "-union target=g,grid name=cut -filter 'gap !== null' target=cut -explode target=cut -o target=cut format=geojson");
  return cut;
}

/**
 * Makes the provinces of each country in `codes` tile that country's outline in `admin0` exactly: each province is clipped to the outline, and
 * each piece of the outline that no province covers joins the province nearest to it. Points the clip puts on the outline's edges are added
 * to every other shape that runs along that edge, so neighbours still share their border point for point. Atoms of other countries are
 * returned unchanged except for those added points. Throws for a country with no outline, a province that lies wholly outside it, or a province
 * that has no shape once the provinces are joined (one wholly inside another).
 */
export async function conformProvinces(atoms: Atom[], geo: FeatureCollection, admin0: FeatureCollection, codes: string[]): Promise<{ atoms: Atom[]; geo: FeatureCollection }> {
  if (codes.length === 0) return { atoms, geo };
  const shapes = new Map(geo.features.map(f => [String(f.properties?.id), f.geometry as Shape]));
  const added: Array<[number, number]> = [];
  for (const code of codes) {
    const outline = admin0.features.find(f => f.properties?.ADM0_A3 === code);
    if (!outline) throw new Error(`no outline for ${code}`);
    const own = geo.features.filter(f => f.properties?.parent === code && String(f.properties?.id).startsWith("A1:"));
    const a0: FeatureCollection = { type: "FeatureCollection", features: [{ type: "Feature", properties: { outline: 1 }, geometry: outline.geometry }] };
    const p: FeatureCollection = { type: "FeatureCollection", features: own.map(f => ({ type: "Feature", properties: { id: f.properties?.id }, geometry: f.geometry })) };
    // The gaps are the pieces of a union of the outline and the clipped provinces that no province has. Erasing the provinces from the outline
    // lost gaps without a word: given all of Croatia's provinces it returned none, though a union finds six (a sliver on Istria's border among them).
    const { c, g } = await layers(
      { "a0.json": a0, "p.json": p },
      "-clip a0 target=p + name=c -union target=a0,c + name=g -filter 'outline === 1 && id === null' target=g -explode target=g -o target=c,g format=geojson",
    );
    const clipped = new Map<string, Shape>(c.features.filter(f => f.geometry).map(f => [String(f.properties?.id), f.geometry as Shape]));
    for (const f of own) if (!clipped.has(String(f.properties?.id))) throw new Error(`province ${f.properties?.id} lies outside the outline of ${code}`);
    const boxes = [...clipped].map(([id, s]) => {
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, y] of polygonsOf(s).flat(2)) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
      return { id, g: s, box: [x0, y0, x1, y1] };
    });
    // A gap can be a long sliver along a coast that several provinces share, so it is first cut into cells of GAP_CELL degrees, and each cell
    // of it joins the province nearest to that cell.
    const cells = await gapCells(g);
    const gaps: Feature[] = cells.features.filter(f => f.geometry).map(f => ({ type: "Feature", properties: { id: nearestProvince(f.geometry as Shape, boxes) }, geometry: f.geometry }));
    const all: FeatureCollection = { type: "FeatureCollection", features: [...c.features.filter(f => f.geometry), ...gaps] };
    const { out } = await layers({ "all.json": all }, "-dissolve2 id name=out -o target=out format=geojson");
    // A province wholly inside another (Natural Earth's provinces can overlap) comes out of the join with no shape. Left so, it would keep its
    // own unfitted shape below, so it stops the build instead.
    const joined = new Set(out.features.filter(f => f.geometry).map(f => String(f.properties?.id)));
    for (const f of own) if (!joined.has(String(f.properties?.id))) throw new Error(`province ${f.properties?.id} of ${code} has no shape after fitting`);
    for (const f of out.features) shapes.set(String(f.properties?.id), f.geometry as Shape);
    added.push(...addedOnEdges(outline.geometry as Shape, out.features.map(f => f.geometry as Shape)));
  }
  const features = geo.features.map(f => {
    const s = shapes.get(String(f.properties?.id))!;
    return { ...f, geometry: added.length > 0 ? withAdded(s, added) : s };
  });
  const area = new Map(features.map(f => [String(f.properties?.id), areaKm2(f.geometry)]));
  return { atoms: atoms.map(a => ({ ...a, areaKm2: area.get(a.id)! })), geo: { type: "FeatureCollection", features } };
}
