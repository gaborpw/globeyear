// `node scripts/cliopatria-report.ts <outDir> [previewDir] [distDir]`: the numbers behind docs/older-eras-proposal.md, from the pinned Cliopatria file
// and the empires table. Prints, per era of data/eras.json: how many distinct maps (src/cliopatria-spans.ts) at MIN_VISIBLE_KM2 and at larger limits,
// the shortest and longest spans, the score pace from map density and its scores, the gap in maps between two days (decision C), how much land is
// held, which land stays blank, and the largest overlap between two polities. Then draws the built play files (distDir, default dist, after
// `npm run build`) of three sample years as two orthographic globes each, in an SVG and a PNG in previewDir. Writes everything to <outDir>/report.json.
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { crc32, deflateSync } from "node:zlib";
import { join } from "node:path";
import { geoGraticule10, geoOrthographic, geoPath } from "d3-geo";
import type { Feature, FeatureCollection, MultiPolygon } from "geojson";
import { feature } from "topojson-client";
import type { Topology } from "topojson-client";
import { PALETTE_SIZE } from "../src/colours.ts";
import { MAX_PLAY_BYTES } from "../src/compile.ts";
import type { ClioRow } from "../src/cliopatria.ts";
import { Painter, clioSpans, frameYears, largestOverlap, yearsIn } from "../src/cliopatria-spans.ts";
import type { ClioSpan } from "../src/cliopatria-spans.ts";
import { CELL_KM2, GRID_H, GRID_W, rasterise } from "../src/raster.ts";
import { realCliopatria, realCollections, realEras, realRealms, realRegions, realSnapshot } from "../src/real.ts";
import { MIN_VISIBLE_KM2 } from "../src/spans.ts";

const [outDir, previewDir = outDir, distDir = "dist"] = process.argv.slice(2);
if (!outDir) throw new Error("usage: node scripts/cliopatria-report.ts <outDir> [previewDir] [distDir]");

// The three eras of data/eras.json (the ancient era from 1000 BC, Peter's decision E2 of 3 December 2026).
const ERAS: Array<{ name: string; from: number; to: number }> = Object.entries(realEras()).map(([name, e]) => ({ name, from: e.from, to: e.to }));
const LIMITS = [MIN_VISIBLE_KM2, 10_000, 30_000, 100_000];
/** Gaps in maps between two consecutive days (decision C). */
const MAP_GAPS = [1, 2, 3, 5, 8, 10, 15, 23];
/** Years off for the score tables. */
const YEARS_OFF = [5, 25, 50, 100, 250];
/** The density pace: the era's width times 23 maps over its number of maps, and the scores at YEARS_OFF under it and under the width rule (0.5 of the width). */
function pace(era: { from: number; to: number }, spans: ClioSpan[]) {
  const width = (era.to === -1 ? 1 : era.to + 1) - era.from;
  const p = Math.round((width * 23) / spans.length);
  return {
    width,
    pace: p,
    scoreByDensity: Object.fromEntries(YEARS_OFF.map(d => [d, round(100 * Math.exp(-d / p))])),
    scoreByWidth: Object.fromEntries(YEARS_OFF.map(d => [d, round(100 * Math.exp(-d / (0.5 * width)))])),
  };
}
/** Minimum gaps in years between two puzzle years, for the puzzle-pool sizes. */
const GAPS = [0, 5, 10, 25, 50, 100];
/** Years between two years in Globeyear's count, which has no year 0. */
const gapOf = (a: number, b: number) => b - a - (a < 0 && b > 0 ? 1 : 0);
const SAMPLES: Array<{ year: number; file: string; views: Array<[number, number]> }> = [
  { year: -200, file: "era-ancient.svg", views: [[30, 30], [105, 30]] },
  { year: 1000, file: "era-medieval.svg", views: [[20, 40], [100, 25]] },
  { year: 1700, file: "era-early-modern.svg", views: [[-70, 10], [60, 30]] },
];
const yearText = (y: number) => (y < 0 ? `${-y} BC` : `${y}`);
const round = (n: number) => Math.round(n);
const pct = (n: number) => Math.round(n * 1000) / 10;
const report: Record<string, unknown> = {};

