// Tests for atoms: fixture cases for the rules, and real Natural Earth checks that are skipped when sources/ is absent.
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import type { FeatureCollection } from "geojson";
import { PROVINCE_ATOM_ID, WHOLE_ATOM_ID, buildAtoms } from "../src/atoms.ts";
import { hasSources, realAtoms, realCollections, realWholeCountries, splitCodes, unclaimedIds } from "../src/real.ts";

const load = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8")) as FeatureCollection;
const admin0 = load("./fixtures/mini-admin0.geojson");
const admin1 = load("./fixtures/mini-admin1.geojson");

test("a split country becomes its provinces, others stay whole", () => {
  const { atoms } = buildAtoms(admin0, admin1, ["BBB"]);
  expect(atoms.map((a) => a.id).sort()).toEqual(["A0:AAA", "A0:CCC", "A1:BBB:BB-1", "A1:BBB:BB-2"]);
});

test("ids are unique and areas are positive", () => {
  const { atoms } = buildAtoms(admin0, admin1, ["BBB"]);
  expect(new Set(atoms.map((a) => a.id)).size).toBe(atoms.length);
  expect(atoms.every((a) => a.areaKm2 > 0)).toBe(true);
});

test("a split country with no provinces in the file is an error", () => {
  expect(() => buildAtoms(admin0, admin1, ["CCC"])).toThrow(/no provinces for CCC/);
});

test("geo features carry the atom id", () => {
  const { atoms, geo } = buildAtoms(admin0, admin1, ["BBB"]);
  expect(geo.features.map((f) => f.properties?.id).sort()).toEqual(atoms.map((a) => a.id).sort());
});

test("two provinces that would share an id are an error", () => {
  const dup: FeatureCollection = {
    type: "FeatureCollection",
    features: [admin1.features[0]!, { ...admin1.features[0]!, properties: { ...admin1.features[0]!.properties } }],
  };
  expect(() => buildAtoms(admin0, dup, ["BBB"])).toThrow(/duplicate atom id A1:BBB:BB-1/);
});

test("a province without a clean ISO code falls back to adm1_code", () => {
  const odd: FeatureCollection = {
    type: "FeatureCollection",
    features: [
      { ...admin1.features[0]!, properties: { adm0_a3: "BBB", iso_3166_2: "CN-~xx", name: "Odd", adm1_code: "CHN-9" } },
    ],
  };
  expect(buildAtoms(admin0, odd, ["BBB"]).atoms.map((a) => a.id)).toContain("A1:BBB:CHN-9");
});

const square = { type: "Polygon" as const, coordinates: [[[10, 0], [11, 0], [11, 1], [10, 1], [10, 0]]] };
const provinces = (...props: Record<string, unknown>[]): FeatureCollection => ({
  type: "FeatureCollection",
  features: props.map((p) => ({ type: "Feature" as const, properties: { adm0_a3: "BBB", ...p }, geometry: square })),
});
const nameless = { name: null, name_en: null, woe_name: null, gn_name: null };

test("a nameless province with an odd code still becomes a valid atom", () => {
  const odd = provinces({ ...nameless, adm1_code: "BBB+99?", iso_3166_2: "BB-X01~" });
  const { atoms } = buildAtoms(admin0, odd, ["BBB"]);
  expect(atoms.find((a) => a.parent === "BBB")).toMatchObject({ id: "A1:BBB:BBB99", name: "BBB99" });
});

test("name falls back through name_en, woe_name, gn_name", () => {
  const fb = provinces(
    { ...nameless, name_en: "En", iso_3166_2: "BB-1", adm1_code: "BBB-1" },
    { ...nameless, name: "", woe_name: "Woe", iso_3166_2: "BB-2", adm1_code: "BBB-2" },
    { ...nameless, gn_name: "Gn", iso_3166_2: "BB-3", adm1_code: "BBB-3" },
  );
  const names = buildAtoms(admin0, fb, ["BBB"]).atoms.filter((a) => a.parent === "BBB").map((a) => a.name).sort();
  expect(names).toEqual(["En", "Gn", "Woe"]);
});

test("a province whose code is empty after cleaning is an error", () => {
  const emptyCode = provinces({ ...nameless, adm1_code: "+?", iso_3166_2: "~" });
  expect(() => buildAtoms(admin0, emptyCode, ["BBB"])).toThrow(/province of BBB has no usable code/);
});

test("two provinces that clean to the same id are an error", () => {
  const clash = provinces({ name: "One", adm1_code: "BBB+9", iso_3166_2: "~" }, { name: "Two", adm1_code: "BBB9?", iso_3166_2: "~" });
  expect(() => buildAtoms(admin0, clash, ["BBB"])).toThrow(/A1:BBB:BBB9/);
});

