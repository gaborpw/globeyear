// Fact tests for the 1880 to 1944 rows of americas-oceania (work item 12, docs/1880-1944-plan.md): the Americas, Greenland, Australia, New
// Zealand and the Pacific islands, written under Peter's majority rule of 9 December 2026 (each atom goes to whoever held most of it on
// 31 December). These rows complete the region, so americas-oceania is in REGIONS_FROM_EARLIEST and its coverage gate
// (test/facts/americas-oceania.test.ts) starts in 1880. About two key years per country (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources } from "../../src/real.ts";
import { REGIONS_FROM_EARLIEST, coverageFrom } from "../../src/years.ts";
import { holder } from "./helpers.ts";

const of = (year: number, atom: string) => {
  const h = holder(year, atom);
  return h && { polity: h.polity, ruler: h.ruler, occupied: h.occupied };
};
const own = (polity: string) => ({ polity, ruler: null, occupied: false });
const under = (polity: string, ruler: string) => ({ polity, ruler, occupied: false });
const occ = (polity: string, ruler: string) => ({ polity, ruler, occupied: true });

const HONOLULU = "A0:USA~hawaii";
const PANAMA = "A0:PAN";
const HAVANA = "A0:CUB";
const SAN_JUAN = "A0:PRI";
const SYDNEY = "A0:AUS";
const WELLINGTON = "A0:NZL";
const ST_JOHNS = "A1:CAN:CA-NL";
const RABAUL = "A0:PNG~german-new-guinea";
const APIA = "A0:WSM";