const t0 = Date.now();
const rows: ClioRow[] = realCliopatria();
console.log(`cliopatria: ${rows.length} rows read in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
const painter = new Painter(rows, realRealms());

// Natural Earth land on the same grid: which country each land cell is in, and its region (data/regions.json; Antarctica and the unlisted units are "other").
const { admin0 } = realCollections();
const regionOf = new Map<string, string>();
for (const [region, codes] of Object.entries(realRegions())) for (const c of codes) regionOf.set(c, region);
const country = new Int32Array(GRID_W * GRID_H).fill(-1);
const countries: Array<{ code: string; name: string; region: string }> = [];
for (const f of admin0.features) {
  if (!f.geometry || (f.geometry.type !== "Polygon" && f.geometry.type !== "MultiPolygon")) continue;
  const g: MultiPolygon = f.geometry.type === "Polygon" ? { type: "MultiPolygon", coordinates: [f.geometry.coordinates] } : f.geometry;
  const code = String(f.properties?.ADM0_A3);
  const id = countries.push({ code, name: String(f.properties?.NAME ?? code), region: regionOf.get(code) ?? "other" }) - 1;
  const runs = rasterise(g);
  for (let k = 0; k < runs.length; k += 3) country.fill(id, runs[k] * GRID_W + runs[k + 1], runs[k] * GRID_W + runs[k + 2]);
}
const landCells: number[] = [];
for (let c = 0; c < country.length; c++) if (country[c] >= 0 && countries[country[c]].code !== "ATA") landCells.push(c);
const km2Of = (c: number) => CELL_KM2[Math.floor(c / GRID_W)];
const landKm2 = landCells.reduce((s, c) => s + km2Of(c), 0);
const regionLand = new Map<string, number>();
const countryLand = new Map<number, number>();
for (const c of landCells) {
  const id = country[c];
  regionLand.set(countries[id].region, (regionLand.get(countries[id].region) ?? 0) + km2Of(c));
  countryLand.set(id, (countryLand.get(id) ?? 0) + km2Of(c));
}
console.log(`land outside Antarctica on the grid: ${round(landKm2 / 1e6)} million km2`);

for (const era of ERAS) {
  const frames = frameYears(rows, era.from, era.to);
  const counts: Record<string, number> = {};
  let spans: ClioSpan[] = [];
  for (const limit of LIMITS) {
    const s = clioSpans(rows, era.from, era.to, limit, painter);
    counts[limit] = s.length;
    if (limit === MIN_VISIBLE_KM2) spans = s;
  }
  const lengths = spans.map(yearsIn);
  const shortest = spans[lengths.indexOf(Math.min(...lengths))];
  const longest = spans[lengths.indexOf(Math.max(...lengths))];
  const sorted = [...lengths].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  // Land held and blank, weighted by years: each span's world counts for as many years as the span lasts.
  let heldYearsKm2 = 0;
  const blankRegion = new Map<string, number>();
  const everHeld = new Uint8Array(GRID_W * GRID_H);
  const heldAt = new Map<number, number>();
  for (const [i, span] of spans.entries()) {
    const world = painter.world(span.startYear);
    let held = 0;
    for (const c of landCells) {
      if (world.grid[c] !== 0) {
        held += km2Of(c);
        everHeld[c] = 1;
      } else {
        const r = countries[country[c]].region;
        blankRegion.set(r, (blankRegion.get(r) ?? 0) + km2Of(c) * lengths[i]);
      }
    }
    heldYearsKm2 += held * lengths[i];
    heldAt.set(span.startYear, held);
  }
  // Overlap between two plain polities, checked in every frame year (not only span starts): the largest pair's own shared land.
  const overlap = largestOverlap(rows, frames, painter);
  const years = lengths.reduce((s, a) => s + a, 0);
  const neverHeld = new Map<number, number>();
  for (const c of landCells) if (!everHeld[c]) neverHeld.set(country[c], (neverHeld.get(country[c]) ?? 0) + km2Of(c));
  const blankCountries = [...neverHeld]
    .filter(([id, km2]) => km2 / countryLand.get(id)! >= 0.99 && km2 >= 100_000)
    .sort((a, b) => b[1] - a[1])
    .map(([id, km2]) => `${countries[id].name} (${round(km2 / 1e3)}k km2)`);
  const regions = Object.fromEntries([...regionLand].filter(([r]) => r !== "other").map(([r, km2]) => [r, pct((blankRegion.get(r) ?? 0) / (km2 * years))]));
  const out = {
    years,
    frames: frames.length,
    distinctMaps: counts,
    shortest: `${yesNo(shortest)} (${yearsIn(shortest)} years)`,
    longest: `${yesNo(longest)} (${yearsIn(longest)} years)`,
    medianYears: median,
    spansOfOneYear: lengths.filter(n => n === 1).length,
    landHeldPercent: { atStart: pct(heldAt.get(spans[0].startYear)! / landKm2), atLastSpan: pct(heldAt.get(spans.at(-1)!.startYear)! / landKm2), yearWeighted: pct(heldYearsKm2 / (landKm2 * years)) },
    blankPercentByRegion: regions,
    neverHeldCountries: blankCountries,
    largestOverlap: { km2: round(overlap.km2), year: overlap.year, pair: overlap.pair },
    // Puzzle pool: span starts taken from the earliest, skipping any closer than the gap to the last one taken.
    puzzlePool: Object.fromEntries(GAPS.map(gap => {
      let last: number | undefined;
      let n = 0;
      for (const s of spans) if (last === undefined || gapOf(last, s.startYear) >= gap) { n++; last = s.startYear; }
      return [`gap ${gap}`, n];
    })),
    // Score pace (decision B1): 37 points at about 23 maps away, as in the modern era. The width is the site's (next era's first year minus this one's).
    ...pace(era, spans),
    // Decision C: the gap between two days counted in maps. For a gap of N maps, the median years between span starts N apart, and what a guess of
    // the other map's first year scores at that distance under the pace.
    gapInMaps: Object.fromEntries(MAP_GAPS.map(n => {
      const years = spans.slice(n).map((s, i) => gapOf(spans[i].startYear, s.startYear)).sort((a, b) => a - b);
      const median = years[Math.floor(years.length / 2)];
      return [`${n} maps`, { medianYears: median, scoreAtMedian: round(100 * Math.exp(-median / pace(era, spans).pace)) }];
    })),
    spans: spans.map(s => [s.startYear, s.endYear]),
  };
  report[era.name] = out;
  console.log(`\n${era.name} (${yearText(era.from)} to ${yearText(era.to)}):`);
  console.log(JSON.stringify({ ...out, spans: `${out.spans.length} spans, listed in report.json` }, null, 2));
}

function yesNo(s: ClioSpan): string {
  return `${yearText(s.startYear)} to ${yearText(s.endYear)}`;
}

// The same land measure for historical-basemaps at each of its snapshot years: its named land (it also names peoples and cultural regions)
// against the land Cliopatria's polities hold in that year.
const compare: Array<[number, number, number]> = [];
for (const year of Object.values(realEras()).flatMap(e => e.snapshots).sort((a, b) => a - b)) {
  const named = new Uint8Array(GRID_W * GRID_H);
  for (const f of realSnapshot(year).features) {
    if (f.name === null) continue;
    const runs = rasterise(f.geometry);
    for (let k = 0; k < runs.length; k += 3) named.fill(1, runs[k] * GRID_W + runs[k + 1], runs[k] * GRID_W + runs[k + 2]);
  }
  const clio = painter.world(year).grid;
  let hb = 0, cp = 0;
  for (const c of landCells) {
    if (named[c]) hb += km2Of(c);
    if (clio[c] !== 0) cp += km2Of(c);
  }
  compare.push([year, pct(hb / landKm2), pct(cp / landKm2)]);
}
report.heldLandPercentHistoricalBasemapsVsCliopatria = compare;
console.log("\nland held or named, percent of land outside Antarctica: [year, historical-basemaps, cliopatria]");
console.log(JSON.stringify(compare));

// Sample maps: Natural Earth's countries as unnamed neutral land under the polities (withLandBase in src/cliopatria.ts).
const PAPER = "#ece7dc", SEA = "#c3d0d6", INK = "#2f3540", NEUTRAL = "#d3cfc6";
const LAND = ["#a4553f", "#5f7f5c", "#b8923a", "#476a85", "#8d5f6b", "#6c6294", "#4f8c80", "#b0703c"];
const mixToPaper = (hex: string, t: number) => {
  const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const a = rgb(hex), b = rgb(PAPER);
  return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, "0")).join("");
};
const fill = (c: number, d: number) => (c >= PALETTE_SIZE ? NEUTRAL : d ? mixToPaper(LAND[c], 0.55) : LAND[c]);

// Sample maps: the built eras' play files (npm run build writes them to dist/eras/) for the span holding each sample year, drawn as globes.
await mkdir(previewDir, { recursive: true });
const samples: unknown[] = [];
for (const sample of SAMPLES) {
  const era = ERAS.find(e => e.from <= sample.year && sample.year <= e.to)!.name;
  const indexFile = join(distDir, "eras", era, "index.json");
  if (!existsSync(indexFile)) {
    console.log(`\nsample ${yearText(sample.year)} skipped: ${indexFile} missing (run npm run build first)`);
    continue;
  }
  const map = (JSON.parse(readFileSync(indexFile, "utf8")) as { maps: Array<{ id: string; startYear: number; endYear: number }> }).maps.find(m => m.startYear <= sample.year && sample.year <= m.endYear)!;
  const text = readFileSync(join(distDir, "eras", era, "maps", `${map.id}.play.json`), "utf8");
  const play = JSON.parse(text) as Topology;
  const reveal = JSON.parse(readFileSync(join(distDir, "eras", era, "maps", `${map.id}.reveal.json`), "utf8")) as { names: Array<{ name: string | null; ruler: string | null }> };
  // Cliopatria's own polity land on Natural Earth's sea in that year, which the build clips away.
  const world = painter.world(sample.year);
  let overSea = 0;
  for (let c = 0; c < world.grid.length; c++) if (world.grid[c] !== 0 && country[c] < 0) overSea += km2Of(c);
  const bytes = Buffer.byteLength(text);
  const info = {
    year: sample.year,
    map: `${map.id} (${yearText(map.startYear)} to ${yearText(map.endYear)})`,
    shapes: reveal.names.length,
    dependents: reveal.names.filter(n => n.ruler !== null).length,
    bytes,
    underLimit: bytes < MAX_PLAY_BYTES,
    rawPolityLandOverNaturalEarthSeaKm2: round(overSea),
    svg: join(previewDir, sample.file),
  };
  samples.push(info);
  console.log(`\nsample ${yearText(sample.year)}:`, JSON.stringify(info));
  await writeFile(info.svg.replace(/\.svg$/, ".png"), pngOf(play, sample.views));
  await writeFile(info.svg, svgOf(play, sample.views, `Cliopatria ${yearText(sample.year)}: built play file, ${info.shapes} shapes, ${round(bytes / 1000)} KB (orthographic, d3-geo)`));
}
report.samples = samples;
await writeFile(join(outDir, "report.json"), JSON.stringify(report, null, 2));
console.log(`\ndone in ${((Date.now() - t0) / 1000).toFixed(0)} s; report in ${join(outDir, "report.json")}`);

/** Two orthographic globes side by side, drawn from the play file as the site would colour it (Ink and wash). */
function svgOf(play: Topology, views: Array<[number, number]>, title: string): string {
  const shapes = (feature(play, play.objects.w) as FeatureCollection).features as Array<Feature<MultiPolygon, { c: number; d: number }>>;
  const R = 240, W = 1000, H = 540;
  const globes = views.map(([lon, lat], k) => {
    const projection = geoOrthographic().rotate([-lon + 0.001, -lat + 0.001]).scale(R).translate([260 + k * 480, 260]).clipAngle(90);
    const path = geoPath(projection);
    const parts = [`<circle cx="${260 + k * 480}" cy="260" r="${R}" fill="${SEA}" stroke="${INK}" stroke-width="1"/>`];
    for (const f of shapes) {
      const d = path(f);
      if (d) parts.push(`<path d="${d}" fill="${fill(f.properties.c, f.properties.d)}" stroke="${INK}" stroke-width="0.35" stroke-opacity="0.7"/>`);
    }
    const grid = path(geoGraticule10());
    if (grid) parts.push(`<path d="${grid}" fill="none" stroke="${INK}" stroke-width="0.2" stroke-opacity="0.25"/>`);
    return parts.join("\n");
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">\n<rect width="${W}" height="${H}" fill="${PAPER}"/>\n${globes.join("\n")}\n<text x="${W / 2}" y="${H - 10}" text-anchor="middle" font-family="Georgia, serif" font-size="14" fill="${INK}">${title}</text>\n</svg>\n`;
}

