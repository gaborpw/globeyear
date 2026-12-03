// Tests for the pre-1880 snapshots: file-name years, loading and validating a snapshot, the era table, a tiny snapshot compiled end to end,
// and (when sources/ holds them) the real 39 files built into a temporary folder and checked file by file.
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { geoArea, geoContains } from "d3-geo";
import type { Feature, FeatureCollection } from "geojson";
import { feature, neighbors } from "topojson-client";
import type { Topology } from "topojson-client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { areaKm2 } from "../src/atoms.ts";
import { PALETTE_SIZE } from "../src/colours.ts";
import { MAX_PLAY_BYTES } from "../src/compile.ts";
import { buildSnapshot, buildSnapshots, SNAPSHOT_LADDER } from "../src/compile-snapshots.ts";
import { LAT_STEP, LON_STEP } from "../src/lattice.ts";
import { allParts, axisParts, checkPlay, flashesAtHorizon, suspectParts, wrongPainters } from "./horizon.ts";
import { hasSnapshots, realEras, realSnapshot, snapshotSource } from "../src/real.ts";
import { eraOf, loadEras, loadSnapshot, yearFromFilename } from "../src/snapshots.ts";
import { MIN_VISIBLE_KM2 } from "../src/spans.ts";
import type { Era, Snapshot } from "../src/snapshots.ts";

type Props = Record<string, unknown>;
type Reveal = { names: Array<{ name: string | null; ruler: string | null }> };

// A 10-degree square wound clockwise, the way d3 wants an outer ring; `props` become the feature's properties.
const square = (x: number, y: number) => [[[x, y], [x, y + 10], [x + 10, y + 10], [x + 10, y], [x, y]]];
const fc = (items: Props[], at: Array<[number, number]> = []): FeatureCollection => ({
  type: "FeatureCollection",
  features: items.map((properties, i) => ({
    type: "Feature",
    properties,
    geometry: { type: "MultiPolygon", coordinates: [square(at[i]?.[0] ?? i * 20, at[i]?.[1] ?? 0)] },
  })),
});

test("years parse from file names", () => {
  expect(yearFromFilename("world_bc1500.geojson")).toBe(-1500);
  expect(yearFromFilename("world_1492.geojson")).toBe(1492);
  expect(yearFromFilename("sources/historical-basemaps/world_bc1.geojson")).toBe(-1);
  expect(yearFromFilename("world_bc3000.geojson")).toBe(-3000);
  expect(() => yearFromFilename("places.geojson")).toThrow();
  expect(() => yearFromFilename("world_.geojson")).toThrow();
  expect(() => yearFromFilename("world_14x2.geojson")).toThrow();
  expect(() => yearFromFilename("world_bc0.geojson")).toThrow(/year 0/);
  expect(() => yearFromFilename("world_0.geojson")).toThrow(/year 0/);
  expect(() => yearFromFilename("world_1492.json")).toThrow();
  expect(() => yearFromFilename("xworld_1492.geojson")).toThrow();
});

test("an unnamed feature is kept as unclaimed land", () => {
  expect(loadSnapshot(fc([{ NAME: null, SUBJECTO: null, BORDERPRECISION: 1 }]), 800).features[0]).toMatchObject({ name: null, ruler: null, precision: 1 });
});

test("ruler is set only when SUBJECTO differs from NAME", () => {
  const s = loadSnapshot(fc([
    { NAME: "Rome", SUBJECTO: "Rome", BORDERPRECISION: 2 },
    { NAME: "Gaul", SUBJECTO: "Rome", BORDERPRECISION: 2 },
    { NAME: "Dacia", SUBJECTO: null, BORDERPRECISION: 2 },
    { NAME: "Axum" },
  ]), 100);
  expect(s.features.map(f => f.ruler)).toEqual([null, "Rome", null, null]);
});

test("a feature with a missing or odd precision is graded 1", () => {
  const s = loadSnapshot(fc([
    { NAME: "a" }, { NAME: "b", BORDERPRECISION: 0 }, { NAME: "c", BORDERPRECISION: 4 }, { NAME: "d", BORDERPRECISION: "2" },
    { NAME: "e", BORDERPRECISION: 1.5 }, { NAME: "f", BORDERPRECISION: null }, { NAME: "g", BORDERPRECISION: 2 }, { NAME: "h", BORDERPRECISION: 3 },
  ]), 100);
  expect(s.features.map(f => f.precision)).toEqual([1, 1, 1, 1, 1, 1, 2, 3]);
});