describe.skipIf(!hasSources())("americas and oceania 1880 to 1944", () => {
  test("the region is complete, so its gate starts in 1880", () => {
    expect(REGIONS_FROM_EARLIEST).toContain("americas-oceania");
    expect(coverageFrom("americas-oceania")).toBe(1880);
  });

  test("Hawaii: a kingdom, then a republic, then the United States from 1898", () => {
    expect(of(1890, HONOLULU)).toEqual(own("hawaii"));
    expect(holder(1895, HONOLULU)?.name).toBe("Republic of Hawaii");
    expect(of(1900, HONOLULU)).toEqual(own("united-states"));
    expect(of(1944, HONOLULU)).toEqual(own("united-states"));
  });

  test("Panama: part of Colombia until 3 November 1903", () => {
    expect(of(1900, PANAMA)).toEqual(own("colombia"));
    expect(of(1905, PANAMA)).toEqual(own("panama"));
  });

  test("Cuba and Puerto Rico: Spain until 1898, then the US occupations of Cuba", () => {
    expect(of(1895, HAVANA)).toEqual(under("cuba", "spain"));
    expect(of(1900, HAVANA)).toEqual(occ("cuba", "united-states"));
    expect(of(1903, HAVANA)).toEqual(own("cuba"));
    expect(of(1907, HAVANA)).toEqual(occ("cuba", "united-states"));
    expect(of(1910, HAVANA)).toEqual(own("cuba"));
    expect(of(1895, SAN_JUAN)).toEqual(under("puerto-rico", "spain"));
    expect(of(1898, SAN_JUAN)).toEqual(under("puerto-rico", "united-states"));
    expect(of(1902, "A0:USG")).toEqual(own("cuba"));
    expect(of(1903, "A0:USG")).toEqual(under("guantanamo-bay", "united-states"));
  });

  test("Haiti and the Dominican Republic under US occupation", () => {
    expect(of(1914, "A0:HTI")).toEqual(own("haiti"));
    expect(of(1920, "A0:HTI")).toEqual(occ("haiti", "united-states"));
    expect(of(1935, "A0:HTI")).toEqual(own("haiti"));
    expect(of(1920, "A0:DOM")).toEqual(occ("dominican-republic", "united-states"));
    expect(of(1925, "A0:DOM")).toEqual(own("dominican-republic"));
  });

  test("Australia: one holder, the British colonies, until the Commonwealth of 1901", () => {
    expect(of(1900, SYDNEY)).toEqual(under("australia", "united-kingdom"));
    expect(of(1901, SYDNEY)).toEqual(own("australia"));
    expect(of(1906, WELLINGTON)).toEqual(under("new-zealand", "united-kingdom"));
    expect(of(1907, WELLINGTON)).toEqual(own("new-zealand"));
  });

  test("Canada, Newfoundland and the Danish West Indies", () => {
    expect(of(1880, "A1:CAN:CA-ON")).toEqual(own("canada"));
    expect(of(1880, ST_JOHNS)).toEqual(under("newfoundland", "united-kingdom"));
    expect(of(1940, ST_JOHNS)).toEqual(under("newfoundland", "united-kingdom"));
    expect(of(1916, "A0:VIR")).toEqual(under("us-virgin-islands", "denmark"));
    expect(of(1917, "A0:VIR")).toEqual(under("us-virgin-islands", "united-states"));
  });

  test("the border pieces: Acre, Leticia and El Oro", () => {
    expect(of(1900, "A0:BRA~acre-north")).toEqual(own("bolivia"));
    expect(of(1903, "A0:BRA~acre-north")).toEqual(own("brazil"));
    expect(of(1903, "A0:BRA~acre-south")).toEqual(own("brazil"));
    expect(of(1920, "A0:COL~leticia")).toEqual(own("peru"));
    expect(of(1932, "A0:COL~leticia")).toEqual(occ("colombia", "peru"));
    expect(of(1934, "A0:COL~leticia")).toEqual(own("colombia"));
    expect(of(1941, "A0:ECU~el-oro")).toEqual(occ("ecuador", "peru"));
    expect(of(1942, "A0:ECU~el-oro")).toEqual(own("ecuador"));
  });

  test("Leticia: Peru holds it until the transfer of August 1930, though the treaty was in force from 1928", () => {
    // FRUS 1933 vol. IV, doc. 518: the demarcation ended in August 1930, when the territories were transferred to Colombia.
    const LETICIA = "A0:COL~leticia";
    for (const year of [1927, 1928, 1929]) {
      expect(of(year, LETICIA)).toEqual(own("peru"));
      expect(holder(year, LETICIA)?.name).toBe("Peru");
    }
    for (const year of [1930, 1931]) {
      expect(of(year, LETICIA)).toEqual(own("colombia"));
      expect(holder(year, LETICIA)?.name).toBe("Colombia");
    }
    expect(of(1932, LETICIA)).toEqual(occ("colombia", "peru"));
    expect(holder(1932, LETICIA)?.name).toBe("Colombia");
    expect(of(1933, LETICIA)).toEqual(own("colombia"));
    expect(of(1944, LETICIA)).toEqual(own("colombia"));
  });

  test("the German Pacific to 1914, then Australia, New Zealand and Japan", () => {
    expect(holder(1880, RABAUL)).toBeUndefined();
    expect(of(1900, RABAUL)).toEqual(under("papua-new-guinea", "germany"));
    expect(of(1915, RABAUL)).toEqual(occ("papua-new-guinea", "australia"));
    expect(of(1925, RABAUL)).toEqual(under("papua-new-guinea", "australia"));
    expect(of(1910, APIA)).toEqual(under("samoa", "germany"));
    expect(of(1915, APIA)).toEqual(occ("samoa", "new-zealand"));
    expect(of(1925, APIA)).toEqual(under("samoa", "new-zealand"));
    expect(of(1910, "A0:FSM")).toEqual(under("micronesia", "germany"));
    expect(of(1925, "A0:FSM")).toEqual(under("micronesia", "japan"));
    expect(of(1910, "A0:SLB~northern-solomons")).toEqual(under("solomon-islands", "united-kingdom"));
  });

  test("the Japanese occupations on 31 December, 1941 to 1944", () => {
    expect(of(1941, "A0:GUM")).toEqual(occ("guam", "japan"));
    expect(of(1944, "A0:GUM")).toEqual(under("guam", "united-states"));
    expect(of(1943, "A0:NRU")).toEqual(occ("nauru", "japan"));
    expect(of(1943, "A0:MHL")).toEqual(under("marshall-islands", "japan"));
    expect(of(1944, "A0:MHL")).toEqual(occ("marshall-islands", "united-states"));
    // still United States-occupied, not Japan's again, until the trusteeship of 18 July 1947 (Peter, 9 December 2026)
    expect(of(1945, "A0:MHL")).toEqual(occ("marshall-islands", "united-states"));
    expect(of(1946, "A0:MHL")).toEqual(occ("marshall-islands", "united-states"));
    // the rest of the South Seas Mandate too: Japan had ceased to exercise any authority there (the trusteeship agreement's preamble)
    for (const [atom, polity] of [["A0:PLW", "palau"], ["A0:FSM", "micronesia"], ["A0:MNP", "northern-mariana-islands"]] as const) {
      expect(of(1945, atom)).toEqual(occ(polity, "united-states"));
      expect(of(1947, atom)).toEqual(under(polity, "united-states"));
    }
    expect(of(1944, "A0:MNP")).toEqual(under("northern-mariana-islands", "japan"));
  });
});
