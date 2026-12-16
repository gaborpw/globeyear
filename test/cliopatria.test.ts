// Tests for the Cliopatria loader: which rows it refuses (naming the row and the field, never the content), what a relation's name means,
// and who holds what in a year. The fixture test/fixtures/cliopatria-mini.geojson has three polities (Alpha, Beta, and Gamma inside Beta),
// one composite, and one relation of each of the four kinds. When sources/ holds the pinned zip, the real file is loaded too.
import { readFileSync } from "node:fs";
import type { FeatureCollection } from "geojson";
import { beforeAll, describe, expect, test } from "vitest";
import { correctNames, holdingsIn, loadCliopatria, loadRealms, parseRelation, toSnapshot, withLandBase } from "../src/cliopatria.ts";
import type { ClioRow, Correction, Realm } from "../src/cliopatria.ts";
import { hasCliopatria, realCliopatria, sourcesRequired } from "../src/real.ts";

type Json = { type: string; features: Array<{ type: string; properties: Record<string, unknown>; geometry: unknown }> };
const mini = (): Json => JSON.parse(readFileSync(new URL("./fixtures/cliopatria-mini.geojson", import.meta.url), "utf8"));
/** The fixture with one change made to feature `i`. */
const changed = (i: number, change: (f: Json["features"][number]) => void): Json => {
  const json = mini();
  change(json.features[i]);
  return json;
};
/** Loading must throw a message that matches `pattern` and does not repeat `secret` (the offending content). */
const refuses = (json: unknown, pattern: RegExp, secret?: string) => {
  let message = "";
  try {
    loadCliopatria(json);
  } catch (e) {
    message = (e as Error).message;
  }
  expect(message).toMatch(pattern);
  if (secret !== undefined) expect(message).not.toContain(secret);
};

test("the fixture loads with every field it keeps", () => {
  const rows = loadCliopatria(mini());
  expect(rows).toHaveLength(10);
  expect(rows[0]).toMatchObject({ row: 0, name: "Alpha", from: -500, to: -101, type: "POLITY", composite: false, area: 1230000 });
  expect(rows[0].geometry.type).toBe("MultiPolygon");
  expect(rows[0].components).toEqual([]);
  expect(rows[5].components).toEqual(["Alpha", "Beta"]);
  expect(rows[3].geometry.coordinates).toHaveLength(2);
  expect(rows.map(r => r.composite)).toEqual([false, false, false, false, false, true, false, false, false, false]);
  expect(rows.map(r => r.type)).toEqual(["POLITY", "POLITY", "POLITY", "POLITY", "POLITY", "POLITY", "RELATION", "RELATION", "RELATION", "RELATION"]);
});

test("a relation's name says its kind and its two sides", () => {
  expect(parseRelation("(Western Xia subject to Great Jin)")).toEqual({ kind: "subject", a: "Western Xia", b: "Great Jin" });
  expect(parseRelation("(Goryeo nominally subject to Great Jin)")).toEqual({ kind: "nominal", a: "Goryeo", b: "Great Jin" });
  expect(parseRelation("(Alliance between Elam and Babylonia)")).toEqual({ kind: "alliance", a: "Elam", b: "Babylonia" });
  expect(parseRelation("(Personal union of Kingdom of Denmark with Kingdom of Sweden)")).toEqual({ kind: "union", a: "Kingdom of Denmark", b: "Kingdom of Sweden" });
  expect(parseRelation("(Holy Roman Empire)")).toBeNull();
  expect(parseRelation("Western Xia subject to Great Jin")).toBeNull();
  expect(parseRelation("( subject to Great Jin)")).toBeNull();
});

