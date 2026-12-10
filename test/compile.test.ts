// Tests for the compiler: the seeded shuffle, which year a map is drawn from, a four-square world compiled end to end, and the real build's files.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { geoArea } from "d3-geo";
import type { Feature, FeatureCollection } from "geojson";
import { feature, neighbors } from "topojson-client";
import type { Topology } from "topojson-client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { resolve } from "../src/aliases.ts";
import type { Alias, Span } from "../src/aliases.ts";
import { buildAtoms } from "../src/atoms.ts";
import type { Atom } from "../src/atoms.ts";
import { PALETTE_SIZE, ownerOf } from "../src/colours.ts";
import { LAT_STEP, LON_STEP, repaired, simplified, simplifiedTo } from "../src/lattice.ts";
import { SIMPLIFY_INTERVAL_M, buildAll, compileMap, prepare, shuffled, yearOfMap } from "../src/compile.ts";
import type { Compiled, Layer } from "../src/compile.ts";
import type { Period } from "../src/periods.ts";
import { asReleasedCodes, hasSources, noStateEntries, realAtoms, realCollections, realGeo, realPeriods, realPins, realReleased, unclaimedIds } from "../src/real.ts";
import { distinctMaps } from "../src/spans.ts";
import { FIRST_YEAR, lastFullYear } from "../src/years.ts";
import { noStateOn } from "../src/unclaimed.ts";
import { worldAt } from "../src/world.ts";
import { allParts, axisParts, checkPlay, flashesAtHorizon, suspectParts, wrongPainters } from "./horizon.ts";

const P = (polity: string, start: string, end: string | null, atoms: string[], ruler: string | null = null, name: string = polity): Period =>
  ({ polity, name, start, end, ruler, atoms, source: "https://a.org", sourceKind: "official", note: "" });

// Four touching 10-degree squares in a row: AAA, BBB, CCC, UUU.
const square = (code: string, x: number): Feature => ({
  type: "Feature",
  properties: { id: `A0:${code}`, name: code, parent: code },
  geometry: { type: "Polygon", coordinates: [[[x, 0], [x, 10], [x + 10, 10], [x + 10, 0], [x, 0]]] },
});
const smallGeo: FeatureCollection = { type: "FeatureCollection", features: [square("AAA", 0), square("BBB", 10), square("CCC", 20), square("UUU", 30)] };
const smallAtoms: Atom[] = smallGeo.features.map(f => ({ id: f.properties!.id, name: f.properties!.name, parent: f.properties!.parent, areaKm2: 1_000_000 }));
const smallPeriods = [
  P("aland", "1945-01-01", null, ["A0:AAA"], null, "Aland"),
  P("bland", "1945-01-01", null, ["A0:BBB"], "aland", "Bee Colony"),
  P("cland", "1945-01-01", null, ["A0:CCC"], null, "Cland"),
];

test("the shuffle is a permutation, the same for the same id and different for another", () => {
  const items = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const copy = [...items];
  const first = shuffled(items, "m0000000100ab");
  expect(shuffled(items, "m0000000100ab")).toEqual(first);
  expect([...first].sort()).toEqual(items);
  expect(shuffled(items, "m0000000200ab")).not.toEqual(first);
  expect(items).toEqual(copy);
});

test("a map id is drawn from the latest year that has it", () => {
  expect(yearOfMap([{ id: "mA", startYear: 1950, endYear: 1951 }, { id: "mB", startYear: 1952, endYear: 1952 }, { id: "mA", startYear: 1953, endYear: 1955 }]))
    .toEqual(new Map([["mA", 1955], ["mB", 1952]]));
});

