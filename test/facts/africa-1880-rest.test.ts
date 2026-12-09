// Fact tests for the 1880 to 1944 rows of Central, East and Southern Africa and the islands (work items 10c and 10d, docs/1880-1944-plan.md),
// written to Peter's rule of 9 December 2026: one holder per atom, the holder of most of it on 31 December. Each date was checked against the
// row's cited page. With West Africa (10b) merged this completes the region, so africa is in REGIONS_FROM_EARLIEST; this slice's atoms are checked
// here from 1880 (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources, noStateEntries, realAtoms, realPeriods } from "../../src/real.ts";
import { checkCoverage, describeProblems } from "../../src/world.ts";
import { holder } from "./helpers.ts";

/** The Natural Earth units whose atoms 10c and 10d write from 1880. */
const UNITS = [
  "TCD", "CMR", "CAF", "COG", "COD", "GAB", "GNQ", "STP", "KEN", "UGA", "TZA", "RWA", "BDI", "SYC", "COM", "MUS", "IOT", "ATF",
  "AGO", "ZMB", "MWI", "MOZ", "ZWE", "BWA", "NAM", "ZAF", "LSO", "SWZ", "MDG", "CPV", "SHN",
];

const of = (year: number, atom: string) => {
  const h = holder(year, atom);
  return h && { polity: h.polity, name: h.name, ruler: h.ruler, occupied: h.occupied };
};
const own = (polity: string, name: string) => ({ polity, name, ruler: null, occupied: false });
const under = (polity: string, name: string, ruler: string) => ({ polity, name, ruler, occupied: false });
const occ = (polity: string, name: string, ruler: string) => ({ polity, name, ruler, occupied: true });

const NDJAMENA = "A0:TCD";
const YAOUNDE = "A1:CMR:CM-CE";
const BUEA = "A1:CMR:CM-SW";
const KINSHASA = "A0:COD";
const MALABO = "A0:GNQ";
const NAIROBI = "A0:KEN";
const DAR_ES_SALAAM = "A0:TZA";
const KIGALI = "A0:RWA";
const GITEGA = "A0:BDI";
const LUSAKA = "A0:ZMB";
const HARARE = "A0:ZWE";
const WINDHOEK = "A0:NAM";
const PRETORIA = "A0:ZAF";
const MBABANE = "A0:SWZ";
const ANTANANARIVO = "A0:MDG";
const LUANDA = "A0:AGO";