describe("refusals name the row and the field, never the content", () => {
  test("not a feature collection", () => {
    refuses({ type: "Feature" }, /not a GeoJSON FeatureCollection/);
    refuses(null, /not a GeoJSON FeatureCollection/);
    refuses({ type: "FeatureCollection", features: [] }, /no rows/);
  });
  test("a missing, blank or non-text Name", () => {
    refuses(changed(2, f => delete f.properties.Name), /row 2: Name/);
    refuses(changed(2, f => (f.properties.Name = "  ")), /row 2: Name/);
    refuses(changed(2, f => (f.properties.Name = 7)), /row 2: Name/);
    refuses(changed(2, f => (f.properties.Name = " Alpha")), /row 2: Name/, "Alpha");
  });
  test("years that are not whole numbers, run backwards, or put year 0 apart from 1 BC", () => {
    refuses(changed(4, f => (f.properties.FromYear = 1.5)), /row 4: FromYear/, "1.5");
    refuses(changed(4, f => (f.properties.FromYear = "-300")), /row 4: FromYear/, "-300");
    refuses(changed(4, f => (f.properties.ToYear = null)), /row 4: ToYear/);
    refuses(changed(4, f => (f.properties.ToYear = -301)), /row 4: ToYear .*before FromYear/, "-301");
    refuses(changed(2, f => (f.properties.FromYear = 0)), /row 2: FromYear is 0/);
    refuses(changed(0, f => (f.properties.ToYear = -1)), /row 0: ToYear is -1/);
  });
  test("an unknown Type", () => {
    refuses(changed(1, f => (f.properties.Type = "EMPIRE")), /row 1: Type/, "EMPIRE");
  });
  test("an Area that is not a positive number", () => {
    for (const bad of [0, -5, "12", null, Number.NaN]) refuses(changed(1, f => (f.properties.Area = bad)), /row 1: Area/);
  });
  test("Components that do not match a bracketed Name", () => {
    refuses(changed(5, f => (f.properties.Components = "")), /row 5: Components/);
    refuses(changed(0, f => (f.properties.Components = "Alpha")), /row 0: Components/);
    refuses(changed(0, f => (f.properties.Components = 3)), /row 0: Components/);
  });
  test("a relation whose Name is no known form", () => {
    refuses(changed(8, f => (f.properties.Name = "(Treaty of Secretville)")), /row 8: Name is not a known relation form/, "Secretville");
    refuses(changed(8, f => (f.properties.Name = "Alliance between Alpha and Beta")), /row 8: Name/);
  });
  test("a geometry that is missing, not an area, or has a bad ring or point", () => {
    refuses(changed(3, f => (f.geometry = null)), /row 3: geometry/);
    refuses(changed(3, f => (f.geometry = { type: "Point", coordinates: [0, 0] })), /row 3: geometry/);
    refuses(changed(0, f => (f.geometry = { type: "Polygon", coordinates: [[[0, 0], [1, 0], [0, 0]]] })), /row 0: geometry/);
    refuses(changed(0, f => (f.geometry = { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1]]] })), /row 0: geometry .*not closed/);
    refuses(changed(0, f => (f.geometry = { type: "Polygon", coordinates: [[[0, 0], [181, 0], [1, 1], [0, 0]]] })), /row 0: geometry/, "181");
    refuses(changed(0, f => (f.geometry = { type: "Polygon", coordinates: [[[0, 0], [1, "0"], [1, 1], [0, 0]]] })), /row 0: geometry/);
    refuses(changed(3, f => (f.geometry = { type: "MultiPolygon", coordinates: [] })), /row 3: geometry/);
  });
  test("two rows giving one Name for the same year", () => {
    refuses(changed(1, f => (f.properties.FromYear = -101)), /rows 0 and 1: .*overlapping years/, "Alpha");
  });
  test("one polity made subject to two rulers in the same year", () => {
    const json = mini();
    json.features.push({ ...json.features[6], properties: { ...json.features[6].properties, Name: "(Beta subject to Gamma)" } });
    refuses(json, /rows 6 and 10: .*two rulers/, "Gamma");
  });
});

