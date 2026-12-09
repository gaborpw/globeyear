// Tests for the cut file (data/cuts.geojson) and for cutting atoms along it: pieces of land the table can give to another holder before 1945.
import { readFileSync } from "node:fs";
import type { Feature, FeatureCollection, Geometry, Polygon } from "geojson";
import { neighbors } from "topojson-client";
import { topology } from "topojson-server";
import { describe, expect, test } from "vitest";
import { CUT_ATOM_ID, areaKm2, buildAtoms, isAtomId } from "../src/atoms.ts";
import type { Atom } from "../src/atoms.ts";
import { cutAtoms, loadCuts, withAdded } from "../src/cuts.ts";
import type { Cut } from "../src/cuts.ts";
import { loadPeriods } from "../src/periods.ts";
import type { Period } from "../src/periods.ts";
import { compileMap, prepare } from "../src/compile.ts";
import { hasSources, realAtoms, realCollections, realCuts, realGeo, realPeriods, splitCodes } from "../src/real.ts";
import { checkCoverage, worldAt } from "../src/world.ts";
import { FIRST_YEAR, lastFullYear } from "../src/years.ts";

const square = (x0: number, y0: number, x1: number, y1: number): Geometry => ({ type: "Polygon", coordinates: [[[x0, y0], [x0, y1], [x1, y1], [x1, y0], [x0, y0]]] });
const atomFeature = (id: string, g: Geometry): Feature => ({ type: "Feature", properties: { id, name: id.slice(3), parent: id.slice(3, 6) }, geometry: g });
// Two touching 10-degree squares: AAA from 0 to 10 east, BBB from 10 to 20 east, both from 0 to 10 north.
const geo: FeatureCollection = { type: "FeatureCollection", features: [atomFeature("A0:AAA", square(0, 0, 10, 10)), atomFeature("A0:BBB", square(10, 0, 20, 10))] };
const atoms: Atom[] = geo.features.map(f => ({ id: f.properties!.id, name: f.properties!.name, parent: f.properties!.parent, areaKm2: areaKm2(f.geometry) }));

const cutFeature = (over: Record<string, unknown> = {}, geometry: Geometry = square(-5, 5, 15, 20)) => ({
  type: "Feature",
  properties: { atom: "A0:AAA", piece: "north", name: "North Aland", source: "https://maps.example.org/1913/aland", licence: "public-domain", credit: "", note: "", ...over },
  geometry,
});
const file = (...features: unknown[]) => ({ type: "FeatureCollection", features });
const cut = (over: Record<string, unknown> = {}, geometry?: Geometry): Cut => loadCuts(file(cutFeature(over, geometry)))[0];

describe("atom ids", () => {
  test("a cut piece is its atom's id, a tilde and the piece's slug", () => {
    for (const id of ["A0:POL~posen", "A1:RUS:RU-SAK~south", "A0:CMR~neukamerun-2"]) expect(isAtomId(id) && CUT_ATOM_ID.test(id)).toBe(true);
    for (const id of ["A0:POL~", "A0:POL~Posen", "A0:POL~a~b", "~posen", "A0:POL~po_sen"]) expect(isAtomId(id)).toBe(false);
    expect(isAtomId("A0:POL")).toBe(true);
  });

  test("the periods loader accepts a cut piece", () => {
    const head = "polity,name,start,end,ruler,atoms,source,source_kind,note\n";
    expect(loadPeriods(head + "germany,German Empire,1880-01-01,1918-12-31,,A0:POL~posen,https://a.org,official,\n")[0].atoms).toEqual(["A0:POL~posen"]);
  });
});

describe("loadCuts", () => {
  test("reads a cut", () => {
    expect(cut()).toEqual({ id: "A0:AAA~north", atom: "A0:AAA", piece: "north", name: "North Aland", source: "https://maps.example.org/1913/aland", licence: "public-domain", credit: null, note: "", geometry: square(-5, 5, 15, 20) });
  });

  test("an empty file has no cuts", () => {
    expect(loadCuts(file())).toEqual([]);
  });

  test.each([
    ["a malformed atom id", { atom: "POL" }, /features\[0\]\.atom/],
    ["a cut of a cut piece", { atom: "A0:AAA~north" }, /features\[0\]\.atom/],
    ["a bad piece slug", { piece: "North" }, /features\[0\]\.piece/],
    ["no name", { name: "" }, /features\[0\]\.name/],
    ["a source that is not https", { source: "http://a.org" }, /features\[0\]\.source/],
    ["a Wikipedia source", { source: "https://en.wikipedia.org/wiki/Posen" }, /features\[0\]\.source/],
    ["a licence that is not allowed", { licence: "CC-BY-SA-4.0" }, /features\[0\]\.licence/],
    ["a GPL licence", { licence: "GPL-3.0" }, /features\[0\]\.licence/],
    ["CC BY without a credit line", { licence: "CC-BY-4.0", credit: "" }, /features\[0\]\.credit/],
  ])("refuses %s", (_n, over, msg) => {
    expect(() => loadCuts(file(cutFeature(over)))).toThrow(msg);
  });

  test("refuses a geometry that is not a polygon, or a ring that is not closed", () => {
    expect(() => loadCuts(file(cutFeature({}, { type: "LineString", coordinates: [[0, 0], [1, 1]] })))).toThrow(/features\[0\]\.geometry/);
    expect(() => loadCuts(file(cutFeature({}, { type: "Polygon", coordinates: [[[0, 0], [0, 1], [1, 1], [1, 0]]] })))).toThrow(/features\[0\]\.geometry/);
  });

  test("an empty ring is a geometry problem, not a crash", () => {
    expect(() => loadCuts(file(cutFeature({}, { type: "Polygon", coordinates: [[]] } as Geometry)))).toThrow(/features\[0\]\.geometry/);
  });

  test("a cut without a note has an empty one", () => {
    const f = cutFeature();
    delete (f.properties as Record<string, unknown>).note;
    expect(loadCuts(file(f))[0].note).toBe("");
    expect(() => loadCuts(file(cutFeature({ note: 3 })))).toThrow(/features\[0\]\.note/);
  });

  test("refuses one piece id twice", () => {
    expect(() => loadCuts(file(cutFeature(), cutFeature()))).toThrow(/A0:AAA~north.*twice/);
  });

  test("keeps a CC BY credit line", () => {
    expect(cut({ licence: "CC-BY-4.0", credit: "Cliopatria v0.2.2, Seshat Global History Databank, CC BY 4.0" }).credit).toMatch(/Cliopatria/);
  });
});