test("a feature with no geometry is an error naming its index", () => {
  const good = fc([{ NAME: "a" }, { NAME: "b" }, { NAME: "c" }]);
  const nullGeometry = { ...good, features: [good.features[0], good.features[1], { type: "Feature", properties: { NAME: "c" }, geometry: null }] };
  expect(() => loadSnapshot(nullGeometry, 100)).toThrow(/feature 2/);
  const missing = { ...good, features: [good.features[0], { type: "Feature", properties: { NAME: "b" } }, good.features[2]] };
  expect(() => loadSnapshot(missing, 100)).toThrow(/feature 1/);
  const point = { ...good, features: [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [0, 0] } }, ...good.features.slice(1)] };
  expect(() => loadSnapshot(point, 100)).toThrow(/feature 0/);
  expect(() => loadSnapshot({ type: "Feature" }, 100)).toThrow();
  expect(() => loadSnapshot(null, 100)).toThrow();
});

test("a Polygon becomes a one-part MultiPolygon", () => {
  const poly = { type: "FeatureCollection", features: [{ type: "Feature", properties: { NAME: "a" }, geometry: { type: "Polygon", coordinates: square(0, 0) } }] };
  const s = loadSnapshot(poly, 100);
  expect(s.features[0].geometry).toEqual({ type: "MultiPolygon", coordinates: [square(0, 0)] });
});

test("names and rulers are trimmed, and an empty name is unclaimed land", () => {
  const s = loadSnapshot(fc([
    { NAME: " Rome ", SUBJECTO: " Rome " },
    { NAME: "", SUBJECTO: "Rome" },
    { NAME: "   ", SUBJECTO: null },
    { NAME: "Gaul", SUBJECTO: " Rome " },
    { NAME: "Dacia", SUBJECTO: "   " },
    {},
  ]), 100);
  expect(s.features.map(f => [f.name, f.ruler])).toEqual([["Rome", null], [null, null], [null, null], ["Gaul", "Rome"], ["Dacia", null], [null, null]]);
});

test("an unnamed feature never has a ruler", () => {
  const s = loadSnapshot(fc([{ NAME: null, SUBJECTO: "X" }, { NAME: "", SUBJECTO: "X" }]), 100);
  expect(s.features.map(f => f.ruler)).toEqual([null, null]);
});

test("only name, ruler, precision and geometry are kept", () => {
  const s = loadSnapshot(fc([{ NAME: "Rome", SUBJECTO: "Rome", ABBREVN: "R", PARTOF: "Empire", TYPE: "x", wikipedia: "https://w", BORDERPRECISION: 3 }]), 100);
  expect(s.year).toBe(100);
  expect(Object.keys(s.features[0]).sort()).toEqual(["geometry", "name", "precision", "ruler"]);
});

test("features come back in file order", () => {
  const s = loadSnapshot(fc([{ NAME: "z" }, { NAME: "a" }, { NAME: "m" }]), 100);
  expect(s.features.map(f => f.name)).toEqual(["z", "a", "m"]);
});

test("eras: three bounds that follow on, each with its snapshot years inside it, sorted", () => {
  const good = {
    "classical-ancient": { from: -1000, to: 499, snapshots: [-1000, -1, 100, 499] },
    medieval: { from: 500, to: 1491, snapshots: [500, 1491] },
    "early-modern": { from: 1492, to: 1879, snapshots: [1492, 1879] },
  };
  const eras = loadEras(good);
  expect(eras).toEqual(good);
  expect(eraOf(-1000, eras)).toBe("classical-ancient");
  expect(eraOf(499, eras)).toBe("classical-ancient");
  expect(eraOf(500, eras)).toBe("medieval");
  expect(eraOf(1491, eras)).toBe("medieval");
  expect(eraOf(1492, eras)).toBe("early-modern");
  expect(eraOf(1879, eras)).toBe("early-modern");
  expect(() => eraOf(1880, eras)).toThrow(/1880/);
  expect(() => eraOf(-1001, eras)).toThrow(/-1001/);
  const with_ = (era: keyof typeof good, change: object) => ({ ...good, [era]: { ...good[era], ...change } });
  expect(() => loadEras({ ...good, renaissance: good.medieval })).toThrow(/renaissance/);
  expect(() => loadEras({ medieval: good.medieval, "early-modern": good["early-modern"] })).toThrow(/classical-ancient/);
  expect(() => loadEras({ ...good, medieval: [500] })).toThrow(/medieval/);
  expect(() => loadEras(with_("medieval", { snapshots: "500" }))).toThrow(/medieval/);
  expect(() => loadEras(with_("medieval", { snapshots: [500.5] }))).toThrow(/500\.5/);
  expect(() => loadEras(with_("medieval", { snapshots: [499] }))).toThrow(/499/);
  expect(() => loadEras(with_("medieval", { snapshots: [1492] }))).toThrow(/1492/);
  expect(() => loadEras(with_("classical-ancient", { snapshots: [-1001] }))).toThrow(/-1001/);
  expect(() => loadEras(with_("early-modern", { snapshots: [1880] }))).toThrow(/1880/);
  expect(() => loadEras(with_("medieval", { snapshots: [800, 600] }))).toThrow(/sorted/);
  expect(() => loadEras(with_("medieval", { snapshots: [600, 600] }))).toThrow(/600/);
  expect(() => loadEras(with_("medieval", { from: 501, snapshots: [600] }))).toThrow(/follow/);
  expect(() => loadEras(with_("medieval", { to: 1500 }))).toThrow(/follow/);
  expect(() => loadEras(with_("medieval", { from: 500.5 }))).toThrow(/medieval/);
  expect(() => loadEras(with_("classical-ancient", { to: -1001 }))).toThrow(/classical-ancient/);
  expect(() => loadEras(with_("classical-ancient", { from: 0 }))).toThrow(/year 0/);
  expect(() => loadEras({ ...with_("classical-ancient", { to: 0 }), medieval: { ...good.medieval, from: 1 } })).toThrow(/year 0/);
  expect(() => loadEras(with_("medieval", { extra: 1 }))).toThrow(/extra/);
  expect(() => loadEras(null)).toThrow();
  expect(() => loadEras([])).toThrow();
});