describe("who holds what in a year", () => {
  let rows: ClioRow[];
  beforeAll(() => {
    rows = loadCliopatria(mini());
  });
  const brief = (year: number) => holdingsIn(rows, year).map(h => [h.name, h.ruler, h.row]);

  test("only plain polities hold land, largest first; a nominal overlord sets no ruler", () => {
    expect(brief(-200)).toEqual([["Beta", null, 3], ["Alpha", null, 0], ["Gamma", null, 4]]);
  });
  test("a 'subject to' relation makes its first side ruled by its second while it lasts", () => {
    expect(brief(-50)).toEqual([["Beta", "Alpha", 3], ["Alpha", null, 1], ["Gamma", null, 4]]);
    expect(brief(-101)).toEqual([["Beta", null, 3], ["Alpha", null, 0], ["Gamma", null, 4]]);
  });
  test("a 'subject to' relation sets no ruler in a year its ruler holds no land", () => {
    // Alpha's second row now starts in 50 BC, so from 100 to 51 BC Alpha holds nothing and cannot rule Beta (as the Holy Roman Empire, drawn by
    // Cliopatria only to 1259, cannot rule Bohemia after it).
    const gap = loadCliopatria(changed(1, f => (f.properties.FromYear = -50)));
    expect(holdingsIn(gap, -80).map(h => [h.name, h.ruler])).toEqual([["Beta", null], ["Gamma", null]]);
    expect(holdingsIn(gap, -40).map(h => [h.name, h.ruler])).toEqual([["Beta", "Alpha"], ["Alpha", null], ["Gamma", null]]);
  });
  test("alliances and personal unions set no ruler", () => {
    expect(brief(30)).toEqual([["Beta", null, 3], ["Alpha", null, 2], ["Gamma", null, 4]]);
    expect(brief(55)).toEqual([["Beta", null, 3], ["Gamma", null, 4]]);
  });
  test("1 BC is read from Cliopatria's year 0, and there is no year 0 to ask for", () => {
    expect(brief(-1)).toEqual([["Beta", "Alpha", 3], ["Alpha", null, 1], ["Gamma", null, 4]]);
    expect(() => holdingsIn(rows, 0)).toThrow(/no year 0/);
    expect(() => holdingsIn(rows, 1.5)).toThrow(/whole/);
  });
  test("a year is a snapshot the compiler takes, graded approximate", () => {
    const s = toSnapshot(rows, -50);
    expect(s.year).toBe(-50);
    expect(s.features.map(f => [f.name, f.ruler, f.precision])).toEqual([["Beta", "Alpha", 1], ["Alpha", null, 1], ["Gamma", null, 1]]);
    expect(s.features[0].geometry).toBe(rows[3].geometry);
  });
  test("land no polity holds is added as unnamed land under the polities, a Polygon read as a MultiPolygon", () => {
    const land: FeatureCollection = {
      type: "FeatureCollection",
      features: [
        { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[[0, 0], [60, 0], [60, 20], [0, 20], [0, 0]]] } },
        { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [1, 1] } },
        { type: "Feature", properties: {}, geometry: null as never },
      ],
    };
    const s = withLandBase(toSnapshot(rows, -50), land);
    expect(s.year).toBe(-50);
    expect(s.features.map(f => [f.name, f.ruler])).toEqual([["Beta", "Alpha"], ["Alpha", null], ["Gamma", null], [null, null]]);
    expect(s.features[3].geometry).toEqual({ type: "MultiPolygon", coordinates: [[[[0, 0], [60, 0], [60, 20], [0, 20], [0, 0]]]] });
  });
});