describe("cutAtoms", () => {
  test("with no cuts it returns the atoms and shapes as they are", async () => {
    const out = await cutAtoms(atoms, geo, []);
    expect(out.atoms).toBe(atoms);
    expect(out.geo).toBe(geo);
  });

  test("cuts an atom into its piece and the rest, which keeps the atom's id, and leaves other atoms alone", async () => {
    const out = await cutAtoms(atoms, geo, [cut()]);
    expect(out.atoms.map(a => a.id)).toEqual(["A0:AAA", "A0:AAA~north", "A0:BBB"]);
    expect(out.atoms[1]).toMatchObject({ name: "North Aland", parent: "AAA" });
    // The cut reaches into BBB too, but it names AAA, so BBB is whole: the same atom, with the point where the cut meets their border added.
    expect(out.atoms[2]).toEqual(atoms[1]);
    expect(out.geo.features[2].properties).toEqual(geo.features[1].properties);
    expect(out.geo.features[2].geometry).toEqual({ type: "Polygon", coordinates: [[[10, 0], [10, 5], [10, 10], [20, 10], [20, 0], [10, 0]]] });
    const [rest, north] = out.atoms;
    expect(rest.areaKm2 + north.areaKm2).toBeCloseTo(atoms[0].areaKm2, 0);
    expect(north.areaKm2).toBeGreaterThan(0.45 * atoms[0].areaKm2);
    expect(north.areaKm2).toBeLessThan(0.55 * atoms[0].areaKm2);
    // Each feature's area is the atom's recorded area.
    out.geo.features.forEach((f, i) => expect(areaKm2(f.geometry)).toBeCloseTo(out.atoms[i].areaKm2, 3));
  });

  test("the piece and the rest share their border exactly, so they are neighbours, and the piece still touches BBB", async () => {
    const out = await cutAtoms(atoms, geo, [cut()]);
    const ids = out.geo.features.map(f => String(f.properties?.id));
    const pairs = new Set<string>();
    neighbors(topology({ a: out.geo }).objects.a.geometries!).forEach((list, i) => list.forEach(j => pairs.add([ids[i], ids[j]].sort().join(" "))));
    expect([...pairs].sort()).toEqual(["A0:AAA A0:AAA~north", "A0:AAA A0:BBB", "A0:AAA~north A0:BBB"]);
  });

  test("when two touching atoms are both cut, every pair of shapes along their border still shares it", async () => {
    const cuts = loadCuts(file(cutFeature(), cutFeature({ atom: "A0:BBB", piece: "south", name: "South Bland" }, square(5, -5, 25, 3))));
    const out = await cutAtoms(atoms, geo, cuts);
    const ids = out.geo.features.map(f => String(f.properties?.id));
    const pairs = new Set<string>();
    neighbors(topology({ a: out.geo }).objects.a.geometries!).forEach((list, i) => list.forEach(j => pairs.add([ids[i], ids[j]].sort().join(" "))));
    expect([...pairs].sort()).toEqual(["A0:AAA A0:AAA~north", "A0:AAA A0:BBB", "A0:AAA A0:BBB~south", "A0:AAA~north A0:BBB", "A0:BBB A0:BBB~south"]);
  });

  test("a slanting cut that splits the atom's top edge is accepted, and the parts add up on the same boundary", async () => {
    // The knife runs from (-5,-5) to (5,15): it crosses AAA's west edge at (0,5) and its north edge at (2.5,10). A great circle along a
    // parallel bulges towards the pole, so measuring the split top edge against the unsplit one would differ by about 0.14% of the atom.
    const west: Geometry = { type: "Polygon", coordinates: [[[-5, -5], [-10, -5], [-10, 15], [5, 15], [-5, -5]]] };
    const out = await cutAtoms(atoms, geo, [cut({}, west)]);
    expect(out.atoms.map(a => a.id)).toEqual(["A0:AAA", "A0:AAA~north", "A0:BBB"]);
    const [rest, piece] = out.atoms;
    expect(piece.areaKm2).toBeGreaterThan(0.05 * atoms[0].areaKm2);
    expect(piece.areaKm2).toBeLessThan(0.2 * atoms[0].areaKm2);
    // Every shape's recorded area is its own shape's area, neighbours included.
    out.geo.features.forEach((f, i) => expect(areaKm2(f.geometry)).toBeCloseTo(out.atoms[i].areaKm2, 6));
    expect(rest.areaKm2 + piece.areaKm2).toBeGreaterThan(0.99 * atoms[0].areaKm2);
  });

  test("a neighbour that gets a new border point off a meridian has its area measured again", async () => {
    // A third square above AAA shares AAA's top edge, which the slanting knife splits at (2.5,10).
    const g3: FeatureCollection = { type: "FeatureCollection", features: [...geo.features, atomFeature("A0:CCC", square(0, 10, 10, 20))] };
    const a3: Atom[] = g3.features.map(f => ({ id: f.properties!.id, name: f.properties!.name, parent: f.properties!.parent, areaKm2: areaKm2(f.geometry) }));
    const knife: Geometry = { type: "Polygon", coordinates: [[[-5, -5], [-10, -5], [-10, 10], [2.5, 10], [-5, -5]]] };
    const out = await cutAtoms(a3, g3, [cut({}, knife)]);
    const ccc = out.atoms.find(a => a.id === "A0:CCC")!;
    const f = out.geo.features.find(x => x.properties?.id === "A0:CCC")!;
    expect(areaKm2(f.geometry)).toBeCloseTo(ccc.areaKm2, 6);
  });

  test("two cuts of one atom give two pieces and the rest", async () => {
    const cuts = loadCuts(file(cutFeature(), cutFeature({ piece: "south-east", name: "South-East Aland" }, square(7, -5, 15, 4))));
    const out = await cutAtoms(atoms, geo, cuts);
    expect(out.atoms.map(a => a.id)).toEqual(["A0:AAA", "A0:AAA~north", "A0:AAA~south-east", "A0:BBB"]);
    expect(out.atoms.slice(0, 3).reduce((s, a) => s + a.areaKm2, 0)).toBeCloseTo(atoms[0].areaKm2, 0);
  });

  test.each([
    ["names an atom that does not exist", [cutFeature({ atom: "A0:ZZZ" })], /A0:ZZZ~north: no atom A0:ZZZ/],
    ["misses its atom", [cutFeature({}, square(30, 30, 40, 40))], /A0:AAA~north: does not overlap A0:AAA/],
    ["covers its whole atom", [cutFeature({}, square(-1, -1, 11, 11))], /A0:AAA~north: covers all of A0:AAA/],
    ["overlaps another cut of the same atom", [cutFeature(), cutFeature({ piece: "east", name: "East" }, square(7, -5, 15, 8))], /A0:AAA~east.*A0:AAA~north.*overlap|A0:AAA~north.*A0:AAA~east.*overlap/],
  ])("refuses a cut that %s", async (_n, features, msg) => {
    await expect(cutAtoms(atoms, geo, loadCuts(file(...features)))).rejects.toThrow(msg);
  });

  test("the coverage gate asks for every piece: a row naming only the cut atom leaves its piece unclaimed", async () => {
    const out = await cutAtoms(atoms, geo, [cut()]);
    const P = (atomIds: string[]): Period => ({ polity: "a", name: "A", start: "1880-01-01", end: null, ruler: null, atoms: atomIds, source: "https://a.org", sourceKind: "official", note: "" });
    expect(checkCoverage([P(["A0:AAA", "A0:BBB"])], out.atoms, [], 1913, 1913)).toEqual([{ year: 1913, atom: "A0:AAA~north", kind: "unclaimed", polities: [] }]);
    expect(checkCoverage([P(["A0:AAA", "A0:AAA~north", "A0:BBB"])], out.atoms, [], 1913, 1913)).toEqual([]);
  });
});