describe("a small snapshot", () => {
  const items: Props[] = [
    { NAME: "Aland", SUBJECTO: "Aland", BORDERPRECISION: 3 },
    { NAME: "Bee", SUBJECTO: "Aland", BORDERPRECISION: 2 },
    { NAME: "Cee", SUBJECTO: "Cee", BORDERPRECISION: 1 },
    { NAME: null, SUBJECTO: null },
    { NAME: "", SUBJECTO: null },
  ];
  // Aland and Bee share the edge at x = 10; Cee is apart; two unnamed squares are apart from everything and from each other.
  const small = (): Snapshot => loadSnapshot(fc(items, [[0, 0], [10, 0], [40, 0], [0, 30], [40, 30]]), 800);

  test("compiles to c and d only, with one neutral shape for all unnamed land", async () => {
    const out = await buildSnapshot(small());
    const play = out.play as Topology;
    const geometries = play.objects.w.geometries!;
    expect(geometries).toHaveLength(4);
    expect(out.reveal.names).toHaveLength(4);
    for (const g of geometries) {
      expect(Object.keys(g).sort()).toEqual(["arcs", "properties", "type"]);
      expect(Object.keys(g.properties!).sort()).toEqual(["c", "d"]);
    }
    const at = (name: string | null, ruler: string | null) => out.reveal.names.findIndex(n => n.name === name && n.ruler === ruler);
    const neutral = at(null, null);
    expect(neutral).toBeGreaterThanOrEqual(0);
    expect(geometries[neutral].properties).toEqual({ c: PALETTE_SIZE, d: 0 });
    expect(PALETTE_SIZE).toBe(8);
    const bee = at("Bee", "Aland");
    const aland = at("Aland", null);
    const cee = at("Cee", null);
    expect(bee).toBeGreaterThanOrEqual(0);
    expect(aland).toBeGreaterThanOrEqual(0);
    expect(cee).toBeGreaterThanOrEqual(0);
    expect(geometries[bee].properties!.d).toBe(1);
    expect(geometries[aland].properties!.d).toBe(0);
    expect(geometries[bee].properties!.c).toBe(geometries[aland].properties!.c);
    expect(geometries[aland].properties!.c).toBeLessThan(PALETTE_SIZE);
    expect(geometries[cee].properties!.c).toBeLessThan(PALETTE_SIZE);
    expect(JSON.stringify(out.play)).not.toMatch(/name|year|start|end|polity|wikipedia|SUBJECTO|PARTOF/i);
    expect(out.shapes).toBe(4);
    expect(out.leftOut).toBe(0);
    expect(out.percent).toBe(SNAPSHOT_LADDER[0]);
    // The neutral shape holds both unnamed squares.
    const f = feature(play, geometries[neutral]) as Feature;
    expect(f.geometry.type).toBe("MultiPolygon");
    expect((f.geometry as { coordinates: unknown[] }).coordinates).toHaveLength(2);
  });

  test("colours come from the finished map: two owners that touch never share one", async () => {
    // Nine owners. With no neighbour information the shared rule hands out 0 to 7 in name order and the ninth, Iland, gets 0 again, the same as Aland.
    // Aland and Iland touch (they share the edge at x = 10); the other seven stand apart. Only detecting that border can keep Iland off Aland's colour.
    const names = ["Aland", "Bland", "Cland", "Dland", "Eland", "Fland", "Gland", "Hland", "Iland"];
    const at: Array<[number, number]> = [[0, 0], [40, 0], [60, 0], [80, 0], [100, 0], [120, 0], [140, 0], [160, 0], [10, 0]];
    const out = await buildSnapshot(loadSnapshot(fc(names.map(NAME => ({ NAME })), at), 800));
    const play = out.play as Topology;
    const colour = (name: string) => play.objects.w.geometries![out.reveal.names.findIndex(n => n.name === name)].properties!.c as number;
    expect(out.shapes).toBe(9);
    expect(colour("Iland")).not.toBe(colour("Aland"));
    expect(neighbors(play.objects.w.geometries!).flat().length).toBe(2);
    // The only equal pairs are among the owners that touch nobody.
    const touching = new Set(["Aland", "Iland"]);
    for (const x of names) for (const y of names) if (x < y && colour(x) === colour(y)) expect(touching.has(x) && touching.has(y)).toBe(false);
  });

  test("a part d3 would read inside out is dropped beside a normal shape, and a group of only such parts is left out", async () => {
    // Three points almost on one line (Canada, 1,700 km2): on the flat map the middle one is on the right of the line between the ends, but d3 draws that edge as a great
    // circle, which bows poleward past it, so geoPath and geoArea read the ring as the whole globe minus the wisp. It is simple on the lattice, so only its area gives it away.
    const wisp = [[[-118.188, 62.712], [-114.552, 60.606], [-111.276, 58.554], [-118.188, 62.712]]];
    expect(geoArea({ type: "Polygon", coordinates: wisp })).toBeGreaterThan(2 * Math.PI);
    const mp = (...polys: number[][][][]) => ({ type: "MultiPolygon", coordinates: polys });
    const geo = {
      type: "FeatureCollection",
      features: [
        { type: "Feature", properties: { NAME: "Real" }, geometry: mp(square(0, 0), wisp) },
        { type: "Feature", properties: { NAME: "Hair" }, geometry: mp(wisp) },
        { type: "Feature", properties: { NAME: "Other" }, geometry: mp(square(30, 30)) },
      ],
    };
    const snapshot = loadSnapshot(geo, 800);
    expect(areaKm2(snapshot.features[1].geometry)).toBeLessThan(MIN_VISIBLE_KM2);
    const out = await buildSnapshot(snapshot);
    const play = out.play as Topology;
    expect(out.reveal.names.map(n => n.name).sort()).toEqual(["Other", "Real"]);
    expect(out.leftOutGroups.map(g => g.name)).toEqual(["Hair"]);
    expect(out.partsDropped).toBe(1);
    const real = feature(play, play.objects.w.geometries![out.reveal.names.findIndex(n => n.name === "Real")]) as Feature;
    expect((real.geometry as { coordinates: unknown[] }).coordinates).toHaveLength(1);
    for (const g of play.objects.w.geometries!) for (const part of ((feature(play, g) as Feature).geometry as { coordinates: number[][][][] }).coordinates) {
      expect(geoArea({ type: "Polygon", coordinates: part })).toBeLessThan(2 * Math.PI);
    }
  });

  test("building twice gives the same bytes", async () => {
    const a = await buildSnapshot(small());
    const b = await buildSnapshot(small());
    expect(JSON.stringify(a.play)).toBe(JSON.stringify(b.play));
    expect(JSON.stringify(a.reveal)).toBe(JSON.stringify(b.reveal));
  });

  test("a speck smaller than a lattice cell is dropped beside a normal shape, and a group of only specks is left out", async () => {
    // A lattice cell is 0.036 by 0.018 degrees; the specks are 0.0001 degrees across.
    const speck = (x: number, y: number) => [[[x, y], [x, y + 0.0001], [x + 0.0001, y + 0.0001], [x + 0.0001, y], [x, y]]];
    const mp = (...polys: number[][][][]) => ({ type: "MultiPolygon", coordinates: polys });
    const geo = {
      type: "FeatureCollection",
      features: [
        { type: "Feature", properties: { NAME: "Real" }, geometry: mp(square(0, 0), speck(20, 20)) },
        { type: "Feature", properties: { NAME: "Dust" }, geometry: mp(speck(30, 30), speck(40, 40)) },
        { type: "Feature", properties: { NAME: "Other" }, geometry: mp(square(40, 0)) },
      ],
    };
    const out = await buildSnapshot(loadSnapshot(geo, 800));
    const play = out.play as Topology;
    expect(out.reveal.names.map(n => n.name).sort()).toEqual(["Other", "Real"]);
    expect(play.objects.w.geometries).toHaveLength(2);
    expect(out.leftOut).toBe(1);
    expect(out.leftOutGroups.map(g => g.name)).toEqual(["Dust"]);
    expect(out.leftOutGroups[0].km2).toBeLessThan(MIN_VISIBLE_KM2);
    const real = out.reveal.names.findIndex(n => n.name === "Real");
    const f = feature(play, play.objects.w.geometries![real]) as Feature;
    expect((f.geometry as { coordinates: unknown[] }).coordinates).toHaveLength(1);
    expect(geoArea(f)).toBeGreaterThan(0.02);
  });

  test("a small square inside a big one keeps its land and the big one gets a hole", async () => {
    const big = { type: "Feature", properties: { NAME: "Big" }, geometry: { type: "MultiPolygon", coordinates: [square(0, 0).map(r => r.map(([x, y]) => [x * 3, y * 3]))] } };
    const small = { type: "Feature", properties: { NAME: "Small" }, geometry: { type: "MultiPolygon", coordinates: [square(10, 10)] } };
    const out = await buildSnapshot(loadSnapshot({ type: "FeatureCollection", features: [big, small] }, 800));
    const play = out.play as Topology;
    expect(out.shapes).toBe(2);
    expect(out.covered).toBe(0);
    const shapeOf = (name: string) => feature(play, play.objects.w.geometries![out.reveal.names.findIndex(n => n.name === name)]) as Feature;
    const inside = [15, 15] as [number, number];
    expect(geoContains(shapeOf("Small"), inside)).toBe(true);
    expect(geoContains(shapeOf("Big"), inside)).toBe(false);
    expect(geoContains(shapeOf("Big"), [25, 25])).toBe(true);
  });

  test("a group wholly under two smaller ones is covered: in neither file, and no error at any size", async () => {
    const box = (x0: number, y0: number, x1: number, y1: number) => [[[x0, y0], [x0, y1], [x1, y1], [x1, y0], [x0, y0]]];
    const feat = (NAME: string, ring: number[][][]) => ({ type: "Feature", properties: { NAME }, geometry: { type: "MultiPolygon", coordinates: [ring] } });
    const geo = { type: "FeatureCollection", features: [feat("Under", box(0, 0, 30, 30)), feat("Left", box(-1, -1, 15, 31)), feat("Right", box(15, -1, 31, 31))] };
    const snapshot = loadSnapshot(geo, 800);
    expect(areaKm2(snapshot.features[0].geometry)).toBeGreaterThan(5_000_000);
    const out = await buildSnapshot(snapshot);
    expect(out.covered).toBe(1);
    expect(out.coveredGroups.map(g => g.name)).toEqual(["Under"]);
    expect(out.coveredGroups[0].km2).toBeGreaterThan(5_000_000);
    expect(out.leftOut).toBe(0);
    expect(out.shapes).toBe(2);
    expect(out.reveal.names.map(n => n.name).sort()).toEqual(["Left", "Right"]);
    expect((out.play as Topology).objects.w.geometries).toHaveLength(2);
  });

  test("a cleaned shape of 3000 km2 or more that vanishes on the lattice is an error naming the year and the group", async () => {
    // A strip 0.003 degrees wide and 160 long is about 4,200 km2 but thinner than a lattice cell (0.036 degrees), so it collapses.
    const strip = { type: "MultiPolygon" as const, coordinates: [[[[0, -80], [0, 80], [0.003, 80], [0.003, -80], [0, -80]]]] };
    const geo = {
      type: "FeatureCollection",
      features: [
        { type: "Feature", properties: { NAME: "Hair" }, geometry: strip },
        { type: "Feature", properties: { NAME: "West" }, geometry: { type: "MultiPolygon", coordinates: [square(-170, 0)] } },
        { type: "Feature", properties: { NAME: "East" }, geometry: { type: "MultiPolygon", coordinates: [square(160, 0)] } },
      ],
    };
    const snapshot = loadSnapshot(geo, 777);
    expect(areaKm2(snapshot.features[0].geometry)).toBeGreaterThan(MIN_VISIBLE_KM2);
    await expect(buildSnapshot(snapshot)).rejects.toThrow(/777.*Hair/);
  });

  test("a snapshot with no shapes at all is an error naming the year", async () => {
    await expect(buildSnapshot({ year: 1234, features: [] })).rejects.toThrow(/1234/);
  });
});

