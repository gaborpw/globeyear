// Tests for atoms: fixture cases for the rules, and real Natural Earth checks that are skipped when sources/ is absent.
import { describe, expect, test } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import type { FeatureCollection } from "geojson";
import { buildAtoms } from "../src/atoms.ts";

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

const hasSources = existsSync(new URL("../sources/natural-earth/ne_10m_admin_1_states_provinces.geojson", import.meta.url));
const real = hasSources
  ? {
      a0: load("../sources/natural-earth/ne_10m_admin_0_countries.geojson"),
      a1: load("../sources/natural-earth/ne_10m_admin_1_states_provinces.geojson"),
      split: JSON.parse(readFileSync(new URL("../data/split-countries.json", import.meta.url), "utf8")).countries as string[],
      unclaimed: JSON.parse(readFileSync(new URL("../data/unclaimed.json", import.meta.url), "utf8")).atoms as string[],
    }
  : undefined;

describe.skipIf(!real)("real Natural Earth data", () => {
  const built = real ? buildAtoms(real.a0, real.a1, real.split) : undefined;

  test("every split country's provinces sum to within 2% of the country", () => {
    const whole = buildAtoms(real!.a0, real!.a1, []).atoms;
    for (const code of real!.split) {
      const country = whole.find((a) => a.id === `A0:${code}`)!.areaKm2;
      const sum = built!.atoms.filter((a) => a.parent === code && a.id.startsWith("A1:")).reduce((s, a) => s + a.areaKm2, 0);
      expect(Math.abs(sum - country) / country, code).toBeLessThan(0.02);
    }
  });

  test("areas are sane: Germany, and the largest atom", () => {
    const whole = buildAtoms(real!.a0, real!.a1, []).atoms;
    const de = whole.find((a) => a.id === "A0:DEU")!.areaKm2;
    expect(de).toBeGreaterThan(340_000);
    expect(de).toBeLessThan(370_000);
    expect(Math.max(...built!.atoms.map((a) => a.areaKm2))).toBeLessThan(18_000_000);
  });

  test("every id in unclaimed.json is a real atom", () => {
    const ids = new Set(built!.atoms.map((a) => a.id));
    for (const id of real!.unclaimed) expect(ids.has(id), id).toBe(true);
  });
});

test("each data file's why map has exactly the keys of its list, and no year", () => {
  for (const [file, key] of [["split-countries", "countries"], ["unclaimed", "atoms"]] as const) {
    const j = JSON.parse(readFileSync(new URL(`../data/${file}.json`, import.meta.url), "utf8"));
    expect(Object.keys(j.why).sort()).toEqual([...j[key]].sort());
    for (const v of Object.values(j.why) as string[]) expect(v).not.toMatch(/\d{4}/);
  }
});