/**
 * The same two globes as a PNG, with no drawing library: every pixel is turned back into a longitude and latitude by d3-geo's orthographic
 * projection and takes the colour of the shape that fills that cell of the 0.1-degree grid (src/raster.ts); a pixel whose right or lower
 * neighbour shows another shape is drawn in ink, which gives the borders.
 */
function pngOf(play: Topology, views: Array<[number, number]>): Buffer {
  const shapes = (feature(play, play.objects.w) as FeatureCollection).features as Array<Feature<MultiPolygon, { c: number; d: number }>>;
  const owner = new Int32Array(GRID_W * GRID_H).fill(-1);
  shapes.forEach((f, n) => {
    const runs = rasterise(f.geometry);
    for (let k = 0; k < runs.length; k += 3) owner.fill(n, runs[k] * GRID_W + runs[k + 1], runs[k] * GRID_W + runs[k + 2]);
  });
  const R = 240, W = 1000, H = 520;
  const hex = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const colours = shapes.map(f => hex(fill(f.properties.c, f.properties.d)));
  const [paper, sea, ink] = [hex(PAPER), hex(SEA), hex(INK)];
  const id = new Int32Array(W * H).fill(-2); // -2 off the globe, -1 sea
  views.forEach(([lon, lat], k) => {
    const cx = 260 + k * 480, cy = 260;
    const projection = geoOrthographic().rotate([-lon + 0.001, -lat + 0.001]).scale(R).translate([cx, cy]);
    for (let y = cy - R; y < cy + R; y++) {
      for (let x = cx - R; x < cx + R; x++) {
        if ((x - cx + 0.5) ** 2 + (y - cy + 0.5) ** 2 > R * R || x < 0 || x >= W || y < 0 || y >= H) continue;
        const p = projection.invert!([x + 0.5, y + 0.5]);
        if (!p) continue;
        const i = Math.min(GRID_W - 1, Math.floor((p[0] + 180) * 10)), j = Math.min(GRID_H - 1, Math.floor((p[1] + 90) * 10));
        id[y * W + x] = owner[j * GRID_W + i];
      }
    }
  });
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0;
    for (let x = 0; x < W; x++) {
      const v = id[y * W + x];
      const edge = v !== -2 && ((x + 1 < W && id[y * W + x + 1] !== v) || (y + 1 < H && id[(y + 1) * W + x] !== v));
      const rgb = v === -2 ? paper : edge ? ink : v === -1 ? sea : colours[v];
      raw.set(rgb, y * (1 + W * 3) + 1 + x * 3);
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