describe("a small world", () => {
  let layer: Layer;
  let out: Compiled;
  beforeAll(async () => {
    layer = await prepare(smallGeo, smallAtoms, smallPeriods.map(p => ({ ...p })), ["A0:UUU"], 1945, 1950);
    out = compileMap("m0123456789ab", 1950, layer);
  });

  test("compiles to shapes with c and d only, and a matching reveal", () => {
    const topology = out.play as Topology;
    const geometries = topology.objects.w.geometries!;
    expect(geometries).toHaveLength(4);
    expect(out.reveal.names).toHaveLength(4);
    for (const g of geometries) expect(Object.keys(g.properties!).sort()).toEqual(["c", "d"]);
    const at = (name: string | null, ruler: string | null) => out.reveal.names.findIndex(n => n.name === name && n.ruler === ruler);
    const unclaimed = at(null, null);
    expect(geometries[unclaimed].properties).toEqual({ c: PALETTE_SIZE, d: 0 });
    const colony = at("Bee Colony", "Aland");
    const aland = at("Aland", null);
    const cland = at("Cland", null);
    expect(colony).toBeGreaterThanOrEqual(0);
    expect(geometries[colony].properties!.d).toBe(1);
    expect(geometries[colony].properties!.c).toBe(geometries[aland].properties!.c);
    expect(geometries[aland].properties!.c).not.toBe(geometries[cland].properties!.c);
    expect(JSON.stringify(out.play)).not.toMatch(/name|year|start|end|polity|A0:|A1:/i);
    expectNothingElse(topology);
    expect(out.groups).toHaveLength(4);
    const all = out.groups.flatMap(g => g.atoms).sort();
    expect(all).toEqual(["A0:AAA", "A0:BBB", "A0:CCC", "A0:UUU"]);
  });

  test("building twice gives the same text", () => {
    const again = compileMap("m0123456789ab", 1950, layer);
    expect(JSON.stringify(again.play)).toBe(JSON.stringify(out.play));
    expect(JSON.stringify(again.reveal)).toBe(JSON.stringify(out.reveal));
  });
});

describe("occupied land", () => {
  const periods = [
    P("aland", "1945-01-01", null, ["A0:AAA"], null, "Aland"),
    { ...P("bland", "1945-01-01", "1949-12-31", ["A0:BBB"], "allies", "Bland"), note: "occupied; by the Allied Powers" },
    { ...P("cland", "1945-01-01", null, ["A0:CCC"], "aland", "Cland"), note: "floor; occupied; by Aland" },
    P("bland", "1950-01-01", null, ["A0:BBB"], null, "Bland"),
  ];

  test("reads as its own name with its occupier, marked occupied, in the tint; other names carry no mark", async () => {
    const layer = await prepare(smallGeo, smallAtoms, periods, ["A0:UUU"], 1945, 1950);
    const out = compileMap("m0123456789ab", 1949, layer);
    const geometries = (out.play as Topology).objects.w.geometries!;
    const at = (name: string) => out.reveal.names.findIndex(n => n.name === name);
    expect(out.reveal.names[at("Bland")]).toEqual({ name: "Bland", ruler: "Allied Powers", occupied: true });
    expect(out.reveal.names[at("Cland")]).toEqual({ name: "Cland", ruler: "Aland", occupied: true });
    expect(out.reveal.names[at("Aland")]).toEqual({ name: "Aland", ruler: null });
    expect(geometries[at("Bland")].properties).toMatchObject({ d: 1 });
    expect(geometries[at("Cland")].properties).toEqual({ c: geometries[at("Aland")].properties!.c, d: 1 });
    // the Allied Powers hold no land and have no colour: land they occupy keeps its own colour, in the tint
    expect(geometries[at("Bland")].properties!.c).toBe(layer.colours.get("bland"));
    expect(layer.colours.has("allies")).toBe(false);
    const free = compileMap("m0123456789ab", 1950, layer);
    expect(free.reveal.names.find(n => n.name === "Bland")).toEqual({ name: "Bland", ruler: null });
  });
});

describe("a layer that reaches back past the seam", () => {
  // An empire holds AAA and BBB to 1944; from 1945 Aland and Bland hold them, as in the 1945 table. Cland holds CCC throughout.
  const periods = [
    P("empire", "1940-01-01", "1944-12-31", ["A0:AAA", "A0:BBB"], null, "Empire"),
    P("aland", "1945-01-01", null, ["A0:AAA"], null, "Aland"),
    P("bland", "1945-01-01", null, ["A0:BBB"], "aland", "Bee Colony"),
    P("cland", "1940-01-01", null, ["A0:CCC"], null, "Cland"),
  ];

  test("draws the maps from 1945 byte for byte as a layer that starts in 1945, and colours the earlier maps on their own", async () => {
    const early = await prepare(smallGeo, smallAtoms, periods, ["A0:UUU"], 1940, 1950);
    const modern = await prepare(smallGeo, smallAtoms, periods, ["A0:UUU"], 1945, 1950);
    for (const year of [1945, 1950]) {
      const a = compileMap("m0123456789ab", year, early);
      const b = compileMap("m0123456789ab", year, modern);
      expect(JSON.stringify(a.play)).toBe(JSON.stringify(b.play));
      expect(JSON.stringify(a.reveal)).toBe(JSON.stringify(b.reveal));
    }
    expect(early.colours).toEqual(modern.colours);
    expect(early.colours.has("empire")).toBe(false);
    const before = compileMap("m0123456789ab", 1944, early);
    const geometries = (before.play as Topology).objects.w.geometries!;
    const at = (name: string) => before.reveal.names.findIndex(n => n.name === name);
    expect(before.reveal.names[at("Empire")]).toEqual({ name: "Empire", ruler: null });
    expect(geometries[at("Empire")].properties!.c).not.toBe(geometries[at("Cland")].properties!.c);
  });
});