describe("withAdded", () => {
  const ring = (g: Geometry) => (g as Polygon).coordinates[0];

  test("a point on an edge goes into it, between the edge's ends", () => {
    expect(ring(withAdded(square(0, 0, 10, 10) as Polygon, [[5, 10]]))).toEqual([[0, 0], [0, 10], [5, 10], [10, 10], [10, 0], [0, 0]]);
  });

  // A point 4e-8 degrees from a corner lies within the tolerance of both edges at that corner. Put into both, it made a spike out to the point
  // and back (corner, point, corner's neighbour, point), as at the mouth of the Laita between Finistere and Morbihan. It is that corner.
  test("a point within the edge tolerance of an edge's end is that end, so it is not put in and makes no spike", () => {
    expect(ring(withAdded(square(0, 0, 10, 10) as Polygon, [[4e-8, 10]]))).toEqual(ring(square(0, 0, 10, 10)));
    expect(ring(withAdded(square(0, 0, 10, 10) as Polygon, [[0, 10 - 4e-8], [5, 10]]))).toEqual([[0, 0], [0, 10], [5, 10], [10, 10], [10, 0], [0, 0]]);
  });
});

test("the real data/cuts.geojson loads", () => {
  const cuts = loadCuts(JSON.parse(readFileSync(new URL("../data/cuts.geojson", import.meta.url), "utf8")));
  expect(Array.isArray(cuts)).toBe(true);
});

describe.skipIf(!hasSources())("cutting a real atom", () => {
  // A test knife, not a historical line: everything of Lower Silesia west of 16 degrees east. It crosses the province's borders with Germany and
  // Czechia inside their edges, so both neighbours must get the new points, and the pieces must survive the lattice like any atom.
  test("Lower Silesia cut at 16 E: the parts add up, keep their neighbours, and compile on the lattice", async () => {
    // Built here without data/cuts.geojson, so the test cuts the atoms as the sources make them whatever the file holds.
    const { admin0, admin1 } = realCollections();
    const built = buildAtoms(admin0, admin1, splitCodes());
    const all = built.atoms;
    const near = new Set(["A0:CZE", "A0:SVK", "A1:RUS:RU-KGD"]);
    const keep = (id: string) => near.has(id) || id.startsWith("A1:DEU:") || id.startsWith("A1:POL:");
    const atoms = all.filter(a => keep(a.id));
    const geo: FeatureCollection = { type: "FeatureCollection", features: built.geo.features.filter(f => keep(String(f.properties?.id))) };
    const knife = loadCuts(file(cutFeature({ atom: "A1:POL:PL-DS", piece: "west", name: "West Lower Silesia" }, square(10, 45, 16, 60))));
    const out = await cutAtoms(atoms, geo, knife);
    const pol = all.find(a => a.id === "A1:POL:PL-DS")!;
    const parts = out.atoms.filter(a => a.id === "A1:POL:PL-DS" || a.id === "A1:POL:PL-DS~west");
    expect(parts).toHaveLength(2);
    expect(Math.abs(parts[0].areaKm2 + parts[1].areaKm2 - pol.areaKm2)).toBeLessThan(pol.areaKm2 * 1e-6);
    const ids = out.geo.features.map(f => String(f.properties?.id));
    const pairs = new Set<string>();
    neighbors(topology({ a: out.geo }).objects.a.geometries!).forEach((list, i) => list.forEach(j => pairs.add([ids[i], ids[j]].sort().join(" "))));
    expect(pairs.has("A1:POL:PL-DS A1:POL:PL-DS~west")).toBe(true);
    expect(pairs.has("A0:CZE A1:POL:PL-DS~west")).toBe(true); // the knife crosses the Czech border at 16 E
    expect(pairs.has("A0:CZE A1:POL:PL-DS")).toBe(true);
    expect([...pairs].some(p => p.includes("A1:POL:PL-DS~west") && p.includes("A1:DEU:"))).toBe(true); // and the German border, west of 16 E
    const P = (polity: string, atomIds: string[]): Period => ({ polity, name: polity, start: "1880-01-01", end: null, ruler: null, atoms: atomIds, source: "https://a.org", sourceKind: "official", note: "" });
    const periods = [P("west", ["A1:POL:PL-DS~west"]), P("rest", out.atoms.filter(a => a.id !== "A1:POL:PL-DS~west").map(a => a.id))];
    const layer = await prepare(out.geo, out.atoms, periods, [], 1913, 1913);
    const map = compileMap("m0123456789ab", 1913, layer);
    expect(map.groups.map(g => g.polity).sort()).toEqual(["rest", "west"]);
    expect(map.leftOut).toEqual([]);
  }, 120_000);
});

// Even-odd ray casting on the plane, which does not depend on the rings' winding (d3's geoContains does).
const inside = (g: Geometry, [x, y]: [number, number]): boolean => {
  const rings = g.type === "Polygon" ? g.coordinates : g.type === "MultiPolygon" ? g.coordinates.flat() : [];
  let odd = false;
  for (const r of rings) for (let i = 1; i < r.length; i++) {
    const [[x0, y0], [x1, y1]] = [r[i - 1], r[i]];
    if (y0 > y !== y1 > y && x < x0 + ((y - y0) * (x1 - x0)) / (y1 - y0)) odd = !odd;
  }
  return odd;
};

/** The places of `places` ([name, [lon, lat], atom or piece id]) that do not fall in the atom or piece named for them. */
function misplaced(places: Array<[string, [number, number], string]>): string[] {
  const shapes = new Map(realGeo().features.map(f => [String(f.properties?.id), f]));
  const wrong: string[] = [];
  for (const [name, at, id] of places) {
    const f = shapes.get(id);
    if (!f || !inside(f.geometry, at)) wrong.push(`${name} not in ${id}`);
  }
  return wrong;
}

