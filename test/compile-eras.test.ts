// Tests for the older eras' compiler (src/compile-eras.ts) on a small world: the clip to Natural Earth's coastline, slivers given to their neighbour, the
// smaller polity keeping shared land, colonies in their ruler's colour, map ids hashed from the world, clues from the rows, and the files buildEras writes.
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FeatureCollection, MultiPolygon } from "geojson";
import { feature, neighbors } from "topojson-client";
import type { Topology } from "topojson-client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { emptyReleased } from "../src/aliases.ts";
import type { ClioRow, Realm } from "../src/cliopatria.ts";
import { CLIOPATRIA_CREDIT, absorbSlivers, buildEras, compileEraMap, eraClues, eraFingerprint, eraLayer, eraMapId } from "../src/compile-eras.ts";
import type { EraLayer } from "../src/compile-eras.ts";
import { PALETTE_SIZE } from "../src/colours.ts";
import { LAT_STEP, LON_STEP } from "../src/lattice.ts";
import { checkPlay } from "./horizon.ts";

// A rectangle wound clockwise (the way d3 wants an outer ring), as a one-part MultiPolygon.
const rect = (x0: number, y0: number, x1: number, y1: number): MultiPolygon => ({ type: "MultiPolygon", coordinates: [[[[x0, y0], [x0, y1], [x1, y1], [x1, y0], [x0, y0]]]] });
let next = 0;
const P = (name: string, from: number, to: number, geometry: MultiPolygon, area: number): ClioRow => ({ row: next++, name, from, to, type: "POLITY", composite: false, components: [], area, geometry });
const land = (...shapes: MultiPolygon[]): FeatureCollection => ({ type: "FeatureCollection", features: shapes.map(geometry => ({ type: "Feature", properties: {}, geometry })) });

// Natural Earth's land here: a big island from 0 to 20 east, and a small one at 30 to 34 that no polity reaches.
const LAND = land(rect(0, 0, 20, 10), rect(30, 0, 34, 4));
// Alpha reaches 2 degrees out to sea (west of 0), which the clip must remove. Beta starts 0.2 degrees east of Alpha's edge: the strip between is a sliver.
// Delta lies inside Alpha from -50 and keeps its land (the smaller keeps shared land). Beta is Alpha's colony in the empires table from -60 to -1.
const ROWS = [
  P("Alpha", -100, 100, rect(-2, 0, 12, 10), 1_500_000),
  P("Beta", -100, 100, rect(12.2, 0, 20, 10), 900_000),
  P("Delta", -50, 100, rect(2, 2, 5, 5), 100_000),
  P("Gamma", -100, -40, rect(-2, 9, 1, 12), 20_000),
];
const REALMS: Realm[] = [{ composite: "(Alpha Empire)", rulers: [{ polity: "Alpha", from: -60, to: -1 }], ruled: ["Beta"], note: "n", source: "https://example.org" }];

const shapesOf = (play: Topology) => (feature(play, play.objects.w) as FeatureCollection).features;
const lonLat = (play: Topology) =>
  play.arcs.flatMap(arc => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]) => [(x += dx) * LON_STEP - 179.982, (y += dy) * LAT_STEP - 89.991]);
  });

