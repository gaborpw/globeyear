// Tests for the OpenHistoricalMap reader (src/ohm.ts): which country boundaries were live on a 31 December, and which of their lines are land
// borders a cut can be drafted from. Fixtures are made by hand in the shape Overpass answers; no test reaches the network.
import { describe, expect, test } from "vitest";
import { COUNTRY_TAGS_QUERY, canonicalLicence, landBorders, overpassElements, liveOn, overpassQueries, parseBorderArgs, parseOhmDate, usableLicence } from "../src/ohm.ts";
import type { OhmRelation } from "../src/ohm.ts";

describe("dates", () => {
  test.each([
    ["1918-11-11", { day: "1918-11-11", precision: "day" }],
    ["1918-11", { day: "1918-11-01", precision: "month" }],
    ["1918", { day: "1918-01-01", precision: "year" }],
    ["~1918", { day: "1918-01-01", precision: "year" }],
    ["1918-11-11~", { day: "1918-11-11", precision: "day" }],
    ["0800", { day: "0800-01-01", precision: "year" }],
  ])("reads %s", (s, want) => {
    expect(parseOhmDate(s)).toEqual(want);
  });

  test.each(["", "spring 1918", "1918-13-01", "1918-02-30", "-0044"])("refuses %j", s => {
    expect(parseOhmDate(s)).toBeNull();
  });

  test("a boundary is live on a day from its start, up to the day before its end", () => {
    expect(liveOn({ start_date: "1918-11-11", end_date: "1939-09-01" }, "1918-12-31")).toEqual({ live: true, uncertain: false });
    expect(liveOn({ start_date: "1918-11-11", end_date: "1939-09-01" }, "1939-12-31")).toEqual({ live: false, uncertain: false });
    expect(liveOn({ start_date: "1919-01-01" }, "1918-12-31")).toEqual({ live: false, uncertain: false });
    expect(liveOn({ start_date: "1880-01-01" }, "1913-12-31")).toEqual({ live: true, uncertain: false });
  });

  test("a year or month date in the same year as the day is uncertain", () => {
    expect(liveOn({ start_date: "1918" }, "1918-12-31")).toEqual({ live: true, uncertain: true });
    // An end given as December 1918 is read as its first day, so the boundary is not live on the 31st, but that is uncertain.
    expect(liveOn({ start_date: "1900", end_date: "1918-12" }, "1918-12-31")).toEqual({ live: false, uncertain: true });
    expect(liveOn({ start_date: "1900", end_date: "1919" }, "1918-12-31")).toEqual({ live: true, uncertain: false });
  });

  test("a boundary with no readable start is not live", () => {
    expect(liveOn({}, "1913-12-31")).toEqual({ live: false, uncertain: false });
    expect(liveOn({ start_date: "c. 1900" }, "1913-12-31")).toEqual({ live: false, uncertain: false });
  });
});

test("canonicalLicence reads each tag once, for both whether it is usable and what a line says", () => {
  expect(canonicalLicence(undefined)).toBe("CC0-1.0");
  expect(canonicalLicence("CC0")).toBe("CC0-1.0");
  expect(canonicalLicence("public_domain")).toBe("public-domain");
  expect(canonicalLicence("CC BY-SA 2.0")).toBeNull();
});

test("licences: CC0 (OpenHistoricalMap's default when untagged) and public domain only", () => {
  expect(usableLicence(undefined)).toBe(true);
  expect(usableLicence("CC0-1.0")).toBe(true);
  expect(usableLicence("CC0")).toBe(true);
  expect(usableLicence("public domain")).toBe(true);
  expect(usableLicence("CC BY-SA 2.0")).toBe(false);
  expect(usableLicence("ODbL")).toBe(false);
});