test("an atom with no holder that is not unclaimed is an error", async () => {
  // A0:UUU has no holder and is not listed as unclaimed, so no map can be drawn; the error names the atom and the year.
  const layer = await prepare(smallGeo, smallAtoms, smallPeriods, [], 1945, 1950);
  expect(() => compileMap("m0123456789ab", 1950, layer)).toThrow(/A0:UUU.*1950/);
});

test("land with no recorded state is drawn as neutral land on the days it is listed, and is an error after", async () => {
  const noState = [{ atoms: ["A0:UUU"], start: "1880-01-01", end: "1899-12-31", why: "no state recorded" }];
  const early = smallPeriods.map(p => ({ ...p, start: "1880-01-01" }));
  const layer = await prepare(smallGeo, smallAtoms, early, [], 1880, 1900, undefined, noState);
  const out = compileMap("m0123456789ab", 1899, layer);
  const neutral = out.groups.find(g => g.atoms.includes("A0:UUU"))!;
  expect(neutral).toEqual({ polity: null, name: null, ruler: null, occupied: false, atoms: ["A0:UUU"] });
  const i = out.groups.indexOf(neutral);
  expect(out.reveal.names[i]).toEqual({ name: null, ruler: null });
  expect((out.play as { objects: { w: { geometries: Array<{ properties: { c: number; d: number } }> } } }).objects.w.geometries[i].properties).toEqual({ c: PALETTE_SIZE, d: 0 });
  expect(() => compileMap("m0123456789ab", 1900, layer)).toThrow(/A0:UUU.*1900/);
});

test("an atom of 50 km2 or more with no shape after simplification stops the build", async () => {
  // A ring of three collinear points has no area, so mapshaper drops it; the atom list says it is 5000 km2, so it must not vanish silently.
  const flat: Feature = { type: "Feature", properties: { id: "A0:TIN", name: "TIN", parent: "TIN" }, geometry: { type: "Polygon", coordinates: [[[40, 0], [41, 0], [42, 0], [40, 0]]] } };
  const geo: FeatureCollection = { type: "FeatureCollection", features: [square("AAA", 0), flat] };
  const atoms: Atom[] = [{ id: "A0:AAA", name: "AAA", parent: "AAA", areaKm2: 1_000_000 }, { id: "A0:TIN", name: "TIN", parent: "TIN", areaKm2: 5000 }];
  await expect(prepare(geo, atoms, [], [], 1945, 1950)).rejects.toThrow(/A0:TIN.*5000 km2/);
  const tiny = atoms.map(a => (a.id === "A0:TIN" ? { ...a, areaKm2: 0.5 } : a));
  const layer = await prepare(geo, tiny, [], [], 1945, 1950);
  expect(layer.geometryOf.has("A0:TIN")).toBe(false);
});

const KEYS = ["arcs", "bbox", "objects", "transform", "type"];
/** Everything a play file may hold: a topology with one object `w` of geometries that carry only type, arcs and the colour and flag. */
function expectNothingElse(play: Topology) {
  expect(Object.keys(play).sort()).toEqual(KEYS);
  expect(Object.keys(play.objects)).toEqual(["w"]);
  expect(Object.keys(play.objects.w).sort()).toEqual(["geometries", "type"]);
  const geometries = play.objects.w.geometries!;
  expect(geometries.length).toBeGreaterThan(0);
  for (const g of geometries) expect(Object.keys(g).sort()).toEqual(["arcs", "properties", "type"]);
}