describe.skipIf(!hasSources())("the real cuts", () => {
  test("every cut piece is an atom, named after an atom the sources make", () => {
    const ids = new Set(realAtoms().map(a => a.id));
    for (const c of realCuts()) {
      expect(ids.has(c.id)).toBe(true);
      expect(ids.has(c.atom)).toBe(true);
    }
  });

  test("Europe and the former USSR have the pieces their borders before 1945 need, at the sizes the lines give", () => {
    const area = new Map(realAtoms().map(a => [a.id, a.areaKm2]));
    // Lowest and highest km2 each piece may have: the line's own size, with room for the lattice-free measure of d3 on Natural Earth's land.
    const expected: Record<string, [number, number]> = {
      "A1:RUS:RU-SAK~south-sakhalin": [32000, 36000], // Karafuto, south of the 50th parallel
      "A1:RUS:RU-SAK~kuril-islands": [9500, 11500],
      "A1:RUS:RU-KYA~severnaya-zemlya": [35000, 38500],
      "A1:RUS:RU-ARK~franz-josef-land": [14500, 16500],
      "A1:RUS:RU-CHU~wrangel-island": [7000, 8000],
      "A1:UKR:UA-51~budjak": [12000, 13500],
      "A0:MDA~left-bank": [3000, 4200],
      "A1:GRC:GR-A~western-thrace": [8500, 10000],
      "A0:SVN~littoral": [4000, 5000],
      "A0:MNE~north-east": [3300, 4200],
      // 5b: Poland, Belarus and Lithuania.
      "A1:POL:PL-WP~kalisz-konin": [5400, 6000], // Russian before 1918, east of the 1815 line
      "A1:POL:PL-WP~pila-zlotow": [2100, 2400], // German from 1920, north of the Versailles line
      "A1:POL:PL-KP~dobrzyn-kuyavia": [5300, 5900], // Russian before 1918
      "A1:POL:PL-SL~east-upper-silesia": [3050, 3400], // Prussian until 1922, then Polish
      "A1:POL:PL-SL~west-upper-silesia": [1700, 1950], // Prussian, German after the 1922 partition
      "A1:POL:PL-PM~slupsk-bytow": [6200, 6850], // German west of the Polish Corridor
      "A1:POL:PL-PM~kwidzyn-sztum": [1850, 2100], // East Prussian after 1920
      "A1:POL:PL-PM~danzig": [1850, 2100], // the Free City of Danzig
      "A1:BLR:BY-MI~maladzyechna-nyasvizh": [11400, 12600], // Polish under the Treaty of Riga
      "A1:BLR:BY-VI~braslaw-hlybokaye": [10000, 11000], // Polish under the Treaty of Riga
      "A1:LTU:LT-VL~vilnius": [6250, 6900], // Polish-held, 1920 to 1939
      // 5c: the Finnish lines, North Schleswig, Bukovina and the Sanjak.
      "A1:RUS:RU-LEN~karelian-isthmus": [12300, 13700], // Finnish to 1940, north of the Tartu line (the old frontier)
      "A1:RUS:RU-KR~ladoga-karelia": [20500, 22800], // Finnish to 1940: Ladoga Karelia
      "A1:RUS:RU-MUR~petsamo": [10000, 11100], // Finnish 1920 to 1944, west of the Tartu line
      "A1:RUS:RU-MUR~salla": [5100, 5700], // Finnish to 1940: eastern Salla (Kuolajarvi)
      "A1:DNK:DK-83~north-schleswig": [3700, 4150], // Prussian and German 1864 to 1920, south of the Konge-Aa line
      "A1:ROU:RO-SV~bukovina": [5600, 6200], // Austrian until 1918
      "A1:SRB:RS-16~sanjak": [2800, 3150], // Ottoman until 1912, beyond the old Serbian frontier
      // 5d: Khiva and Bukhara, Russian protectorates 1873 to 1920 (the 1914 Atlas of Asiatic Russia), and the Pamirs.
      "A1:UZB:UZ-QR~khiva": [8500, 10000], // Khiva's left bank of the delta
      "A1:TKM:TM-D~khiva": [35500, 40500], // Khiva's oases; the desert to the south-west was Transcaspian
      "A1:TKM:TM-L~khiva": [8800, 10400], // Khiva's tip down to Darganata
      "A1:TKM:TM-L~bukhara": [22500, 26000], // Bukhara's Chardzhou and Kerki
      "A1:UZB:UZ-NW~bukhara": [16000, 18500], // Bukhara's Kermine and Nurata
      "A1:UZB:UZ-SA~bukhara": [5200, 6200], // Bukhara's Ziadin and the Nuratau
      "A1:TJK:TJ-GB~west-pamir": [19500, 23500], // Darvaz, Rushan, Shughnan; the eastern Pamirs were Russian
      // 5e: the Sudetenland (German from October 1938), with Hlucin and the Teschen area.
      "A0:CZE~sudetenland": [28800, 31200],
    };
    for (const [id, [lo, hi]] of Object.entries(expected)) {
      expect(area.get(id), id).toBeGreaterThanOrEqual(lo);
      expect(area.get(id), id).toBeLessThanOrEqual(hi);
    }
  });

  test("places fall in the pieces the old borders give them", () => {
    // Each place is a town the dated text or the line's description puts on that side: [lon, lat] and the atom or piece that must hold it.
    const places: Array<[string, [number, number], string]> = [
      ["Poznan", [16.925, 52.408], "A1:POL:PL-WP"], // Prussian before 1918, Polish from 1919
      ["Gniezno", [17.583, 52.535], "A1:POL:PL-WP"],
      ["Kalisz", [18.091, 51.761], "A1:POL:PL-WP~kalisz-konin"], // Russian: the 1815 line leaves Kalisz a semicircle west of the Prosna
      ["Konin", [18.251, 52.223], "A1:POL:PL-WP~kalisz-konin"],
      ["Slupca", [17.872, 52.287], "A1:POL:PL-WP~kalisz-konin"],
      ["Pila", [16.738, 53.151], "A1:POL:PL-WP~pila-zlotow"], // Schneidemuhl, German after Versailles
      ["Zlotow", [17.041, 53.363], "A1:POL:PL-WP~pila-zlotow"],
      ["Chodziez", [16.920, 52.995], "A1:POL:PL-WP"],
      ["Torun", [18.598, 53.014], "A1:POL:PL-KP"],
      ["Bydgoszcz", [18.008, 53.123], "A1:POL:PL-KP"],
      ["Wloclawek", [19.068, 52.648], "A1:POL:PL-KP~dobrzyn-kuyavia"],
      ["Sluzewo", [18.655, 52.859], "A1:POL:PL-KP~dobrzyn-kuyavia"], // the 1815 text leaves it to the Duchy of Warsaw
      ["Katowice", [19.022, 50.260], "A1:POL:PL-SL~east-upper-silesia"],
      ["Rybnik", [18.542, 50.097], "A1:POL:PL-SL~east-upper-silesia"],
      ["Gliwice", [18.677, 50.298], "A1:POL:PL-SL~west-upper-silesia"],
      ["Bytom", [18.933, 50.348], "A1:POL:PL-SL~west-upper-silesia"],
      ["Czestochowa", [19.124, 50.796], "A1:POL:PL-SL"], // Russian before 1915
      ["Sosnowiec", [19.104, 50.287], "A1:POL:PL-SL"],
      ["Gdansk", [18.649, 54.352], "A1:POL:PL-PM~danzig"],
      ["Sopot", [18.560, 54.442], "A1:POL:PL-PM~danzig"],
      ["Gdynia", [18.532, 54.519], "A1:POL:PL-PM"],
      ["Tczew", [18.778, 54.092], "A1:POL:PL-PM"],
      ["Slupsk", [17.029, 54.464], "A1:POL:PL-PM~slupsk-bytow"],
      ["Bytow", [17.492, 54.171], "A1:POL:PL-PM~slupsk-bytow"],
      ["Chojnice", [17.557, 53.696], "A1:POL:PL-PM"],
      ["Kwidzyn", [18.931, 53.725], "A1:POL:PL-PM~kwidzyn-sztum"],
      ["Malbork", [19.027, 54.036], "A1:POL:PL-PM~kwidzyn-sztum"],
      ["Maladzyechna", [26.854, 54.317], "A1:BLR:BY-MI~maladzyechna-nyasvizh"], // Polish under the Treaty of Riga
      ["Rakaw", [27.056, 53.967], "A1:BLR:BY-MI~maladzyechna-nyasvizh"], // Riga: the town of Rakow to Poland
      ["Slutsk", [27.542, 53.015], "A1:BLR:BY-MI"],
      ["Hlybokaye", [27.691, 55.139], "A1:BLR:BY-VI~braslaw-hlybokaye"],
      ["Braslaw", [27.057, 55.644], "A1:BLR:BY-VI~braslaw-hlybokaye"],
      ["Polatsk", [28.786, 55.488], "A1:BLR:BY-VI"],
      ["Vilnius", [25.280, 54.689], "A1:LTU:LT-VL~vilnius"], // Polish-held from 1920 to 1939
      ["Trakai", [24.934, 54.638], "A1:LTU:LT-VL~vilnius"],
      ["Ukmerge", [24.750, 55.250], "A1:LTU:LT-VL"],
      ["Sirvintos", [24.954, 55.044], "A1:LTU:LT-VL"],
      ["Vyborg", [28.753, 60.708], "A1:RUS:RU-LEN~karelian-isthmus"], // ceded by Finland in 1940 (FRUS 1940 vol. I p. 315)
      ["Priozersk", [30.139, 61.040], "A1:RUS:RU-LEN~karelian-isthmus"], // Kexholm, the same
      ["Toksovo", [30.517, 60.153], "A1:RUS:RU-LEN"],
      ["Sortavala", [30.710, 61.712], "A1:RUS:RU-KR~ladoga-karelia"], // the same
      ["Suoyarvi", [32.373, 62.088], "A1:RUS:RU-KR~ladoga-karelia"], // the same
      ["Reboly", [30.809, 63.830], "A1:RUS:RU-KR"], // Repola, left to Russia by the Treaty of Tartu (Art. 10)
      ["Olonets", [32.973, 60.981], "A1:RUS:RU-KR"],
      ["Pechenga", [31.170, 69.526], "A1:RUS:RU-MUR~petsamo"], // Petsamo, Finnish 1920 to 1944
      ["Nikel", [30.222, 69.413], "A1:RUS:RU-MUR~petsamo"],
      ["Murmansk", [33.099, 68.968], "A1:RUS:RU-MUR"],
      ["Alakurtti", [30.349, 66.967], "A1:RUS:RU-MUR~salla"], // in Kuolajarvi, ceded in 1940
      ["Kandalaksha", [32.413, 67.151], "A1:RUS:RU-MUR"],
      ["Haderslev", [9.488, 55.249], "A1:DNK:DK-83~north-schleswig"], // German 1864 to 1920
      ["Tonder", [8.867, 54.933], "A1:DNK:DK-83~north-schleswig"],
      ["Kolding", [9.472, 55.490], "A1:DNK:DK-83"],
      ["Ribe", [8.770, 55.331], "A1:DNK:DK-83"], // Danish: the 1864 line runs south of the parish of Ribe
      ["Suceava", [26.250, 47.633], "A1:ROU:RO-SV~bukovina"], // Austrian Suczawa
      ["Radauti", [25.917, 47.850], "A1:ROU:RO-SV~bukovina"],
      ["Falticeni", [26.300, 47.450], "A1:ROU:RO-SV"], // Moldavian, Romanian throughout
      ["Priboj", [19.525, 43.583], "A1:SRB:RS-16~sanjak"], // an Austro-Hungarian garrison in the Sanjak from 1879
      ["Prijepolje", [19.649, 43.390], "A1:SRB:RS-16~sanjak"], // the same
      ["Uzice", [19.849, 43.859], "A1:SRB:RS-16"],
      ["Khiva", [60.356, 41.391], "A1:UZB:UZ-XO"], // Khorezm province is all Khivan, so it is not cut
      ["Kungrad", [58.9, 43.07], "A1:UZB:UZ-QR~khiva"], // left bank, Khivan
      ["Khojeyli", [59.452, 42.405], "A1:UZB:UZ-QR~khiva"],
      ["Nukus", [59.615, 42.47], "A1:UZB:UZ-QR"], // right bank, Russian from 1873
      ["Chimbay", [59.771, 42.931], "A1:UZB:UZ-QR"],
      ["Dashoguz", [59.965, 41.84], "A1:TKM:TM-D~khiva"],
      ["Kunya-Urgench", [59.167, 42.317], "A1:TKM:TM-D~khiva"],
      ["Turkmenabat", [63.58, 39.11], "A1:TKM:TM-L~bukhara"], // Chardzhou, on Bukhara's left-bank strip
      ["Kerki", [65.2, 37.825], "A1:TKM:TM-L~bukhara"],
      ["Navoiy", [65.355, 40.11], "A1:UZB:UZ-NW~bukhara"], // by Kermine
      ["Nurata", [65.69, 40.56], "A1:UZB:UZ-NW~bukhara"],
      ["Zarafshon", [64.202, 41.582], "A1:UZB:UZ-NW"], // the Kyzylkum, Syr-Darya oblast
      ["Samarkand", [66.945, 39.67], "A1:UZB:UZ-SA"], // Russian from 1868
      ["Bukhara", [64.43, 39.78], "A1:UZB:UZ-BU"], // the province is Bukharan but for about 2,500 km2, so it is not cut
      ["Khorugh", [71.548, 37.488], "A1:TJK:TJ-GB~west-pamir"], // Shughnan
      ["Murghab", [73.97, 38.17], "A1:TJK:TJ-GB"], // the Russian Pamir post
      ["Liberec", [15.057, 50.767], "A0:CZE~sudetenland"],
      ["Karlovy Vary", [12.871, 50.231], "A0:CZE~sudetenland"],
      ["Usti nad Labem", [14.035, 50.661], "A0:CZE~sudetenland"],
      ["Opava", [17.904, 49.938], "A0:CZE~sudetenland"],
      ["Znojmo", [16.049, 48.856], "A0:CZE~sudetenland"],
      ["Sumperk", [16.971, 49.965], "A0:CZE~sudetenland"],
      ["Karvina", [18.540, 49.856], "A0:CZE~sudetenland"], // the Teschen area: Polish 1938-39, German after
      ["Prague", [14.423, 50.087], "A0:CZE"],
      ["Plzen", [13.378, 49.747], "A0:CZE"], // left to the Czechs by the Munich line
      ["Brno", [16.608, 49.195], "A0:CZE"],
      ["Olomouc", [17.251, 49.594], "A0:CZE"],
      ["Jihlava", [15.591, 49.396], "A0:CZE"],
      ["Ceske Budejovice", [14.474, 48.975], "A0:CZE"],
      ["Frydek-Mistek", [18.355, 49.684], "A0:CZE"],
    ];
    expect(misplaced(places)).toEqual([]);
  });

  test("Africa and the Middle East have the pieces their borders before 1945 need, at the sizes the lines give", () => {
    const area = new Map(realAtoms().map(a => [a.id, a.areaKm2]));
    const expected: Record<string, [number, number]> = {
      "A0:TUR~kars": [16800, 18500], // Kars oblast (Kars, Ardahan, Kagizman, Olti), Russian 1878 to 1918
      "A0:TUR~artvin": [4400, 4900], // the Artvin district of Batum oblast, Russian 1878 to 1918
      "A0:TUR~surmalu": [3200, 3600], // Surmalu (Igdir), Russian from 1828 to 1918
      "A0:TUR~hatay": [4300, 4800], // the Sanjak of Alexandretta, in French-mandated Syria until 1939
      "A0:SOM~jubaland": [85000, 93500], // west of the Juba, British until 1925 (about 36,000 square miles)
      "A0:EGY~halaib": [17200, 19000], // north of 22 N, under Sudan's administration from 1902
      "A1:MAR:MA-14~saguia-el-hamra": [33300, 36800], // Spanish Sahara south of 27 40 N
      "A1:MAR:MA-15~tarfaya": [5500, 6150], // the Spanish southern zone of Morocco north of 27 40 N, coastal part
    };
    for (const [id, [lo, hi]] of Object.entries(expected)) {
      expect(area.get(id), id).toBeGreaterThanOrEqual(lo);
      expect(area.get(id), id).toBeLessThanOrEqual(hi);
    }
  });

  test("places in Africa and the Middle East fall in the pieces the old borders give them", () => {
    const places: Array<[string, [number, number], string]> = [
      // Berlin 1878 Art. LVIII and the 1880 Final Act, as CIA map 11806 draws the line.
      ["Oltu", [41.987, 40.539], "A0:TUR~kars"], // the treaty leaves Olti to Russia
      ["Olur", [42.131, 40.822], "A0:TUR~kars"],
      ["Senkaya", [42.343, 40.557], "A0:TUR~kars"],
      ["Unlukaya", [41.973, 40.445], "A0:TUR~kars"], // old Narman: the line runs south of Nariman
      ["Gozebasi", [42.293, 40.396], "A0:TUR~kars"], // Bardiz, left to Russia
      ["Yenikoy", [42.299, 40.312], "A0:TUR~kars"], // Jonikioy, left to Russia
      ["Camyazi", [42.395, 40.223], "A0:TUR~kars"], // Upper Medjingert, Russian under the 1880 Final Act
      ["Inkaya", [42.367, 40.194], "A0:TUR"], // Lower Medjingert, Turkish under the same act
      ["Kars", [43.098, 40.601], "A0:TUR~kars"],
      ["Ardahan", [42.702, 41.109], "A0:TUR~kars"],
      ["Sarikamis", [42.587, 40.328], "A0:TUR~kars"],
      ["Kagizman", [43.134, 40.157], "A0:TUR~kars"],
      ["Artvin", [41.822, 41.182], "A0:TUR~artvin"],
      ["Borcka", [41.666, 41.358], "A0:TUR~artvin"],
      ["Ardanuc", [42.069, 41.12], "A0:TUR~artvin"],
      ["Savsat", [42.355, 41.253], "A0:TUR~artvin"],
      ["Igdir", [44.045, 39.924], "A0:TUR~surmalu"],
      ["Aralik", [44.519, 39.873], "A0:TUR~surmalu"],
      ["Hopa", [41.42, 41.39], "A0:TUR"], // Lazistan, Ottoman throughout
      ["Arhavi", [41.305, 41.351], "A0:TUR"],
      ["Yusufeli", [41.537, 40.82], "A0:TUR"],
      ["Tortum", [41.541, 40.289], "A0:TUR"],
      ["Horasan", [42.164, 40.039], "A0:TUR"],
      ["Erzurum", [41.277, 39.909], "A0:TUR"],
      ["Eleskirt", [42.676, 39.798], "A0:TUR"],
      ["Dogubayazit", [44.084, 39.547], "A0:TUR"],
      // Ankara agreement 1921 Art. VIII: from the gulf just south of Payas towards Meidan-Ekbes.
      ["Iskenderun", [36.173, 36.587], "A0:TUR~hatay"],
      ["Antakya", [36.157, 36.207], "A0:TUR~hatay"],
      ["Kirikhan", [36.358, 36.499], "A0:TUR~hatay"],
      ["Reyhanli", [36.567, 36.268], "A0:TUR~hatay"],
      ["Samandag", [35.976, 36.08], "A0:TUR~hatay"],
      ["Payas", [36.214, 36.756], "A0:TUR"],
      ["Dortyol", [36.23, 36.839], "A0:TUR"],
      ["Islahiye", [36.631, 37.025], "A0:TUR"],
      // The 1891 protocol: the thalweg of the Juba, Kismayu on the right bank remaining British.
      ["Kismayo", [42.545, -0.358], "A0:SOM~jubaland"],
      ["Afmadow", [42.073, 0.513], "A0:SOM~jubaland"],
      ["Garbahaarrey", [42.22, 3.33], "A0:SOM~jubaland"],
      ["Beled Hawo", [41.873, 3.928], "A0:SOM~jubaland"],
      ["Luuq", [42.544, 3.802], "A0:SOM"], // Lugh, Italian, on the left bank
      ["Jamaame", [42.746, 0.069], "A0:SOM"],
      ["Jilib", [42.786, 0.489], "A0:SOM"],
      ["Mogadishu", [45.343, 2.041], "A0:SOM"],
      // The administrative boundary of 1902.
      ["Halaib", [36.646, 22.218], "A0:EGY~halaib"],
      ["Abu Ramad", [36.4, 22.36], "A0:EGY~halaib"],
      ["Shalatin", [35.592, 23.13], "A0:EGY"],
      // 27 40 N, the line of the 1904 and 1912 Franco-Spanish conventions.
      ["Smara", [-11.657, 26.739], "A1:MAR:MA-14~saguia-el-hamra"],
      ["Tan-Tan", [-11.102, 28.438], "A1:MAR:MA-14"],
      ["Guelmim", [-10.057, 28.987], "A1:MAR:MA-14"],
      ["Tarfaya", [-12.926, 27.939], "A1:MAR:MA-15~tarfaya"], // Cape Juby, Spanish from 1916
      ["Laayoune", [-13.203, 27.154], "A1:MAR:MA-15"],
    ];
    expect(misplaced(places)).toEqual([]);
  });

  test("Asia, the Americas and Oceania have the pieces their borders before 1945 need, at the sizes the lines give", () => {
    const area = new Map(realAtoms().map(a => [a.id, a.areaKm2]));
    const expected: Record<string, [number, number]> = {
      "A0:MMR~upper-burma": [440000, 485000], // the Kingdom of Burma, Shan and Karenni north of the 1853 Pegu frontier, British from 1885
      "A0:LAO~luang-prabang-right-bank": [17500, 19300], // Mekong right bank opposite Luang Prabang, Siamese until 1904 and in 1941 to 1946
      "A0:LAO~bassac-right-bank": [5700, 6400], // Mekong right bank of Bassac (Champassak), the same
      "A0:USA~hawaii": [16000, 17700], // the Hawaiian Islands, annexed in 1898
      "A0:PNG~german-new-guinea": [228000, 252000], // north of the 1885 line: Kaiser-Wilhelmsland, the Bismarcks, Bougainville and Buka
      "A0:SLB~northern-solomons": [7000, 7800], // German until the 1899 convention: Choiseul, Isabel, the Shortlands, Ontong Java
      "A0:BRA~acre-north": [115000, 128000], // between the 1867 oblique line and 10 20 S, occupied by Brazil in 1903 (Rio Branco's hasty 1903 estimate: 142,900)
      "A0:BRA~acre-south": [21000, 23500], // south of 10 20 S, Brazilian by the Treaty of Petropolis (1903 estimate from the maps of the day: 48,108)
      "A0:COL~leticia": [9200, 10200], // the Leticia trapezium, Peruvian until 1930 and in 1932, under the League's commission in 1933
      "A0:ECU~el-oro": [5900, 6550], // the province of El Oro, occupied by Peru from July 1941 to February 1942
    };
    for (const [id, [lo, hi]] of Object.entries(expected)) {
      expect(area.get(id), id).toBeGreaterThanOrEqual(lo);
      expect(area.get(id), id).toBeLessThanOrEqual(hi);
    }
  });

  test("places in Asia, the Americas and Oceania fall in the pieces the old borders give them", () => {
    const places: Array<[string, [number, number], string]> = [
      // British Burma Gazetteer (1880): the frontier turns east at the Ever-visible Peak in 19 30 N; Thayetmyo is 11 miles south of it.
      ["Mandalay", [96.083, 21.975], "A0:MMR~upper-burma"],
      ["Magway", [94.93, 20.15], "A0:MMR~upper-burma"],
      ["Taungdwingyi", [95.55, 20.0], "A0:MMR~upper-burma"],
      ["Pyinmana", [96.21, 19.74], "A0:MMR~upper-burma"],
      ["Taunggyi", [97.04, 20.78], "A0:MMR~upper-burma"],
      ["Loikaw", [97.21, 19.67], "A0:MMR~upper-burma"], // Karenni, outside British Burma until 1892
      ["Myitkyina", [97.4, 25.38], "A0:MMR~upper-burma"],
      ["Thayetmyo", [95.18, 19.32], "A0:MMR"],
      ["Allanmyo", [95.22, 19.37], "A0:MMR"],
      ["Taungoo", [96.43, 18.94], "A0:MMR"],
      ["Pyay", [95.22, 18.82], "A0:MMR"], // Prome
      ["Sittwe", [92.9, 20.15], "A0:MMR"], // Akyab: Arakan, British from 1826
      ["Yangon", [96.16, 16.8], "A0:MMR"],
      ["Hpa-an", [97.63, 16.89], "A0:MMR"],
      // IBS 20: the 1904 convention ceded the Mekong's right bank opposite Luang Prabang and of Bassac; the 1941 convention returned it.
      ["Sainyabuli", [101.71, 19.25], "A0:LAO~luang-prabang-right-bank"],
      ["Hongsa", [101.32, 19.71], "A0:LAO~luang-prabang-right-bank"],
      ["Luang Prabang airport", [102.161, 19.897], "A0:LAO"], // the town itself sits on the river
      ["Vientiane", [102.6, 17.97], "A0:LAO"],
      ["Champasak", [105.873, 14.882], "A0:LAO~bassac-right-bank"],
      ["Wat Phou", [105.822, 14.848], "A0:LAO~bassac-right-bank"],
      ["Paksong", [106.23, 15.18], "A0:LAO"],
      ["Attapeu", [106.83, 14.8], "A0:LAO"],
      ["Honolulu", [-157.858, 21.307], "A0:USA~hawaii"],
      ["Hilo", [-155.09, 19.72], "A0:USA~hawaii"],
      ["San Francisco", [-122.42, 37.77], "A0:USA"],
      ["Anchorage", [-149.9, 61.22], "A0:USA"],
      // The 1885 arrangement: the 8th parallel from Mitre Rock to 147 E, then to 6 S 144 E, then to 5 S 141 E.
      ["Madang", [145.79, -5.22], "A0:PNG~german-new-guinea"],
      ["Lae", [147.0, -6.73], "A0:PNG~german-new-guinea"],
      ["Goroka", [145.39, -6.08], "A0:PNG~german-new-guinea"],
      ["Mount Hagen", [144.23, -5.86], "A0:PNG~german-new-guinea"],
      ["Wewak", [143.63, -3.55], "A0:PNG~german-new-guinea"],
      ["Rabaul", [152.17, -4.2], "A0:PNG~german-new-guinea"],
      ["Lorengau", [147.27, -2.03], "A0:PNG~german-new-guinea"],
      ["Arawa", [155.57, -6.23], "A0:PNG~german-new-guinea"], // Bougainville stayed German in 1899
      ["Port Moresby", [147.18, -9.44], "A0:PNG"],
      ["Popondetta", [148.24, -8.77], "A0:PNG"],
      ["Mendi", [143.65, -6.15], "A0:PNG"],
      ["Kikori", [144.25, -7.42], "A0:PNG"],
      // The 1886 declaration's sea line through the Solomons; the 1899 convention gave the German islands east of Bougainville to Britain.
      ["Choiseul", [157.0, -7.0], "A0:SLB~northern-solomons"],
      ["Santa Isabel", [159.2, -8.0], "A0:SLB~northern-solomons"],
      ["Shortland Island", [155.85, -7.05], "A0:SLB~northern-solomons"],
      ["Guadalcanal", [160.0, -9.6], "A0:SLB"],
      ["New Georgia", [157.5, -8.25], "A0:SLB"],
      ["Malaita", [160.9, -9.0], "A0:SLB"],
      // The 1867 treaty's oblique line from the Beni-Mamore confluence to the source of the Javari, and the parallel of 10 20 S.
      ["Rio Branco", [-67.81, -9.97], "A0:BRA~acre-north"],
      ["Cruzeiro do Sul", [-72.67, -7.63], "A0:BRA~acre-north"],
      ["Senador Guiomard", [-67.74, -10.15], "A0:BRA~acre-north"],
      ["Xapuri", [-68.5, -10.65], "A0:BRA~acre-south"],
      ["Brasileia", [-68.75, -11.0], "A0:BRA~acre-south"],
      ["Assis Brasil", [-69.57, -10.94], "A0:BRA~acre-south"],
      ["Boca do Acre", [-67.4, -8.75], "A0:BRA"],
      ["Labrea", [-64.8, -7.26], "A0:BRA"],
      ["Porto Velho", [-63.9, -8.76], "A0:BRA"],
      // The 1922 treaty: the Putumayo to the Yaguas, a straight line to the mouth of the Atacuari, the Amazon.
      ["Leticia", [-69.975, -4.19], "A0:COL~leticia"], // the town's west side: Natural Earth's Brazil line runs through it
      ["Puerto Narino", [-70.36, -3.77], "A0:COL~leticia"],
      ["La Pedrera", [-69.58, -1.32], "A0:COL"],
      // IBS 172: Peru occupied almost all the province of El Oro.
      ["Machala", [-79.96, -3.26], "A0:ECU~el-oro"],
      ["Santa Rosa", [-79.96, -3.45], "A0:ECU~el-oro"],
      ["Zaruma", [-79.61, -3.69], "A0:ECU~el-oro"],
      ["Loja", [-79.2, -4.0], "A0:ECU"],
      ["Cuenca", [-79.0, -2.9], "A0:ECU"],
      ["Guayaquil", [-79.95, -2.15], "A0:ECU"],
    ];
    expect(misplaced(places)).toEqual([]);
  });

  test("the front of 31 December 1941 cuts eight provinces, at the sizes the maps give", () => {
    const area = new Map(realAtoms().map(a => [a.id, a.areaKm2]));
    const expected: Record<string, [number, number]> = {
      // Moscow to Stalingrad (CMH Pub 30-12-1), Map 10: the front of 6 January 1942 round Leningrad and on the Volkhov
      "A1:RUS:RU-LEN~south-west-1941": [20500, 25000],
      "A1:RUS:RU-NGR~west-1941": [20500, 25000],
      // Map 7: the front of 1 January 1942 west and south of Moscow
      "A1:RUS:RU-TVE~south-west-1941": [27000, 32500],
      "A1:RUS:RU-MOW~west-1941": [5800, 7100],
      "A1:RUS:RU-KLU~east-1941": [8800, 10800],
      "A1:RUS:RU-ORL~east-1941": [8400, 10300],
      // Map 11: the front of 16 January 1942 on the Donets
      "A1:UKR:UA-63~east-1941": [8000, 10200],
      // Map 8: the front of 5 January 1942 at the Parpach isthmus
      "A1:RUS:UA-43~kerch-1941": [3300, 4300],
    };
    for (const [id, [lo, hi]] of Object.entries(expected)) {
      expect(area.get(id), id).toBeGreaterThanOrEqual(lo);
      expect(area.get(id), id).toBeLessThanOrEqual(hi);
    }
  });

  test("places fall on the side of the 1941 front that held them on 31 December 1941", () => {
    const places: Array<[string, [number, number], string]> = [
      ["Gatchina", [30.128, 59.576], "A1:RUS:RU-LEN~south-west-1941"],
      ["Tosno", [30.878, 59.54], "A1:RUS:RU-LEN~south-west-1941"],
      ["Luga", [29.848, 58.739], "A1:RUS:RU-LEN~south-west-1941"],
      ["Kingisepp", [28.614, 59.376], "A1:RUS:RU-LEN~south-west-1941"],
      ["Tikhvin", [33.526, 59.639], "A1:RUS:RU-LEN"],
      ["Volkhov", [32.34, 59.923], "A1:RUS:RU-LEN"],
      ["Novgorod", [31.271, 58.521], "A1:RUS:RU-NGR~west-1941"],
      ["Staraya Russa", [31.36, 57.996], "A1:RUS:RU-NGR~west-1941"],
      ["Demyansk", [32.466, 57.645], "A1:RUS:RU-NGR~west-1941"],
      ["Malaya Vishera", [32.24, 58.85], "A1:RUS:RU-NGR"],
      ["Borovichi", [33.92, 58.39], "A1:RUS:RU-NGR"],
      ["Rzhev", [34.329, 56.263], "A1:RUS:RU-TVE~south-west-1941"],
      ["Zubtsov", [34.58, 56.18], "A1:RUS:RU-TVE~south-west-1941"],
      ["Toropets", [31.639, 56.5], "A1:RUS:RU-TVE~south-west-1941"],
      ["Tver", [35.901, 56.858], "A1:RUS:RU-TVE"],
      ["Torzhok", [34.962, 57.044], "A1:RUS:RU-TVE"],
      ["Mozhaysk", [36.027, 55.502], "A1:RUS:RU-MOW~west-1941"],
      ["Vereya", [36.18, 55.34], "A1:RUS:RU-MOW~west-1941"],
      ["Kubinka", [36.7, 55.58], "A1:RUS:RU-MOW"],
      ["Klin", [36.729, 56.332], "A1:RUS:RU-MOW"],
      ["Kaluga", [36.27, 54.531], "A1:RUS:RU-KLU~east-1941"],
      ["Kozelsk", [35.771, 54.037], "A1:RUS:RU-KLU~east-1941"],
      ["Tarusa", [37.172, 54.725], "A1:RUS:RU-KLU~east-1941"],
      ["Yukhnov", [35.232, 54.744], "A1:RUS:RU-KLU"],
      ["Medyn", [35.859, 54.969], "A1:RUS:RU-KLU"],
      ["Kirov", [34.3, 54.08], "A1:RUS:RU-KLU"],
      ["Novosil", [37.04, 52.973], "A1:RUS:RU-ORL~east-1941"],
      ["Livny", [37.6, 52.424], "A1:RUS:RU-ORL~east-1941"],
      ["Orel", [36.079, 52.969], "A1:RUS:RU-ORL"],
      ["Bolkhov", [36.0, 53.44], "A1:RUS:RU-ORL"], // Mtsensk lies on the line
      ["Kupiansk", [37.6, 49.72], "A1:UKR:UA-63~east-1941"],
      ["Borova", [37.62, 49.38], "A1:UKR:UA-63~east-1941"],
      ["Kharkiv", [36.255, 49.982], "A1:UKR:UA-63"],
      ["Chuhuiv", [36.69, 49.84], "A1:UKR:UA-63"],
      ["Balakliya", [36.844, 49.456], "A1:UKR:UA-63"],
      ["Kerch", [36.475, 45.357], "A1:RUS:UA-43~kerch-1941"],
      ["Feodosiya", [35.382, 45.032], "A1:RUS:UA-43~kerch-1941"],
      ["Lenine", [35.78, 45.29], "A1:RUS:UA-43~kerch-1941"],
      ["Simferopol", [34.111, 44.957], "A1:RUS:UA-43"],
      ["Dzhankoi", [34.39, 45.71], "A1:RUS:UA-43"],
    ];
    expect(misplaced(places)).toEqual([]);
  });

  test("from 1945 every piece has the holder of the rest of its atom, so the modern maps keep their land", () => {
    const periods = realPeriods();
    const cuts = realCuts();
    expect(cuts.length).toBeGreaterThan(0);
    const wrong: string[] = [];
    for (let year = FIRST_YEAR; year <= lastFullYear(); year++) {
      const world = worldAt(periods, `${year}-12-31`);
      for (const c of cuts) {
        const [piece, rest] = [world.get(c.id), world.get(c.atom)];
        // A piece or a rest with no holder is a fault of its own, not a match of two missing holders.
        if (!piece || !rest) wrong.push(`${year} ${c.id} ${piece ? "" : "piece"}${!piece && !rest ? " and " : ""}${rest ? "" : "rest"} unheld`);
        else if (piece.polity !== rest.polity || piece.ruler !== rest.ruler || piece.name !== rest.name) wrong.push(`${year} ${c.id}`);
      }
    }
    expect(wrong.slice(0, 10)).toEqual([]);
  });
});