describe.skipIf(!hasSources())("africa 1880 to 1944, slices 10c and 10d", () => {
  test("the slice's atoms have exactly one holder, or no state recorded, on every 31 December from 1880 to 1944", () => {
    const atoms = realAtoms().filter((a) => UNITS.includes(a.parent));
    // 30 whole-country atoms with Cameroon's 10 provinces.
    expect(atoms).toHaveLength(40);
    const ids = new Set(atoms.map((a) => a.id));
    const periods = realPeriods()
      .map((p) => ({ ...p, atoms: p.atoms.filter((id) => ids.has(id)) }))
      .filter((p) => p.atoms.length > 0);
    const noState = noStateEntries()
      .map((e) => ({ ...e, atoms: e.atoms.filter((id) => ids.has(id)) }))
      .filter((e) => e.atoms.length > 0);
    expect(describeProblems(checkCoverage(periods, atoms, [], 1880, 1944, noState))).toBe("");
  });

  test("Chad: no state recorded until France held most of it with Wadai in 1909", () => {
    expect(of(1900, NDJAMENA)).toBeUndefined();
    expect(of(1909, NDJAMENA)).toEqual(under("chad", "Chad", "france"));
  });

  test("Cameroon: German from 1884, occupied in 1916, French and British mandates from 1922", () => {
    expect(of(1880, YAOUNDE)).toBeUndefined();
    expect(of(1900, YAOUNDE)).toEqual(under("cameroon", "Kamerun", "germany"));
    expect(of(1916, YAOUNDE)).toEqual(occ("cameroon", "Kamerun", "france"));
    expect(of(1916, BUEA)).toEqual(occ("cameroon", "Kamerun", "united-kingdom"));
    expect(of(1925, YAOUNDE)).toEqual(under("cameroon", "French Cameroons", "france"));
    expect(of(1925, BUEA)).toEqual(under("southern-cameroons", "British Cameroons", "united-kingdom"));
  });

  test("Congo: the Free State from 1885, the Belgian Congo from 1908", () => {
    expect(of(1880, KINSHASA)).toBeUndefined();
    expect(of(1890, KINSHASA)).toEqual(own("dr-congo", "Congo Free State"));
    expect(of(1910, KINSHASA)).toEqual(under("dr-congo", "Belgian Congo", "belgium"));
  });

  test("Spanish Guinea from the convention of 1900", () => {
    expect(of(1899, MALABO)).toBeUndefined();
    expect(of(1900, MALABO)).toEqual(under("equatorial-guinea", "Spanish Guinea", "spain"));
  });

  test("Kenya: the East Africa Protectorate from 1895, Kenya from 1920", () => {
    expect(of(1890, NAIROBI)).toBeUndefined();
    expect(of(1900, NAIROBI)).toEqual(under("kenya", "East Africa Protectorate", "united-kingdom"));
    expect(of(1925, NAIROBI)).toEqual(under("kenya", "Kenya", "united-kingdom"));
  });

  test("German East Africa, occupied in 1916, then the mandates", () => {
    expect(of(1900, DAR_ES_SALAAM)).toEqual(under("german-east-africa", "German East Africa", "germany"));
    expect(of(1917, DAR_ES_SALAAM)).toEqual(occ("german-east-africa", "German East Africa", "united-kingdom"));
    expect(of(1925, DAR_ES_SALAAM)).toEqual(under("tanganyika", "Tanganyika Territory", "united-kingdom"));
    expect(of(1900, KIGALI)).toEqual(own("rwanda", "Rwanda"));
    expect(of(1910, KIGALI)).toEqual(under("german-east-africa", "German East Africa", "germany"));
    expect(of(1880, GITEGA)).toEqual(own("burundi", "Burundi"));
    expect(of(1916, GITEGA)).toEqual(occ("german-east-africa", "German East Africa", "belgium"));
    expect(of(1925, KIGALI)).toEqual(under("ruanda-urundi", "Ruanda-Urundi", "belgium"));
  });

  test("the Rhodesias and Nyasaland", () => {
    expect(of(1880, HARARE)).toEqual(own("matabeleland", "Matabeleland"));
    expect(of(1895, HARARE)).toEqual(under("zimbabwe", "Rhodesia", "united-kingdom"));
    expect(of(1930, HARARE)).toEqual(under("zimbabwe", "Southern Rhodesia", "united-kingdom"));
    expect(of(1880, LUSAKA)).toBeUndefined();
    expect(of(1930, LUSAKA)).toEqual(under("zambia", "Northern Rhodesia", "united-kingdom"));
  });

  test("South Africa: the atom follows the British colonies to the Union of 1910; South West Africa", () => {
    // The Boer republics were the smaller part of the one South Africa atom, so they are not drawn.
    expect(of(1900, PRETORIA)).toEqual(under("south-africa", "Cape Colony", "united-kingdom"));
    expect(of(1910, PRETORIA)).toEqual(own("south-africa", "Union of South Africa"));
    expect(of(1900, WINDHOEK)).toEqual(under("namibia", "German South West Africa", "germany"));
    expect(of(1915, WINDHOEK)).toEqual(occ("namibia", "South West Africa", "south-africa"));
    expect(of(1925, WINDHOEK)).toEqual(under("namibia", "South West Africa", "south-africa"));
    expect(of(1890, MBABANE)).toEqual(own("eswatini", "Swaziland"));
    expect(of(1910, MBABANE)).toEqual(under("eswatini", "Swaziland", "united-kingdom"));
  });

  test("Madagascar: the Merina kingdom to 1895, French, British-occupied at the end of 1942", () => {
    expect(of(1890, ANTANANARIVO)).toEqual(own("madagascar", "Madagascar"));
    expect(of(1900, ANTANANARIVO)).toEqual(under("madagascar", "Madagascar", "france"));
    expect(of(1942, ANTANANARIVO)).toEqual(occ("madagascar", "Madagascar", "united-kingdom"));
    expect(of(1943, ANTANANARIVO)).toEqual(under("madagascar", "Madagascar", "france"));
    expect(of(1880, LUANDA)).toEqual(under("angola", "Angola", "portugal"));
  });
});