describe("the empires table", () => {
  let rows: ClioRow[];
  beforeAll(() => {
    rows = loadCliopatria(mini());
  });
  const span = { from: -500, to: 200 };
  const realm = (change: Partial<Realm> = {}): Realm => ({
    composite: "(Alpha League)",
    rulers: [{ polity: "Alpha", from: -250, to: -101 }],
    ruled: ["Beta"],
    note: "Beta was Alpha's colony.",
    source: "https://example.org/alpha",
    ...change,
  });
  const refusesRealms = (json: unknown, pattern: RegExp) => expect(() => loadRealms(json, rows, span)).toThrow(pattern);

  test("a ruled polity takes its empire's ruler in the ruler's years, and only then", () => {
    const realms = loadRealms([realm()], rows, span);
    const brief = (year: number) => holdingsIn(rows, year, realms).map(h => [h.name, h.ruler]);
    expect(brief(-200)).toEqual([["Beta", "Alpha"], ["Alpha", null], ["Gamma", null]]);
    expect(brief(-251)).toEqual([["Beta", null], ["Alpha", null], ["Gamma", null]]);
    // From -100 the table says nothing, and Cliopatria's own '(Beta subject to Alpha)' rules Beta.
    expect(brief(-50)).toEqual([["Beta", "Alpha"], ["Alpha", null], ["Gamma", null]]);
    expect(brief(30)).toEqual([["Beta", null], ["Alpha", null], ["Gamma", null]]);
  });
  test("a composite of peers has a row with no rulers and nothing ruled", () => {
    const realms = loadRealms([realm({ rulers: [], ruled: [], note: "Peers." })], rows, span);
    expect(holdingsIn(rows, -200, realms).every(h => h.ruler === null)).toBe(true);
  });
  test("every composite of the years is in the table exactly once, and nothing else is", () => {
    refusesRealms([], /\(Alpha League\) is missing/);
    refusesRealms([realm(), realm()], /row 1: .*twice/);
    refusesRealms([realm(), realm({ composite: "(Delta Empire)" })], /row 1: composite .*not a Cliopatria composite/);
    refusesRealms([realm({ composite: "Alpha" })], /row 0: composite/);
    // A composite wholly outside the years needs no row, and may not have one.
    expect(loadRealms([], rows, { from: 100, to: 200 })).toEqual([]);
    expect(() => loadRealms([realm()], rows, { from: 100, to: 200 })).toThrow(/row 0: composite/);
  });
  test("a ruler must hold land in every year it rules, and rule nothing it is itself", () => {
    refusesRealms([realm({ rulers: [{ polity: "Alpha", from: -600, to: -101 }] })], /row 0: Alpha holds no land in -600/);
    refusesRealms([realm({ rulers: [{ polity: "(Alpha League)", from: -250, to: -101 }] })], /row 0: .*not a plain polity/);
    refusesRealms([realm({ ruled: ["Beta", "Alpha"] })], /row 0: Alpha both rules and is ruled/);
    refusesRealms([realm({ ruled: ["Beta", "Beta"] })], /row 0: ruled names Beta twice/);
    refusesRealms([realm({ ruled: ["Omega"] })], /row 0: ruled Omega is no plain polity/);
    refusesRealms([realm({ rulers: [] })], /row 0: .*rulers and ruled/);
    refusesRealms([realm({ ruled: [] })], /row 0: .*rulers and ruled/);
  });
  test("ruler years are whole, in order, and never overlap or name year 0", () => {
    refusesRealms([realm({ rulers: [{ polity: "Alpha", from: -101, to: -250 }] })], /row 0: rulers 0 ends before it starts/);
    refusesRealms([realm({ rulers: [{ polity: "Alpha", from: -250.5, to: -101 }] })], /row 0: rulers 0/);
    refusesRealms([realm({ rulers: [{ polity: "Alpha", from: -250, to: -200 }, { polity: "Alpha", from: -200, to: -101 }] })], /row 0: rulers 1 overlaps/);
    refusesRealms([realm({ rulers: [{ polity: "Alpha", from: 0, to: 10 }] })], /row 0: rulers 0 .*year 0/);
  });
  test("one polity never gets two rulers in a year, from the table or from a 'subject to' relation", () => {
    // Beta is subject to Alpha from -100 to 0 in Cliopatria; Gamma cannot rule it then.
    refusesRealms([realm({ rulers: [{ polity: "Gamma", from: -100, to: -50 }] })], /row 0: Beta has two rulers in -100: Alpha and Gamma/);
  });
  test("a ruler that is itself ruled in its years is refused", () => {
    refusesRealms([realm({ rulers: [{ polity: "Beta", from: -100, to: -50 }], ruled: ["Gamma"] })], /row 0: the ruler Beta is itself ruled by Alpha in -100/);
  });
  test("the note and the source are required, and the source is an https page", () => {
    refusesRealms([realm({ note: " " })], /row 0: note/);
    refusesRealms([realm({ source: "http://example.org" })], /row 0: source/);
    refusesRealms([{ ...realm(), extra: 1 }], /row 0/);
    refusesRealms({}, /a list/);
  });
});