// SIMPLIFY_INTERVAL_M stands for the 12% that release v0.1.0 was simplified with: on the atoms of v0.1.0 (its split list, no fitting, no cuts)
// both must keep exactly the same points, so the released maps keep their shape.
describe.skipIf(!hasSources())("the simplification distance", () => {
  test("on the atoms of v0.1.0 it writes the very layer that 12% of the points wrote", async () => {
    const { admin0, admin1 } = realCollections();
    const onLattice = await repaired(buildAtoms(admin0, admin1, asReleasedCodes()).geo, "", "v0.1.0 atoms");
    const hash = (fc: FeatureCollection) => createHash("sha256").update(JSON.stringify(fc)).digest("hex");
    const [byShare, byDistance] = await Promise.all([simplified(onLattice, 12), simplifiedTo(onLattice, SIMPLIFY_INTERVAL_M)]);
    expect(byShare.features.length).toBeGreaterThan(0);
    expect(hash(byDistance)).toBe(hash(byShare));
  }, 60_000);
});

describe.skipIf(!hasSources())("the real build", () => {
  let dir: string;
  let summary: Awaited<ReturnType<typeof buildAll>>;
  let spans: ReturnType<typeof distinctMaps>;
  let ids: string[];
  const play = async (id: string) => JSON.parse(await readFile(join(dir, "maps", `${id}.play.json`), "utf8")) as Topology;
  const reveal = async (id: string) => JSON.parse(await readFile(join(dir, "maps", `${id}.reveal.json`), "utf8")) as { names: Array<{ name: string | null; ruler: string | null }> };
  const geometriesOf = (t: Topology) => t.objects.w.geometries!;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "gy-build-"));
    summary = await buildAll(dir);
    spans = distinctMaps(realPeriods(), realAtoms(), FIRST_YEAR, lastFullYear(), realPins());
    ids = [...new Set(spans.map(s => s.id))];
  }, 180_000);
  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  test("the index lists every span in order with its clues", async () => {
    const index = JSON.parse(await readFile(join(dir, "index.json"), "utf8"));
    expect(index.era).toBe("modern");
    expect(index.firstYear).toBe(FIRST_YEAR);
    expect(index.lastYear).toBe(lastFullYear());
    expect(spans.length).toBeGreaterThan(0);
    expect(index.maps.map((m: { id: string; startYear: number; endYear: number }) => ({ id: m.id, startYear: m.startYear, endYear: m.endYear }))).toEqual(spans);
    for (const m of index.maps) {
      expect(Array.isArray(m.clues)).toBe(true);
      expect(m.clues.length).toBeLessThanOrEqual(3);
      for (const c of m.clues) expect(typeof c).toBe("string");
    }
    expect(summary.spans).toBe(spans.length);
    expect(summary.maps).toBe(ids.length);
  });

  test("every day of data release v0.2.0 still finds its map: the ten maps PR 31 renamed through an alias, every other one as itself", async () => {
    const index = JSON.parse(await readFile(join(dir, "index.json"), "utf8")) as { maps: Span[]; aliases: Alias[] };
    const v020 = JSON.parse(readFileSync(new URL("./fixtures/v0.2.0-spans.json", import.meta.url), "utf8")) as { eras: { modern: Span[] } };
    // The occupations got their occupier as ruler (PR 31, test/spans.test.ts): each year from 1945 to 1954 is still its own span, under a new id.
    const renamed: Record<string, string> = {
      // 1945 and 1946 were renamed again by the seam fix (Peter, 9 December 2026); each old id goes straight to today's
      m215f3157fab6: "m0c4b4ebb9fc9",
      m6b014de973ac: "m4bdfe4625842",
      mf98b51964af7: "mddb0ff31f1d7",
      m271e424183b2: "mf44c115bf658",
      m8beb970758df: "m0b09736e01a6",
      m8f053e4b08a9: "m92e4987ae443",
      mbea9b43c0403: "m4ffbbb7a7f63",
      m112a70c4902f: "mb2c2f57162bf",
      m72ce7ff72537: "m6b5286628058",
      mec1246e7460a: "m10833bc6d5f0",
    };
    const old = v020.eras.modern;
    expect(old).toHaveLength(46);
    expect(index.aliases).toEqual(
      expect.arrayContaining(old.filter(s => renamed[s.id]).map(s => ({ id: s.id, startYear: s.startYear, endYear: s.endYear, to: renamed[s.id] }))),
    );
    // those ten, the two v0.3.0 ids of 1945 and 1946 that the seam fix renamed, and the thirteen v0.4.0 ids that the Leticia and Manchukuo
    // fixes renamed (the next two tests)
    expect(index.aliases).toHaveLength(25);
    for (const s of old) {
      for (let year = s.startYear; year <= s.endYear; year++) expect(resolve(index.maps, index.aliases, s.id, year), `${s.id} ${year}`).toBe(renamed[s.id] ?? s.id);
    }
  });

  test("every day of data release v0.3.0 still finds its map: 1945 and 1946, renamed by the seam fix, through an alias, every other one as itself", async () => {
    const index = JSON.parse(await readFile(join(dir, "index.json"), "utf8")) as { maps: Span[]; aliases: Alias[] };
    const v030 = JSON.parse(readFileSync(new URL("./fixtures/v0.3.0-spans.json", import.meta.url), "utf8")) as { eras: { modern: Span[] } };
    // Peter, 9 December 2026: Libya, Eritrea and Italian Somaliland stay British-occupied and the Marshall Islands United States-occupied
    // until 1947, and the four old French colonies are colonies until 19 March 1946, so the maps of 1945 and 1946 changed holder.
    const renamed: Record<string, string> = { m9d794937eeec: "m0c4b4ebb9fc9", md29810af3d8a: "m4bdfe4625842" };
    const old = v030.eras.modern;
    expect(old).toHaveLength(46);
    expect(index.aliases).toEqual(
      expect.arrayContaining(old.filter(s => renamed[s.id]).map(s => ({ id: s.id, startYear: s.startYear, endYear: s.endYear, to: renamed[s.id] }))),
    );
    for (const s of old) {
      for (let year = s.startYear; year <= s.endYear; year++) expect(resolve(index.maps, index.aliases, s.id, year), `${s.id} ${year}`).toBe(renamed[s.id] ?? s.id);
    }
  });

  test("every day of data release v0.4.0 still finds its map: 1928 and 1929 (Leticia) and 1932 to 1944 (Manchukuo) through an alias, every other one as itself", async () => {
    const index = JSON.parse(await readFile(join(dir, "index.json"), "utf8")) as { maps: Span[]; aliases: Alias[] };
    const v040 = JSON.parse(readFileSync(new URL("./fixtures/v0.4.0-spans.json", import.meta.url), "utf8")) as { eras: { modern: Span[] } };
    // Leticia is Peru's until August 1930 (FRUS 1933 vol. IV, doc. 518), so 1928 and 1929 are now the map of 1925 to 1927; Manchukuo, a
    // puppet state, has no ruler, so each map of 1932 to 1944 changed holder.
    const renamed: Record<string, string> = {
      me8c2d433a376: "m2252914eb8d4",
      mfd6d9165cfd1: "m522fe4f7d76c",
      m99e9db5d388c: "m438b1bd1c071",
      m54afe5ac3b76: "m63e4c0bea398",
      mb620a5ca7f30: "m84798b23f75f",
      maa5a9a5f3e3e: "m2facd95a68cc",
      m10d70068fcaf: "m12e4d3253ba4",
      m0dcdc94c5ecb: "m5d2622be03e7",
      m7769b85afddd: "m8e2970fb4af1",
      ma8beced3e32d: "m2d1e4eb1f338",
      m3f8edf7f73ab: "m7b01d8f10d71",
      m7426e2b0f3c6: "m303c5a2561b7",
      m90a03937841f: "m906163b9ac61",
    };
    const old = v040.eras.modern;
    expect(old).toHaveLength(105);
    expect(old.filter(s => renamed[s.id])).toHaveLength(13);
    expect(index.aliases).toEqual(
      expect.arrayContaining(old.filter(s => renamed[s.id]).map(s => ({ id: s.id, startYear: s.startYear, endYear: s.endYear, to: renamed[s.id] }))),
    );
    for (const s of old) {
      for (let year = s.startYear; year <= s.endYear; year++) expect(resolve(index.maps, index.aliases, s.id, year), `${s.id} ${year}`).toBe(renamed[s.id] ?? s.id);
    }
  });

  test("every id of every recorded release (data/released-ids.json) still finds a map at each of its years, itself or through an alias", async () => {
    const index = JSON.parse(await readFile(join(dir, "index.json"), "utf8")) as { maps: Span[]; aliases: Alias[] };
    const released = realReleased();
    expect(released.releases).toContain("v0.4.0");
    const lost: string[] = [];
    let checked = 0;
    for (const [id, ranges] of Object.entries(released.eras.modern)) {
      for (const [from, to] of ranges) {
        for (let year = from; year <= Math.min(to, lastFullYear()); year++) {
          checked++;
          if (resolve(index.maps, index.aliases, id, year) === undefined) lost.push(`${id} ${year}`);
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
    expect(lost).toEqual([]);
  });

  test("each distinct map has exactly a play and a reveal file, and nothing else is written", async () => {
    expect(ids.length).toBeGreaterThan(0);
    const files = (await readdir(join(dir, "maps"))).sort();
    expect(files).toEqual(ids.flatMap(id => [`${id}.play.json`, `${id}.reveal.json`]).sort());
    expect((await readdir(dir)).sort()).toEqual(["index.json", "maps"]);
  });

  test("a play file carries only c and d", async () => {
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const text = await readFile(join(dir, "maps", `${id}.play.json`), "utf8");
      expect(text).not.toMatch(/name|year|start|end|polity|A0:|A1:/i);
      expectNothingElse(JSON.parse(text));
      const geometries = geometriesOf(JSON.parse(text));
      expect(geometries.length).toBeGreaterThan(0);
      let unclaimed = 0;
      for (const g of geometries) {
        expect(Object.keys(g.properties!).sort()).toEqual(["c", "d"]);
        const { c, d } = g.properties as { c: number; d: number };
        expect(Number.isInteger(c) && c >= 0 && c <= PALETTE_SIZE).toBe(true);
        expect(d === 0 || d === 1).toBe(true);
        if (c === PALETTE_SIZE) {
          unclaimed++;
          expect(d).toBe(0);
        }
      }
      expect(unclaimed).toBeLessThanOrEqual(1);
    }
  });

  test("every play file is under 350 KB", async () => {
    expect(ids.length).toBeGreaterThan(0);
    let largest = 0;
    for (const id of ids) {
      const bytes = (await readFile(join(dir, "maps", `${id}.play.json`))).length;
      expect(bytes).toBeLessThan(350_000);
      largest = Math.max(largest, bytes);
    }
    expect(summary.largestPlayBytes).toBe(largest);
  });

  test("no claimed shape has a ring wider than 180 degrees of longitude", async () => {
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const t = await play(id);
      for (const g of geometriesOf(t)) {
        if ((g.properties as { c: number }).c === PALETTE_SIZE) continue;
        const f = feature(t, g) as Feature;
        const polygons = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [];
        expect(polygons.length).toBeGreaterThan(0);
        for (const rings of polygons) for (const ring of rings) {
          const lons = ring.map(p => p[0]);
          expect(Math.max(...lons) - Math.min(...lons)).toBeLessThanOrEqual(180);
        }
      }
    }
  });

  test("every shape is wound for d3 and is not empty", async () => {
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const t = await play(id);
      for (const g of geometriesOf(t)) {
        const area = geoArea(feature(t, g) as Feature);
        expect(area).toBeGreaterThan(0);
        expect(area).toBeLessThan(2 * Math.PI);
      }
    }
  });

  test("every ring of every play file is simple: no fault but a repeated point, which is a ring touching itself at one vertex", async () => {
    expect(ids.length).toBeGreaterThan(0);
    let rings = 0;
    const faulty: string[] = [];
    for (const id of ids) {
      const found = checkPlay(await play(id));
      rings += found.rings;
      faulty.push(...found.faulty.map(f => `${id} ${f}`));
    }
    expect(rings).toBeGreaterThan(0);
    expect(faulty.slice(0, 5), `${faulty.length} rings with a fault`).toEqual([]);
  });

  test("the arcs are the lattice's integers, delta-encoded", async () => {
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const t = await play(id);
      expect(t.transform).toEqual({ scale: [LON_STEP, LAT_STEP], translate: [-179.982, -89.991] });
      for (const arc of t.arcs) for (const p of arc) expect(p.every(Number.isInteger)).toBe(true);
    }
  });

  test("no part that is small, thin or touches itself can fill the globe at the horizon", async () => {
    let tested = 0;
    const flashing: string[] = [];
    for (const id of ids) {
      const t = await play(id);
      for (const part of [...suspectParts(t), ...checkPlay(t).repeatedParts]) {
        tested++;
        if (flashesAtHorizon(part)) flashing.push(`${id} ${JSON.stringify(part[0].slice(0, 2))}`);
      }
    }
    expect(tested).toBeGreaterThan(0);
    expect(flashing.slice(0, 5), `${flashing.length} flashing parts of ${tested}`).toEqual([]);
  }, 300_000);

  test("what a canvas paints for the parts on or near the axes matches where the land is, at nine axis views", async () => {
    let tested = 0;
    const wrong: string[] = [];
    for (const id of ids) {
      const parts = axisParts(await play(id));
      tested += parts.length;
      wrong.push(...wrongPainters(parts, false).map(w => `${id} ${w}`));
    }
    expect(tested).toBeGreaterThan(0);
    expect(wrong.slice(0, 8), `${wrong.length} parts paint wrongly of ${tested}`).toEqual([]);
  }, 600_000);

  test("every part of the first, a middle and the last map paints as the land is, at the axis views and with its own centroid on the horizon", async () => {
    let tested = 0;
    const wrong: string[] = [];
    for (const id of [ids[0], ids[Math.floor(ids.length / 2)], ids[ids.length - 1]]) {
      const parts = allParts(await play(id)).map(x => x.part);
      tested += parts.length;
      wrong.push(...wrongPainters(parts, true).map(w => `${id} ${w}`));
    }
    expect(tested).toBeGreaterThan(0);
    expect(wrong.slice(0, 8), `${wrong.length} parts paint wrongly of ${tested}`).toEqual([]);
  }, 1_800_000);

  test("reveal names line up with play geometries", async () => {
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const geometries = geometriesOf(await play(id));
      const names = (await reveal(id)).names;
      expect(names).toHaveLength(geometries.length);
      geometries.forEach((g, i) => {
        const { c, d } = g.properties as { c: number; d: number };
        expect(names[i].name === null).toBe(c === PALETTE_SIZE);
        expect(names[i].ruler !== null).toBe(d === 1);
      });
    }
  });

  describe("compiling again", () => {
    let layer: Layer;
    const periods = () => realPeriods();
    beforeAll(async () => {
      // The no-state entries too, as buildAll passes them: from 1880 some land (Kenya in 1880) had no recorded state.
      layer = await prepare(realGeo(), realAtoms(), periods(), unclaimedIds(), FIRST_YEAR, lastFullYear(), undefined, noStateEntries());
    }, 180_000);

    test("neighbouring shapes share a colour only when they share an owner", () => {
      const years = yearOfMap(spans);
      // Every map: colours are chosen before the shapes are snapped and cleaned, so a strait that closes on the lattice could join two shapes that were not neighbours when they were coloured.
      expect(ids.length).toBeGreaterThan(0);
      let allPairs = 0;
      for (const id of ids) {
        const first = id === ids[0] || id === ids[ids.length - 1];
        const out = compileMap(id, years.get(id)!, layer);
        const geometries = (out.play as Topology).objects.w.geometries!;
        const holderOf = new Map(out.groups.map((g, i) => [i, g]));
        const world = worldAt(realPeriods(), `${years.get(id)!}-12-31`);
        let checked = 0;
        let pairs = 0;
        neighbors(geometries).forEach((list, i) => {
          for (const j of list) {
            if (j === i) continue; // a shape that touches itself (an arc used twice) is not its own neighbour
            if (i < j) pairs++;
            const a = geometries[i].properties as { c: number };
            const b = geometries[j].properties as { c: number };
            if (a.c !== b.c) continue;
            expect(a.c).toBeLessThan(PALETTE_SIZE);
            const ownerA = ownerOf(world.get(holderOf.get(i)!.atoms[0])!);
            const ownerB = ownerOf(world.get(holderOf.get(j)!.atoms[0])!);
            expect(ownerA).toBe(ownerB);
            checked++;
          }
        });
        expect(geometries.length).toBeGreaterThan(0);
        expect(pairs, `neighbouring pairs on ${id}`).toBeGreaterThan(0);
        allPairs += pairs;
        // The earliest map has colonies of one ruler touching each other, and the latest has Hong Kong touching China, so equal-colour pairs exist there.
        if (first) expect(checked, `equal-colour pairs compared on ${id}`).toBeGreaterThan(0);
      }
      expect(allPairs).toBeGreaterThan(ids.length);
    }, 120_000);

    test("every atom of the year is in exactly one group, or is reported left out", () => {
      const years = yearOfMap(spans);
      expect(ids.length).toBeGreaterThan(0);
      const unclaimed = new Set(unclaimedIds());
      const everyAtom = realAtoms().map(a => a.id);
      for (const id of [ids[0], ids[Math.floor(ids.length / 2)], ids[ids.length - 1]]) {
        const out = compileMap(id, years.get(id)!, layer);
        const world = worldAt(realPeriods(), `${years.get(id)!}-12-31`);
        // land with no recorded state that day (before 1945) is drawn too, as neutral land
        const none = noStateOn(noStateEntries(), `${years.get(id)!}-12-31`);
        const expected = everyAtom.filter(a => world.has(a) || unclaimed.has(a) || none.has(a)).sort();
        const accounted = [...out.groups.flatMap(g => g.atoms), ...out.leftOut.flatMap(l => l.atoms)].sort();
        expect(expected.length).toBeGreaterThan(0);
        expect(new Set(accounted).size, `an atom twice on ${id}`).toBe(accounted.length);
        expect(accounted, `atoms of ${id}`).toEqual(expected);
      }
    });

    test("the atoms with no shape on the lattice are specks smaller than a lattice cell, and every one of them is under 50 km2", () => {
      const lost = realAtoms().filter(a => !layer.geometryOf.has(a.id));
      expect(realAtoms().length).toBeGreaterThan(lost.length);
      for (const a of lost) expect(a.areaKm2, `${a.id} ${a.name}`).toBeLessThan(50);
    });

    test("nothing a player could see is left out", () => {
      const years = yearOfMap(spans);
      expect(ids.length).toBeGreaterThan(0);
      for (const id of ids) {
        const out = compileMap(id, years.get(id)!, layer);
        for (const l of out.leftOut) expect(l.km2).toBeLessThan(50);
      }
    });

    test("building twice gives the same bytes", () => {
      const id = ids[Math.floor(ids.length / 2)];
      const year = yearOfMap(spans).get(id)!;
      const one = compileMap(id, year, layer);
      const two = compileMap(id, year, layer);
      expect(JSON.stringify(one.play)).toBe(JSON.stringify(two.play));
      expect(JSON.stringify(one.reveal)).toBe(JSON.stringify(two.reveal));
    });
  });

  test("territories read as themselves and colonies wear their ruler's colour", async () => {
    const colourOfName = async (id: string, name: string, ruler: string | null) => {
      const names = (await reveal(id)).names;
      const matches = names.map((n, i) => (n.name === name && n.ruler === ruler ? i : -1)).filter(i => i >= 0);
      expect(matches, `${name} / ${ruler} on ${id}`).toHaveLength(1);
      const g = geometriesOf(await play(id))[matches[0]];
      return g.properties as { c: number; d: number };
    };
    const last = spans[spans.length - 1].id;
    const greenland = await colourOfName(last, "Greenland", null);
    const denmark = await colourOfName(last, "Denmark", null);
    expect(greenland.c).toBe(denmark.c);
    const hongKong = await colourOfName(last, "Hong Kong", null);
    const china = await colourOfName(last, "People's Republic of China", null);
    expect(hongKong.c).toBe(china.c);

    const in1950 = spans.find(s => s.startYear <= 1950 && 1950 <= s.endYear)!.id;
    const nigeria = await colourOfName(in1950, "Nigeria", "United Kingdom");
    const uk = await colourOfName(in1950, "United Kingdom", null);
    expect(nigeria.d).toBe(1);
    expect(nigeria.c).toBe(uk.c);
    const grl = await colourOfName(in1950, "Greenland", "Denmark");
    const dk = await colourOfName(in1950, "Denmark", null);
    expect(grl.d).toBe(1);
    expect(grl.c).toBe(dk.c);
  });
});
