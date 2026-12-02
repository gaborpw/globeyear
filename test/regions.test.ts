// Tests for the region list: the shape checks and problem report on fixtures, and the real data/regions.json against Natural Earth (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { atomsOfRegion, checkRegions, loadRegions } from "../src/regions.ts";
import { hasSources, realAtoms, realRegions, unclaimedIds } from "../src/real.ts";

test("loadRegions refuses an unknown region and a malformed code", () => {
  expect(() => loadRegions({ "europe-ussr": [], africa: [], "asia-middle-east": [], "americas-oceania": [], mars: [] })).toThrow(/mars/);
  expect(() => loadRegions({ "europe-ussr": ["deu"], africa: [], "asia-middle-east": [], "americas-oceania": [] })).toThrow(/deu/);
});

test("checkRegions reports every kind of problem, sorted", () => {
  const atoms = [["A0:AAA", "AAA"], ["A0:BBB", "BBB"], ["A0:CCC", "CCC"], ["A0:UUU", "UUU"]].map(([id, parent]) => ({ id, name: "", parent, areaKm2: 1 }));
  const regions = { "europe-ussr": ["AAA", "BBB", "UUU"], africa: ["BBB", "ZZZ"], "asia-middle-east": [], "americas-oceania": [] };
  expect(checkRegions(regions, atoms, ["A0:UUU"])).toEqual([
    "BBB in two regions: africa, europe-ussr",
    "CCC in no region",
    "UUU is unclaimed but listed in europe-ussr",
    "ZZZ is not a Natural Earth code",
  ]);
});

test("atomsOfRegion picks by parent", () => {
  const atoms = [
    { id: "A1:AAA:AA-2", name: "", parent: "AAA", areaKm2: 1 },
    { id: "A0:BBB", name: "", parent: "BBB", areaKm2: 1 },
    { id: "A1:AAA:AA-1", name: "", parent: "AAA", areaKm2: 1 },
  ];
  const regions = { "europe-ussr": ["AAA"], africa: ["BBB"], "asia-middle-east": [], "americas-oceania": [] };
  expect(atomsOfRegion("europe-ussr", atoms, regions).map((a) => a.id)).toEqual(["A1:AAA:AA-1", "A1:AAA:AA-2"]);
  expect(atomsOfRegion("africa", atoms, regions).map((a) => a.id)).toEqual(["A0:BBB"]);
  expect(atomsOfRegion("asia-middle-east", atoms, regions)).toEqual([]);
});

describe.skipIf(!hasSources())("real regions", () => {
  const regions = realRegions();

  test("every Natural Earth code is in exactly one region", () => {
    expect(checkRegions(regions, realAtoms(), unclaimedIds())).toEqual([]);
  });

  test("the fifteen former Soviet republics, Cyprus and Northern Cyprus are in europe-ussr", () => {
    for (const c of ["RUS", "UKR", "BLR", "MDA", "EST", "LVA", "LTU", "GEO", "ARM", "AZE", "KAZ", "UZB", "TKM", "KGZ", "TJK", "CYP", "CYN"]) {
      expect(regions["europe-ussr"]).toContain(c);
    }
  });

  test("spot checks", () => {
    expect(regions["asia-middle-east"]).toEqual(expect.arrayContaining(["TUR", "TLS", "ISR", "PSX", "JPN", "IND"]));
    expect(regions["americas-oceania"]).toEqual(expect.arrayContaining(["GRL", "USA", "AUS", "PNG", "FJI"]));
    expect(regions.africa).toEqual(expect.arrayContaining(["NGA", "EGY", "SOL", "SAH", "MDG"]));
  });
});