describe("a small era", () => {
  let layer: EraLayer;
  beforeAll(async () => {
    layer = await eraLayer(ROWS, REALMS, LAND, -100, 100, 100, "test");
  });

  test("every tile lies on Natural Earth's land: polity land on its sea is clipped away", () => {
    const points = (layer.topology.arcs as number[][][]).flat();
    expect(points.length).toBeGreaterThan(0);
    for (const [x] of points) expect(x).toBeGreaterThan(-0.1);
    expect(layer.tileKm2.reduce((a, b) => a + b, 0)).toBeLessThan(1.01 * (2.46e6 + 1.98e5));
  });

  test("the strip between Alpha and Beta is given to a neighbour, not drawn as unclaimed land", async () => {
    expect(layer.absorbed.tiles).toBeGreaterThan(0);
    const map = await compileEraMap(layer, -80, "m000000000001");
    const names = map.reveal.names.map(n => n.name);
    expect(names.sort()).toEqual([null, "Alpha", "Beta", "Gamma"].sort());
    // The only unclaimed land left is the small island: the strip at 12 to 12.2 east is not in it.
    const unclaimed = shapesOf(map.play)[map.reveal.names.findIndex(n => n.name === null)].geometry as MultiPolygon;
    for (const [x] of unclaimed.coordinates.flat(2)) expect(x).toBeGreaterThan(29);
  });

  test("a play file carries only c and d, lines up with its reveal, and is on the lattice with every ring simple", async () => {
    const map = await compileEraMap(layer, -80, "m000000000001");
    const geometries = map.play.objects.w.geometries!;
    expect(geometries).toHaveLength(map.reveal.names.length);
    geometries.forEach((g, i) => {
      expect(Object.keys(g.properties!).sort()).toEqual(["c", "d"]);
      expect(g.properties!.c === PALETTE_SIZE).toBe(map.reveal.names[i].name === null);
    });
    expect(JSON.stringify(map.play)).not.toMatch(/Alpha|Beta|year/);
    expect(map.play.transform).toEqual({ scale: [LON_STEP, LAT_STEP], translate: [-179.982, -89.991] });
    for (const arc of map.play.arcs) for (const p of arc) expect(p.every(Number.isInteger)).toBe(true);
    expect(checkPlay(map.play).faulty).toEqual([]);
    expect(map.percent).toBe(60);
  });

  test("touching owners never share a colour", async () => {
    const map = await compileEraMap(layer, -80, "m000000000001");
    const g = map.play.objects.w.geometries!;
    let pairs = 0;
    neighbors(g).forEach((list, i) => {
      for (const j of list) {
        const [a, b] = [map.reveal.names[i].name, map.reveal.names[j].name];
        if (a === null || b === null) continue;
        pairs++;
        expect(g[i].properties!.c, `${a} and ${b}`).not.toBe(g[j].properties!.c);
      }
    });
    expect(pairs).toBeGreaterThan(0);
  });

  test("a colony wears its ruler's colour in the tint, and its reveal names the ruler", async () => {
    const map = await compileEraMap(layer, -30, "m000000000002");
    const g = map.play.objects.w.geometries!;
    const at = (name: string) => map.reveal.names.findIndex(n => n.name === name);
    expect(map.reveal.names[at("Beta")]).toEqual({ name: "Beta", ruler: "Alpha" });
    expect(g[at("Beta")].properties).toEqual({ c: g[at("Alpha")].properties!.c, d: 1 });
    expect(g[at("Alpha")].properties!.d).toBe(0);
  });

  test("a smaller polity keeps the land it shares with a larger one", async () => {
    const before = await compileEraMap(layer, -80, "m000000000001");
    const map = await compileEraMap(layer, -30, "m000000000002");
    expect(map.reveal.names.map(n => n.name)).toContain("Delta");
    const delta = map.visibleKm2.get("Delta")!;
    expect(delta).toBeGreaterThan(90_000);
    // Alpha loses exactly Delta's land (and Gamma's corner, which Gamma no longer holds, comes back to it).
    const gamma = before.visibleKm2.get("Gamma")!;
    expect(map.visibleKm2.get("Alpha")! + delta).toBeCloseTo(before.visibleKm2.get("Alpha")! + gamma, -2);
  });

  test("building a map twice gives the same bytes", async () => {
    const a = await compileEraMap(layer, -30, "m000000000002");
    const b = await compileEraMap(layer, -30, "m000000000002");
    expect(JSON.stringify(a.play)).toBe(JSON.stringify(b.play));
  });
});