const manifest = (): Record<string, { url: string; sha256: string }> => JSON.parse(readFileSync(new URL("../sources.manifest.json", import.meta.url), "utf8"));

const YEARS = [
  -1000, -700, -500, -400, -323, -300, -200, -100, -1,
  100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1279, 1300, 1400,
  1492, 1500, 1530, 1600, 1650, 1700, 1715, 1783, 1800, 1815, 1871, 1872, 1873, 1878, 1879,
];

test("the manifest pins 39 snapshot files and the licence on one commit", () => {
  const entries = Object.entries(manifest()).filter(([path]) => path.startsWith("sources/historical-basemaps/"));
  const worlds = entries.filter(([path]) => path !== "sources/historical-basemaps/LICENSE");
  expect(worlds).toHaveLength(39);
  expect(entries).toHaveLength(40);
  expect(entries.map(([path]) => path)).toContain("sources/historical-basemaps/LICENSE");
  const sha = "2bc211ee968eef5706857a171e68c199ae47c80f";
  for (const [path, entry] of entries) {
    expect(entry.url, path).toContain(`/aourednik/historical-basemaps/${sha}/`);
    expect(entry.url, path).not.toMatch(/master|main/);
    expect(entry.sha256, path).toMatch(/^[0-9a-f]{64}$/);
  }
  expect(worlds.map(([path]) => yearFromFilename(path)).sort((a, b) => a - b)).toEqual(YEARS);
  expect(YEARS).toHaveLength(39);
});

