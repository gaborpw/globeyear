// Distinct Cliopatria maps: runs of years whose world looks the same on a globe, the same idea as src/spans.ts for the modern table.
// The modern maps are built from fixed atoms, so "the same" there is "every atom of at least MIN_VISIBLE_KM2 has the same holder". Cliopatria has no
// atoms: each row is its own shape. So each year's world is painted on the 0.1-degree grid of src/raster.ts (the smaller polity keeping land two
// shapes share, as the compiler does), and a new map starts when some PIECE of land, a 4-connected set of cells that passed from one holder to the
// same other holder, reaches MIN_VISIBLE_KM2. A holder is a name and a ruler: Cliopatria has no stable ids, and names are drawn on the globe.
// Change is measured against the first year of the current span, not the year before, so creeping change splits a span once it adds up.
import type { ClioRow, Holding, Realm } from "./cliopatria.ts";
import { holdingsIn } from "./cliopatria.ts";
import { CELL_KM2, GRID_H, GRID_W, rasterise } from "./raster.ts";
import { MIN_VISIBLE_KM2 } from "./spans.ts";

export type ClioSpan = { startYear: number; endYear: number };

/** How many years a span holds, in Globeyear's count, which has no year 0. */
export const yearsIn = (s: ClioSpan): number => s.endYear - s.startYear + 1 - (s.startYear < 0 && s.endYear > 0 ? 1 : 0);

/**
 * The years from `from` to `to` in which any row starts or the year after one ends, or a ruler period of the empires table starts or the year after it ends:
 * the only years the world can change. `from` is always first. A period ending in 1 BC changes the world in AD 1.
 */
export function frameYears(rows: ClioRow[], from: number, to: number, realms: Realm[] = []): number[] {
  const years = new Set<number>([from]);
  const after = (y: number) => (y === -1 ? 1 : y + 1);
  for (const r of rows) for (const y of [r.from, r.to + 1]) if (y > from && y <= to && y !== 0) years.add(y);
  for (const realm of realms) for (const p of realm.rulers) for (const y of [p.from, after(p.to)]) if (y > from && y <= to) years.add(y);
  return [...years].sort((a, b) => a - b);
}

type World = { grid: Int32Array; live: Map<number, number> };

/** Paints worlds on the grid, each row rasterised once, with holders numbered the same way across years. */
export class Painter {
  private runs = new Map<ClioRow["geometry"], Int32Array>();
  private keys = new Map<string, number>();
  private rows: ClioRow[];
  readonly realms: Realm[];
  private byIndex: Map<number, ClioRow>;
  /** `realms` is the empires table: a colony whose ruler changes changes holder, as a renamed polity does. */
  constructor(rows: ClioRow[], realms: Realm[] = []) {
    this.rows = rows;
    this.realms = realms;
    this.byIndex = new Map(rows.map(r => [r.row, r]));
  }

  runsOf(h: Pick<Holding, "geometry">): Int32Array {
    let r = this.runs.get(h.geometry);
    if (!r) this.runs.set(h.geometry, (r = rasterise(h.geometry)));
    return r;
  }

  /** The holder number of each cell in `year` (0 for none), largest polity painted first so a smaller one keeps land they share; and row to holder for what is live. */
  world(year: number): World {
    const grid = new Int32Array(GRID_W * GRID_H);
    const live = new Map<number, number>();
    for (const h of holdingsIn(this.rows, year, this.realms)) {
      const name = `${h.name}\u0000${h.ruler ?? ""}`;
      let key = this.keys.get(name);
      if (key === undefined) this.keys.set(name, (key = this.keys.size + 1));
      live.set(h.row, key);
      const runs = this.runsOf(h);
      for (let k = 0; k < runs.length; k += 3) grid.fill(key, runs[k] * GRID_W + runs[k + 1], runs[k] * GRID_W + runs[k + 2]);
    }
    return { grid, live };
  }