test("a map id is hashed from the live rows and their rulers, so the same world keeps its id", () => {
  expect(eraFingerprint(ROWS, REALMS, -80)).toBe("Alpha||-100|100;Beta||-100|100;Gamma||-100|-40");
  expect(eraFingerprint(ROWS, REALMS, -30)).toBe("Alpha||-100|100;Beta|Alpha|-100|100;Delta||-50|100");
  expect(eraMapId(ROWS, REALMS, -80)).toMatch(/^m[0-9a-f]{12}$/);
  expect(eraMapId(ROWS, REALMS, -80)).toBe(eraMapId(ROWS, REALMS, -70));
  expect(eraMapId(ROWS, REALMS, -30)).not.toBe(eraMapId(ROWS, REALMS, 30));
  expect(eraMapId(ROWS, [], -30)).not.toBe(eraMapId(ROWS, REALMS, -30));
});

test("clues name the rows' own years, BC and AD, and narrow the span", () => {
  const rows = [
    P("Roma", -509, -28, rect(0, 0, 10, 10), 1e6),
    P("Roma", -27, 0, rect(0, 0, 11, 10), 1e6),
    P("Roma", 1, 395, rect(0, 0, 12, 10), 1e6),
    P("Old", -3400, -200, rect(20, 0, 30, 10), 1e6),
    P("New", -300, 2024, rect(40, 0, 50, 10), 1e6),
    P("Brief", -250, -250, rect(60, 0, 70, 10), 1e6),
  ];
  const big = new Map([["Roma", 1e6], ["Old", 1e6], ["New", 1e6], ["Brief", 1e6], ["Tiny", 100]]);
  const era = { from: -1000, to: 499 };
  // Roma's three rows chain into one run, 509 BC to AD 395; Brief alone pins the year.
  expect(eraClues({ startYear: -250, endYear: -250 }, rows, big, era)).toEqual(["Brief (250 BC)"]);
  expect(eraClues({ startYear: -260, endYear: -251 }, rows, big, era)).toEqual(["New (since 300 BC)", "Old (until 200 BC)"]);
  expect(eraClues({ startYear: -150, endYear: -140 }, rows, new Map([["Roma", 1e6]]), era)).toEqual(["Roma (509 BC to AD 395)"]);
  // A name that does not last through the whole span says nothing for sure, and land under MIN_VISIBLE_KM2 is not a clue.
  expect(eraClues({ startYear: -260, endYear: -240 }, rows, new Map([["Brief", 1e6], ["Tiny", 100]]), era)).toEqual([]);
});

test("a clue's width across 1 BC and AD 1 counts no year 0", () => {
  // Across: 10 BC to AD 10 is 20 years; After: AD 1 to 21 is 21 years. Counting a year 0, both are 20 wide and the larger, After, would be picked first.
  const rows = [P("Across", -10, 10, rect(0, 0, 10, 10), 1e6), P("After", 1, 21, rect(20, 0, 30, 10), 1e6)];
  const visible = new Map([["Across", 1e5], ["After", 1e6]]);
  expect(eraClues({ startYear: 1, endYear: 5 }, rows, visible, { from: -100, to: 100 })[0]).toBe("Across (10 BC to AD 10)");
});

test("a run that ends in Cliopatria's year 0 ends in 1 BC", () => {
  const rows = [P("Late", -50, 0, rect(0, 0, 10, 10), 1e6)];
  expect(eraClues({ startYear: -40, endYear: -30 }, rows, new Map([["Late", 1e6]]), { from: -1000, to: 499 })).toEqual(["Late (50 BC to 1 BC)"]);
});

test("absorbSlivers gives a thin unclaimed strip the rows of the neighbour it shares most border with, and leaves a broad one alone", () => {
  const tiles: FeatureCollection = {
    type: "FeatureCollection",
    features: [rect(0, 0, 10, 10), rect(10, 0, 10.1, 10), rect(10.1, 0, 20, 10), rect(20, 0, 30, 10)].map((geometry, k) => ({ type: "Feature", properties: { k }, geometry })),
  };
  // Tiles: Alpha's, a thin strip nobody holds, Beta's (which touches the strip along the same length), and a broad square nobody holds.
  const rows = [[1], [], [2], []];
  const km2 = [1.2e6, 12_000, 1.2e6, 1.2e6];
  expect(absorbSlivers(tiles, rows, km2)).toEqual({ tiles: 1, km2: 12_000 });
  expect(rows[1]).toEqual([1]);
  expect(rows[3]).toEqual([]);
});