test("data/eras.json starts the ancient era at 1000 BC (Peter's decision E2) and lists the 39 snapshot years, each in exactly one era", async () => {
  const eras = loadEras(JSON.parse(await readFile(new URL("../data/eras.json", import.meta.url), "utf8")));
  expect(realEras()).toEqual(eras);
  expect(Object.fromEntries(Object.entries(eras).map(([era, e]) => [era, [e.from, e.to]]))).toEqual({
    "classical-ancient": [-1000, 499],
    medieval: [500, 1491],
    "early-modern": [1492, 1879],
  });
  expect(Object.values(eras).flatMap(e => e.snapshots).sort((a, b) => a - b)).toEqual(YEARS);
  for (const [era, e] of Object.entries(eras)) {
    expect(e.snapshots.length, era).toBeGreaterThan(0);
    for (const y of e.snapshots) expect(eraOf(y, eras)).toBe(era);
  }
});

describe.skipIf(!hasSnapshots())("the real snapshots", () => {
  let dir: string;
  let snapshots: Map<number, Snapshot>;
  let index: { source: unknown; eras: Record<string, number[]>; snapshots: Array<{ year: number; era: Era; shapes: number; covered: number; coveredLargestKm2: number; leftOut: number; leftOutLargestKm2: number; keptPercent: number }> };
  const play = new Map<number, Topology>();
  const playText = new Map<number, string>();
  const reveal = new Map<number, Reveal>();
  const name = (y: number) => `${y}`;

  beforeAll(async () => {
    snapshots = new Map(YEARS.map(y => [y, realSnapshot(y)]));
    dir = await mkdtemp(join(tmpdir(), "globeyear-snapshots-"));
    await buildSnapshots(dir);
    index = JSON.parse(await readFile(join(dir, "snapshots", "index.json"), "utf8"));
    for (const y of YEARS) {
      const text = await readFile(join(dir, "snapshots", `${name(y)}.play.json`), "utf8");
      playText.set(y, text);
      play.set(y, JSON.parse(text) as Topology);
      reveal.set(y, JSON.parse(await readFile(join(dir, "snapshots", `${name(y)}.reveal.json`), "utf8")) as Reveal);
    }
  }, 600_000);
  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  test("every snapshot loads, and its year is in exactly one era", () => {
    expect(snapshots.size).toBe(39);
    const eras = realEras();
    for (const [year, s] of snapshots) {
      expect(s.year).toBe(year);
      expect(s.features.length, `${year}`).toBeGreaterThan(0);
      const holding = (Object.keys(eras) as Era[]).filter(e => eras[e].snapshots.includes(year));
      expect(holding, `${year}`).toEqual([eraOf(year, eras)]);
    }
  });

  test("every snapshot has a play and a reveal file that line up", () => {
    expect(play.size).toBe(39);
    for (const y of YEARS) {
      const geometries = play.get(y)!.objects.w.geometries!;
      const names = reveal.get(y)!.names;
      expect(geometries.length, `${y}`).toBeGreaterThan(0);
      expect(names, `${y}`).toHaveLength(geometries.length);
      geometries.forEach((g, i) => {
        const c = g.properties!.c as number;
        const d = g.properties!.d as number;
        expect(names[i].name === null, `${y} #${i}`).toBe(c === PALETTE_SIZE);
        expect(names[i].ruler !== null, `${y} #${i}`).toBe(d === 1);
        if (c === PALETTE_SIZE) expect(d, `${y} #${i}`).toBe(0);
      });
      expect(geometries.filter(g => g.properties!.c === PALETTE_SIZE).length, `${y}`).toBeLessThanOrEqual(1);
    }
  });

  test("a snapshot play file carries only c and d", () => {
    for (const y of YEARS) {
      const geometries = play.get(y)!.objects.w.geometries!;
      expect(Object.keys(play.get(y)!.objects), `${y}`).toEqual(["w"]);
      expect(geometries.length).toBeGreaterThan(0);
      for (const g of geometries) {
        expect(Object.keys(g).sort(), `${y}`).toEqual(["arcs", "properties", "type"]);
        expect(Object.keys(g.properties!).sort(), `${y}`).toEqual(["c", "d"]);
        expect(g.properties!.c as number, `${y}`).toBeGreaterThanOrEqual(0);
        expect(g.properties!.c as number, `${y}`).toBeLessThanOrEqual(PALETTE_SIZE);
        expect([0, 1], `${y}`).toContain(g.properties!.d);
      }
      expect(playText.get(y)!, `${y}`).not.toMatch(/name|year|start|end|polity|wikipedia|SUBJECTO|PARTOF/i);
    }
  });

  test("every snapshot play file is under 350 KB", () => {
    expect(MAX_PLAY_BYTES).toBe(350_000);
    for (const y of YEARS) expect(Buffer.byteLength(playText.get(y)!), `${y}`).toBeLessThan(350_000);
  });

  test("every shape is wound for d3 and is not empty", () => {
    for (const y of YEARS) {
      const t = play.get(y)!;
      const geometries = t.objects.w.geometries!;
      expect(geometries.length).toBeGreaterThan(0);
      for (const g of geometries) {
        const f = feature(t, g) as Feature;
        const area = geoArea(f);
        expect(area, `${y}`).toBeGreaterThan(0);
        expect(area, `${y}`).toBeLessThan(2 * Math.PI);
      }
    }
  });

  test("every ring of every play file is simple: no fault but a repeated point, which is a ring touching itself at one vertex", () => {
    let rings = 0;
    const faulty: string[] = [];
    for (const y of YEARS) {
      const found = checkPlay(play.get(y)!);
      rings += found.rings;
      faulty.push(...found.faulty.map(f => `${y} ${f}`));
    }
    expect(rings).toBeGreaterThan(0);
    expect(faulty.slice(0, 5), `${faulty.length} rings with a fault`).toEqual([]);
  });

  test("the arcs are the lattice's integers, delta-encoded", () => {
    for (const y of YEARS) {
      const t = play.get(y)!;
      expect(t.transform, `${y}`).toEqual({ scale: [LON_STEP, LAT_STEP], translate: [-179.982, -89.991] });
      for (const arc of t.arcs) for (const p of arc) expect(p.every(Number.isInteger)).toBe(true);
    }
  });

  test("no part that is small, thin or touches itself can fill the globe at the horizon", () => {
    let tested = 0;
    const flashing: string[] = [];
    for (const y of YEARS) {
      const t = play.get(y)!;
      for (const part of [...suspectParts(t), ...checkPlay(t).repeatedParts]) {
        tested++;
        if (flashesAtHorizon(part)) flashing.push(`${y} ${JSON.stringify(part[0].slice(0, 2))}`);
      }
    }
    expect(tested).toBeGreaterThan(0);
    expect(flashing.slice(0, 5), `${flashing.length} flashing parts of ${tested}`).toEqual([]);
  }, 300_000);

  test("what a canvas paints for the parts on or near the axes matches where the land is, at nine axis views", () => {
    let tested = 0;
    const wrong: string[] = [];
    for (const y of YEARS) {
      const parts = axisParts(play.get(y)!);
      tested += parts.length;
      wrong.push(...wrongPainters(parts, false).map(w => `${y} ${w}`));
    }
    expect(tested).toBeGreaterThan(0);
    expect(wrong.slice(0, 8), `${wrong.length} parts paint wrongly of ${tested}`).toEqual([]);
  }, 600_000);

  test("every part of snapshots -1000, 100, 1492 and 1815 paints as the land is, at the axis views and with its own centroid on the horizon", () => {
    let tested = 0;
    const wrong: string[] = [];
    for (const y of [-1000, 100, 1492, 1815]) {
      const parts = allParts(play.get(y)!).map(x => x.part);
      tested += parts.length;
      wrong.push(...wrongPainters(parts, true).map(w => `${y} ${w}`));
    }
    expect(tested).toBeGreaterThan(0);
    expect(wrong.slice(0, 8), `${wrong.length} parts paint wrongly of ${tested}`).toEqual([]);
  }, 1_800_000);

  test("the index lists 39 snapshots in year order with their era and kept percentage", () => {
    expect(index.source).toEqual({ repository: "aourednik/historical-basemaps", commit: snapshotSource().commit, licence: "GPL-3.0" });
    expect(snapshotSource().commit).toBe("2bc211ee968eef5706857a171e68c199ae47c80f");
    expect(index.eras).toEqual(Object.fromEntries(Object.entries(realEras()).map(([era, e]) => [era, e.snapshots])));
    expect(index.snapshots).toHaveLength(39);
    expect(index.snapshots.map(s => s.year)).toEqual(YEARS);
    for (const s of index.snapshots) {
      expect(Object.keys(s).sort()).toEqual(["covered", "coveredLargestKm2", "era", "keptPercent", "leftOut", "leftOutLargestKm2", "shapes", "year"]);
      expect(s.era).toBe(eraOf(s.year, realEras()));
      expect(SNAPSHOT_LADDER).toContain(s.keptPercent);
      expect(s.shapes).toBe(play.get(s.year)!.objects.w.geometries!.length);
      expect(Number.isInteger(s.leftOut) && s.leftOut >= 0).toBe(true);
      expect(s.leftOutLargestKm2, `${s.year}`).toBeLessThan(MIN_VISIBLE_KM2);
      expect(Number.isInteger(s.leftOutLargestKm2) && s.leftOutLargestKm2 >= 0).toBe(true);
      if (s.leftOut === 0) expect(s.leftOutLargestKm2).toBe(0);
      if (s.covered === 0) expect(s.coveredLargestKm2).toBe(0);
      // Nothing unaccounted for: every group of the loaded snapshot is drawn, covered by smaller ones, or left out.
      const keys = new Set(snapshots.get(s.year)!.features.map(f => (f.name === null ? "unclaimed" : JSON.stringify([f.name, f.ruler]))));
      expect(s.shapes + s.covered + s.leftOut, `${s.year}`).toBe(keys.size);
    }
  });

  test("no two shapes that share a border in the play file have one colour, unless one owner or the neutral shape", () => {
    let touching = 0;
    for (const y of YEARS) {
      const geometries = play.get(y)!.objects.w.geometries!;
      const names = reveal.get(y)!.names;
      neighbors(geometries).forEach((list, i) => {
        for (const j of list) {
          if (i > j) continue;
          touching++;
          const a = names[i].ruler ?? names[i].name;
          const b = names[j].ruler ?? names[j].name;
          if (a === null || b === null || a === b) continue;
          expect(geometries[i].properties!.c, `${y}: ${a} and ${b} touch`).not.toBe(geometries[j].properties!.c);
        }
      });
    }
    expect(touching).toBeGreaterThan(0);
  });

  test("each snapshot takes the first step of the ladder that fits", async () => {
    // 1000 BC and 1492 are the cheap and the heavy ends; building each again must reproduce the file and its percentage exactly.
    for (const y of [-1000, 1492]) {
      const again = await buildSnapshot(snapshots.get(y)!);
      expect(JSON.stringify(again.play), `${y}`).toBe(playText.get(y));
      expect(again.percent).toBe(index.snapshots.find(s => s.year === y)!.keptPercent);
    }
  }, 300_000);

  test("known polities are where they should be", () => {
    const has = (y: number, name: string, ruler: string | null) => reveal.get(y)!.names.some(n => n.name === name && n.ruler === ruler);
    expect(has(1815, "Ottoman Empire", null)).toBe(true);
    expect(has(1815, "Spain", null)).toBe(true);
    expect(has(1815, "Viceroyalty of Peru", "Spain")).toBe(true);
    expect(has(800, "Abbasid Caliphate", null)).toBe(true);
    expect(has(100, "Han", null)).toBe(true);
    expect(has(-1000, "Egypt", null)).toBe(true);
  });
});