test("a country with no NAME falls back to ADMIN, then to its code", () => {
  const countries: FeatureCollection = {
    type: "FeatureCollection",
    features: [
      { type: "Feature", properties: { ADM0_A3: "CCC", NAME: null, ADMIN: "Adminland" }, geometry: square },
      { type: "Feature", properties: { ADM0_A3: "DDD" }, geometry: square },
    ],
  };
  const names = buildAtoms(countries, admin1, []).atoms.map((a) => a.name).sort();
  expect(names).toEqual(["Adminland", "DDD"]);
});

test("a ring wound the other way gets the same small area, not the rest of the globe", () => {
  const ccw = admin0.features[0]!;
  const ring = (ccw.geometry as { coordinates: number[][][] }).coordinates[0]!;
  const cw: FeatureCollection = {
    type: "FeatureCollection",
    features: [{ ...ccw, geometry: { type: "Polygon", coordinates: [[...ring].reverse()] } }],
  };
  const a = buildAtoms({ type: "FeatureCollection", features: [ccw] }, admin1, []).atoms[0]!.areaKm2;
  const b = buildAtoms(cw, admin1, []).atoms[0]!.areaKm2;
  expect(b).toBeCloseTo(a, 3);
});

describe.skipIf(!hasSources())("real Natural Earth data", () => {
  const built = { atoms: hasSources() ? realAtoms() : [] };
  const real = { split: hasSources() ? splitCodes() : [], unclaimed: hasSources() ? unclaimedIds() : [] };

  test("every split country's provinces sum to within 2% of the country", () => {
    const whole = realWholeCountries();
    for (const code of real.split) {
      const country = whole.find((a) => a.id === `A0:${code}`)!.areaKm2;
      const sum = built.atoms.filter((a) => a.parent === code && a.id.startsWith("A1:")).reduce((s, a) => s + a.areaKm2, 0);
      expect(Math.abs(sum - country) / country, code).toBeLessThan(0.02);
    }
  });

  test("areas are sane: Germany, and the largest atom", () => {
    const whole = realWholeCountries();
    const de = whole.find((a) => a.id === "A0:DEU")!.areaKm2;
    expect(de).toBeGreaterThan(340_000);
    expect(de).toBeLessThan(370_000);
    expect(Math.max(...built.atoms.map((a) => a.areaKm2))).toBeLessThan(18_000_000);
  });

  test("every province in the file can become an atom", () => {
    const { admin0: a0, admin1: a1 } = realCollections();
    const withProvinces = [...new Set(a1.features.map((f) => String(f.properties?.adm0_a3)))];
    const { atoms } = buildAtoms(a0, a1, withProvinces);
    for (const a of atoms) expect(a.id).toMatch(a.id.startsWith("A0:") ? WHOLE_ATOM_ID : PROVINCE_ATOM_ID);
    expect(new Set(atoms.map((a) => a.id)).size).toBe(atoms.length);
    expect(atoms.every((a) => a.name.length > 0 && a.areaKm2 >= 0)).toBe(true);
  }, 60_000);

  test("Russia splits into 86 provinces, Crimea and Sevastopol among them", () => {
    const { admin0: a0, admin1: a1 } = realCollections();
    const { atoms } = buildAtoms(a0, a1, ["RUS"]);
    const rus = atoms.filter((a) => a.parent === "RUS").map((a) => a.id);
    expect(rus).toHaveLength(86);
    expect(rus).toEqual(expect.arrayContaining(["A1:RUS:UA-43", "A1:RUS:UA-40", "A1:RUS:RUS99"]));
  });

  test("every real atom id matches the id patterns", () => {
    for (const a of built.atoms) expect(a.id).toMatch(a.id.startsWith("A0:") ? WHOLE_ATOM_ID : PROVINCE_ATOM_ID);
  });

  test("every id in unclaimed.json is a real atom", () => {
    const ids = new Set(built.atoms.map((a) => a.id));
    for (const id of real.unclaimed) expect(ids.has(id), id).toBe(true);
  });
});

test("each data file's why map has exactly the keys of its list, and no year", () => {
  for (const [file, key] of [["split-countries", "countries"], ["unclaimed", "atoms"]] as const) {
    const j = JSON.parse(readFileSync(new URL(`../data/${file}.json`, import.meta.url), "utf8"));
    expect(Object.keys(j.why).sort()).toEqual([...j[key]].sort());
    for (const v of Object.values(j.why) as string[]) expect(v).not.toMatch(/\d{4}/);
  }
});