describe("buildEras on a small world", () => {
  let dir: string;
  const eras = {
    "classical-ancient": { from: -100, to: -1, snapshots: [] },
    medieval: { from: 1, to: 50, snapshots: [] },
    "early-modern": { from: 51, to: 100, snapshots: [] },
  };
  const source = { repository: "Seshat-Global-History-Databank/cliopatria", commit: "0".repeat(40), licence: "CC-BY-4.0" };
  // An earlier release drew 100 BC to 50 BC as one map that this build no longer has.
  const released = { ...emptyReleased(), releases: ["v0.1.0"], eras: { ...emptyReleased().eras, "classical-ancient": { m0000000000aa: [[-100, -50]] as Array<[number, number]> } } };
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "globeyear-eras-"));
    await buildEras(dir, { rows: ROWS, realms: REALMS, land: LAND, eras, source, licenceText: "the licence\n", released });
  });
  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  test("writes the licence, the credit, and per era an index and a play and reveal file for each map it names", async () => {
    expect((await readdir(join(dir, "eras"))).sort()).toEqual(["CREDITS.md", "LICENSE.md", "classical-ancient", "early-modern", "medieval"]);
    expect(await readFile(join(dir, "eras", "LICENSE.md"), "utf8")).toBe("the licence\n");
    expect(await readFile(join(dir, "eras", "CREDITS.md"), "utf8")).toBe(`${CLIOPATRIA_CREDIT}\n`);
    const index = JSON.parse(await readFile(join(dir, "eras", "classical-ancient", "index.json"), "utf8"));
    expect(Object.keys(index).sort()).toEqual(["aliases", "credit", "era", "firstYear", "lastYear", "maps", "source"]);
    expect(index).toMatchObject({ era: "classical-ancient", firstYear: -100, lastYear: -1, source, credit: CLIOPATRIA_CREDIT });
    // Gamma ends in 40 BC, Delta starts in 50 BC and Beta is ruled from 60 BC to 1 BC: four maps.
    expect(index.maps.map((m: { startYear: number; endYear: number }) => [m.startYear, m.endYear])).toEqual([[-100, -61], [-60, -51], [-50, -40], [-39, -1]]);
    const files = (await readdir(join(dir, "eras", "classical-ancient", "maps"))).sort();
    const ids = [...new Set(index.maps.map((m: { id: string }) => m.id))] as string[];
    expect(files).toEqual(ids.flatMap(id => [`${id}.play.json`, `${id}.reveal.json`]).sort());
    for (const m of index.maps) expect(Object.keys(m).sort()).toEqual(["clues", "endYear", "id", "startYear"]);
  });

  test("an era's index aliases a recorded id it no longer draws to the maps drawn at its years now, and another era has none", async () => {
    const index = JSON.parse(await readFile(join(dir, "eras", "classical-ancient", "index.json"), "utf8"));
    const at = (from: number, to: number) => index.maps.find((m: { startYear: number; endYear: number }) => m.startYear === from && m.endYear === to).id;
    expect(index.aliases).toEqual([
      { id: "m0000000000aa", startYear: -100, endYear: -61, to: at(-100, -61) },
      { id: "m0000000000aa", startYear: -60, endYear: -51, to: at(-60, -51) },
      { id: "m0000000000aa", startYear: -50, endYear: -50, to: at(-50, -40) },
    ]);
    expect(JSON.parse(await readFile(join(dir, "eras", "medieval", "index.json"), "utf8")).aliases).toEqual([]);
  });

  test("a medieval map, after the colony's ruler period, has Beta free again", async () => {
    const index = JSON.parse(await readFile(join(dir, "eras", "medieval", "index.json"), "utf8"));
    expect(index.maps).toHaveLength(1);
    const reveal = JSON.parse(await readFile(join(dir, "eras", "medieval", "maps", `${index.maps[0].id}.reveal.json`), "utf8"));
    expect(reveal.names).toContainEqual({ name: "Beta", ruler: null });
  });
});