  /**
   * The largest piece of land that changed holder between two worlds, in km2, stopping early once a piece reaches `enough`. Only cells under a row
   * that is live in one world and not the other (or live in both under another holder) can differ, so only those are looked at.
   */
  largestChange(a: World, b: World, enough = Infinity): number {
    const differing: number[] = [];
    for (const [x, y] of [[a, b], [b, a]] as const) for (const [row, key] of x.live) if (y.live.get(row) !== key) differing.push(row);
    const changed = new Map<number, number>();
    for (const row of differing) {
      const runs = this.runsOf(this.byIndex.get(row)!);
      for (let k = 0; k < runs.length; k += 3) {
        for (let c = runs[k] * GRID_W + runs[k + 1], end = runs[k] * GRID_W + runs[k + 2]; c < end; c++) {
          if (a.grid[c] !== b.grid[c] && !changed.has(c)) changed.set(c, a.grid[c] * 0x100000 + b.grid[c]);
        }
      }
    }
    let largest = 0;
    const done = new Set<number>();
    for (const [start, pair] of changed) {
      if (done.has(start)) continue;
      done.add(start);
      let km2 = 0;
      const stack = [start];
      while (stack.length > 0) {
        const c = stack.pop()!;
        const j = Math.floor(c / GRID_W), i = c % GRID_W;
        km2 += CELL_KM2[j];
        const around = [j * GRID_W + ((i + 1) % GRID_W), j * GRID_W + ((i + GRID_W - 1) % GRID_W), j > 0 ? c - GRID_W : -1, j < GRID_H - 1 ? c + GRID_W : -1];
        for (const n of around) {
          if (n >= 0 && !done.has(n) && changed.get(n) === pair) {
            done.add(n);
            stack.push(n);
          }
        }
      }
      largest = Math.max(largest, km2);
      if (largest >= enough) break;
    }
    return largest;
  }
}

/** An overlap between two plain polities: the land both hold in `year`, and their names, larger source area first ("" when none overlap). */
export type Overlap = { km2: number; year: number; pair: string };

/**
 * The largest overlap between any two plain polities in any of `years`: one pair's own shared land, not the sum over every pair in the year.
 * Land three polities hold counts for each of their three pairs.
 */
export function largestOverlap(rows: ClioRow[], years: number[], painter = new Painter(rows)): Overlap {
  let largest: Overlap = { km2: 0, year: years[0], pair: "" };
  for (const year of years) {
    const hs = holdingsIn(rows, year);
    const first = new Int32Array(GRID_W * GRID_H).fill(-1);
    const more = new Map<number, number[]>(); // cell to every holding on it, for cells more than one holds
    const pairs = new Map<string, number>();
    hs.forEach((h, n) => {
      const runs = painter.runsOf(h);
      for (let k = 0; k < runs.length; k += 3) {
        for (let c = runs[k] * GRID_W + runs[k + 1], end = runs[k] * GRID_W + runs[k + 2]; c < end; c++) {
          if (first[c] < 0) {
            first[c] = n;
            continue;
          }
          const on = more.get(c) ?? [first[c]];
          if (on.includes(n)) continue; // a holding's own parts may give overlapping runs
          for (const m of on) {
            const key = `${hs[m].name} / ${h.name}`;
            pairs.set(key, (pairs.get(key) ?? 0) + CELL_KM2[Math.floor(c / GRID_W)]);
          }
          on.push(n);
          more.set(c, on);
        }
      }
    });
    for (const [pair, km2] of pairs) if (km2 > largest.km2) largest = { km2, year, pair };
  }
  return largest;
}

/** Runs of years from `from` to `to` (inclusive, no year 0) whose world looks the same: a new one starts when a piece of at least `minKm2` changed holder since the run began. */
export function clioSpans(rows: ClioRow[], from: number, to: number, minKm2 = MIN_VISIBLE_KM2, painter = new Painter(rows)): ClioSpan[] {
  if (from > to) throw new Error(`from ${from} is after to ${to}`);
  if (from === 0 || to === 0) throw new Error("there is no year 0");
  const frames = frameYears(rows, from, to, painter.realms);
  const spans: ClioSpan[] = [{ startYear: from, endYear: to }];
  let reference = painter.world(from);
  for (const year of frames.slice(1)) {
    const world = painter.world(year);
    if (painter.largestChange(reference, world, minKm2) >= minKm2) {
      spans[spans.length - 1].endYear = year === 1 ? -1 : year - 1;
      spans.push({ startYear: year, endYear: to });
      reference = world;
    }
  }
  return spans;
}