// Two countries side by side on land (x from 0 to 20, y from 0 to 10), sharing way 3 along x = 10, which runs out to sea north of y = 10.
// Way 1 and way 2 are their other edges; way 9 is a coastline both list. Land is x 0 to 20, y 0 to 10.
const pt = (lon: number, lat: number) => ({ lat, lon });
const relation = (id: number, name: string, tags: Record<string, string>, ways: Array<[number, Array<{ lat: number; lon: number }>]>): OhmRelation => ({
  type: "relation",
  id,
  tags: { boundary: "administrative", admin_level: "2", name, ...tags },
  members: ways.map(([ref, geometry]) => ({ type: "way", ref, role: "outer", geometry })),
});
const shared = [pt(10, 0), pt(10, 5), pt(10, 10), pt(10, 15)];
const rels: OhmRelation[] = [
  relation(101, "Westland", { start_date: "1880-01-01" }, [[1, [pt(10, 0), pt(0, 0), pt(0, 10), pt(10, 10)]], [3, shared], [9, [pt(10, 15), pt(10, 10)]]]),
  relation(102, "Eastland", { start_date: "1890", source: "https://en.wikipedia.org/wiki/Eastland" }, [[2, [pt(10, 0), pt(20, 0), pt(20, 10), pt(10, 10)]], [3, shared], [9, [pt(10, 15), pt(10, 10)]]]),
  relation(103, "Gone", { start_date: "1700", end_date: "1850" }, [[3, shared]]),
];
const isLand = (lon: number, lat: number) => lon >= 0 && lon <= 20 && lat >= 0 && lat <= 10;

describe("land borders", () => {
  test("keeps a way two live countries share, only where it runs over land, and names both sides", () => {
    const fc = landBorders(rels, new Map([[9, { natural: "coastline" }]]), "1913-12-31", isLand);
    expect(fc.features).toHaveLength(1);
    const [f] = fc.features;
    expect(f.geometry.coordinates).toEqual([[10, 0], [10, 5], [10, 10]]);
    expect(f.properties).toMatchObject({ way: 3, between: ["Eastland", "Westland"], relations: [101, 102], uncertain: false, licence: "CC0-1.0" });
  });

  test("flags a line whose countries cite Wikipedia or nothing, so its source is checked before use", () => {
    const [f] = landBorders(rels, new Map(), "1913-12-31", isLand).features;
    expect(f.properties.check).toEqual(["Eastland cites en.wikipedia.org", "Westland names no source"]);
  });

  test("a way's own source speaks for the line: a usable one clears it, a wiki one flags it", () => {
    expect(landBorders(rels, new Map([[3, { source: "https://maps.example.org/hammond-1910" }]]), "1913-12-31", isLand).features[0].properties.check).toEqual([]);
    expect(landBorders(rels, new Map([[3, { source: "https://commons.wikimedia.org/wiki/File:x.png" }]]), "1913-12-31", isLand).features[0].properties.check).toEqual(["the line cites commons.wikimedia.org"]);
  });

  test("a plain-text Wikipedia or Wikimedia source is flagged like a link, and a named atlas is not", () => {
    const check = (source: string) => landBorders(rels, new Map([[3, { source }]]), "1913-12-31", isLand).features[0].properties.check;
    expect(check("Wikipedia")).toEqual(["the line cites wikipedia"]);
    expect(check("traced from a Wikimedia Commons map")).toEqual(["the line cites wikimedia"]);
    expect(check("Hammond 1910")).toEqual([]);
  });

  test("a public-domain tag, in either spelling, gives a public-domain line", () => {
    for (const license of ["public-domain", "public_domain", "Public Domain"]) {
      expect(landBorders(rels, new Map([[3, { license }]]), "1913-12-31", isLand).features[0].properties.licence).toBe("public-domain");
    }
    expect(landBorders(rels, new Map([[3, { license: "CC0-1.0" }]]), "1913-12-31", isLand).features[0].properties.licence).toBe("CC0-1.0");
  });

  test("drops a coastline even when two countries list it", () => {
    const coast = rels.map(r => ({ ...r, members: r.members.filter(m => m.ref === 9) }));
    expect(landBorders(coast, new Map([[9, { natural: "coastline" }]]), "1913-12-31", () => true).features).toEqual([]);
  });

  test("drops a way with a licence that is not CC0 or public domain, and a country with one", () => {
    expect(landBorders(rels, new Map([[3, { license: "CC BY-SA 2.0" }]]), "1913-12-31", isLand).features).toEqual([]);
    const tagged = rels.map(r => (r.id === 102 ? { ...r, tags: { ...r.tags, license: "ODbL" } } : r));
    expect(landBorders(tagged, new Map(), "1913-12-31", isLand).features).toEqual([]);
  });

  test("a border is kept only while both sides are live: before Eastland it is nobody's border", () => {
    expect(landBorders(rels, new Map(), "1885-12-31", isLand).features).toEqual([]);
  });

  test("marks the line uncertain when a side's dates are only a year in that year", () => {
    const [f] = landBorders(rels, new Map(), "1890-12-31", isLand).features;
    expect(f.properties.uncertain).toBe(true);
  });

  test("points Overpass leaves out (null, outside the box asked for) break the line", () => {
    const cut = [pt(10, 0), pt(10, 2), null, pt(10, 6), pt(10, 8), pt(10, 15)] as Array<{ lat: number; lon: number }>;
    const boxed = rels.map(r => ({ ...r, members: r.members.map(m => (m.ref === 3 ? { ...m, geometry: cut } : m)) }));
    expect(landBorders(boxed, new Map(), "1913-12-31", isLand).features.map(f => f.geometry.coordinates)).toEqual([
      [[10, 0], [10, 2]],
      [[10, 6], [10, 8]],
    ]);
  });

  test("a way more than two countries share names them all", () => {
    const third = relation(104, "Northland", { start_date: "1880-01-01", source: "https://maps.example.org/1913" }, [[3, shared]]);
    const [f] = landBorders([...rels, third], new Map(), "1913-12-31", isLand).features;
    expect(f.properties.between).toEqual(["Eastland", "Northland", "Westland"]);
  });
});