describe("the corrections table", () => {
  let rows: ClioRow[];
  beforeAll(() => {
    rows = loadCliopatria(mini());
  });
  const correction = (change: Partial<Correction> = {}): Correction => ({
    row: 4,
    name: "Gamma",
    from: -300,
    to: 200,
    corrected: "Delta",
    note: "Gamma was called Delta then.",
    sources: ["https://example.org/delta", "https://example.com/delta"],
    ...change,
  });
  const refusesCorrections = (json: unknown, pattern: RegExp) => expect(() => correctNames(rows, json)).toThrow(pattern);

  test("a corrected row takes its new name and keeps everything else; the other rows, and the rows given, are as they were", () => {
    const out = correctNames(rows, [correction()]);
    expect(out[4]).toEqual({ ...rows[4], name: "Delta" });
    expect(out.filter((_, i) => i !== 4)).toEqual(rows.filter((_, i) => i !== 4));
    expect(rows[4].name).toBe("Gamma");
    expect(correctNames(rows, [])).toEqual(rows);
  });
  test("a row may take the name of another row of the same years: both are then one polity's land", () => {
    const out = correctNames(rows, [correction({ corrected: "Beta" })]);
    expect(holdingsIn(out, 100).map(h => [h.row, h.name])).toEqual([[3, "Beta"], [4, "Beta"]]);
  });
  test("a row may not take the name of a row whose years overlap its own but differ, which would break that name's run of years", () => {
    refusesCorrections([correction({ corrected: "Alpha" })], /corrections row 0: .*Alpha.* years/);
  });
  test("the source row must be there, be a plain polity, and have the name and years the correction expects", () => {
    refusesCorrections([correction({ row: 10 })], /corrections row 0: Cliopatria has no row 10/);
    refusesCorrections([correction({ name: "Beta" })], /corrections row 0: Cliopatria's row 4 is Gamma, -300 to 200/);
    refusesCorrections([correction({ from: -299 })], /corrections row 0: Cliopatria's row 4 is Gamma, -300 to 200/);
    refusesCorrections([correction({ to: 199 })], /corrections row 0: Cliopatria's row 4 is Gamma, -300 to 200/);
    refusesCorrections([correction({ row: 5, name: "(Alpha League)", from: -500, to: 0 })], /corrections row 0: .*not a plain polity/);
    refusesCorrections([correction({ row: 6, name: "(Beta subject to Alpha)", from: -100, to: 0 })], /corrections row 0: .*not a plain polity/);
    refusesCorrections([correction(), correction({ corrected: "Omega" })], /corrections row 1: .*row 4 twice/);
  });
  test("the new name is a plain name that differs from the old one", () => {
    for (const corrected of ["", " Delta", "Gamma", "(Delta)"]) refusesCorrections([correction({ corrected })], /corrections row 0: corrected/);
  });
  test("a note and two different https pages are required, and nothing else is taken", () => {
    refusesCorrections([correction({ note: " " })], /corrections row 0: note/);
    refusesCorrections([correction({ sources: ["https://example.org/delta"] })], /corrections row 0: sources/);
    refusesCorrections([correction({ sources: ["https://example.org/delta", "https://example.org/delta"] })], /corrections row 0: sources/);
    refusesCorrections([correction({ sources: ["https://example.org/delta", "http://example.com"] })], /corrections row 0: sources/);
    refusesCorrections([{ ...correction(), extra: 1 }], /corrections row 0/);
    refusesCorrections({}, /a list/);
  });
});

// Real data: read in beforeAll, because Vitest runs the body of a skipped describe. Skipped without the pinned zip, failed in CI.
const real = hasCliopatria() || sourcesRequired();
describe.skipIf(!real)("the pinned Cliopatria file", () => {
  let rows: ClioRow[];
  beforeAll(() => {
    rows = realCliopatria();
  });
  test("loads every row", () => {
    expect(rows).toHaveLength(13246);
    expect(rows.filter(r => r.type === "RELATION")).toHaveLength(377);
    expect(rows.filter(r => r.composite)).toHaveLength(1365);
    expect(Math.min(...rows.map(r => r.from))).toBe(-3400);
    expect(Math.max(...rows.map(r => r.to))).toBe(2024);
  });
  test("every relation is one of the four forms", () => {
    const kinds = new Map<string, number>();
    for (const r of rows.filter(r => r.type === "RELATION")) {
      const k = parseRelation(r.name)!.kind;
      kinds.set(k, (kinds.get(k) ?? 0) + 1);
    }
    expect(Object.fromEntries(kinds)).toEqual({ alliance: 122, nominal: 169, subject: 47, union: 39 });
  });
  test("known holders in sample years", () => {
    const at = (year: number, name: string) => holdingsIn(rows, year).find(h => h.name === name);
    expect(at(1200, "Western Xia")).toMatchObject({ ruler: "Great Jin" });
    expect(at(1100, "Western Xia")).toMatchObject({ ruler: null });
    expect(at(1000, "Byzantine Empire")).toMatchObject({ ruler: null });
    expect(at(-200, "Roman Republic")).toMatchObject({ ruler: null });
    expect(at(-1, "Roman Empire")).toBeDefined();
    expect(at(1700, "Spanish Empire")).toMatchObject({ ruler: null });
    // Cliopatria's Holy Roman Empire holds land as a polity until 1259 (and again 1619 to 1621): it rules Bohemia until then, and nobody does after.
    expect(at(1250, "Kingdom of Bohemia")).toMatchObject({ ruler: "Holy Roman Empire" });
    expect(at(1259, "Kingdom of Bohemia")).toMatchObject({ ruler: "Holy Roman Empire" });
    expect(at(1260, "Kingdom of Bohemia")).toMatchObject({ ruler: null });
    expect(at(1400, "Kingdom of Bohemia")).toMatchObject({ ruler: null });
    expect(at(1440, "Electorate of Brandenburg")).toMatchObject({ ruler: null });
    expect(holdingsIn(rows, 1300).some(h => h.name.startsWith("("))).toBe(false);
  });
});