describe("the command's arguments", () => {
  test("a year and an output file, with an optional box west,south,east,north", () => {
    expect(parseBorderArgs(["1913", "out.geojson"])).toEqual({ year: 1913, out: "out.geojson", bbox: null });
    expect(parseBorderArgs(["1913", "out.geojson", "5,45,30,60"])).toEqual({ year: 1913, out: "out.geojson", bbox: [5, 45, 30, 60] });
    expect(parseBorderArgs(["1913", "out.geojson", "-10,0,0,10"])).toEqual({ year: 1913, out: "out.geojson", bbox: [-10, 0, 0, 10] });
  });

  test.each([
    [[]],
    [["1913"]],
    [["1879", "out.geojson"]],
    [["1945", "out.geojson"]],
    [["1913", "out.geojson", "5,45,30"]],
    [["1913", "out.geojson", "30,45,5,60"]],
    [["1913", "out.geojson", "5,95,30,60"]],
    [["1913", "out.geojson", "5,,30,60"]],
    [["1913", "out.geojson", "5, ,30,60"]],
  ])("refuses %j", args => {
    expect(() => parseBorderArgs(args)).toThrow(/usage|year|box/);
  });
});

test("the Overpass queries ask for country boundaries, by id, with the box when one is given", () => {
  expect(overpassQueries([101, 102], null)).toEqual({
    geometry: "[out:json][timeout:600];relation(id:101,102);out geom;",
    wayTags: "[out:json][timeout:300];relation(id:101,102);way(r);out tags;",
  });
  expect(overpassQueries([101], [5, 45, 30, 60]).geometry).toBe("[out:json][timeout:600];relation(id:101);out geom(45,5,60,30);");
});

test("the first query asks for every country boundary's tags only", () => {
  expect(COUNTRY_TAGS_QUERY).toBe('[out:json][timeout:170];relation["boundary"="administrative"]["admin_level"="2"];out tags;');
});

describe("Overpass answers", () => {
  test("a plain answer gives its elements", () => {
    expect(overpassElements('{"version":0.6,"elements":[{"type":"relation","id":1}]}')).toEqual([{ type: "relation", id: 1 }]);
    expect(overpassElements('{"version":0.6,"elements":[]}')).toEqual([]);
  });

  test("an answer with a remark is an error, even with an empty element list", () => {
    expect(() => overpassElements('{"elements":[],"remark":"runtime error: Query timed out in \\"query\\" at line 1 after 170 seconds."}')).toThrow(/runtime error: Query timed out/);
  });

  test("an XML error page or a JSON answer without elements is an error", () => {
    expect(() => overpassElements('<?xml version="1.0"?><osm><remark> runtime error: too busy </remark></osm>')).toThrow(/not answer with JSON \(runtime error: too busy\)/);
    expect(() => overpassElements('{"version":0.6}')).toThrow(/no element list/);
  });
});
