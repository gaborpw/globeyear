// Fact tests for the Americas and Oceania rows of data/periods.csv (Task 6d): dated facts from the task brief and from the research, and full coverage of the americas-oceania region (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources } from "../../src/real.ts";
import { exists, holder, regionCoverage } from "./helpers.ts";

/** Polity and ruler together, so a fact about a ruler cannot pass on the wrong polity. */
function held(year: number, atom: string): { polity: string; ruler: string | null } | undefined {
  const h = holder(year, atom);
  return h === undefined ? undefined : { polity: h.polity, ruler: h.ruler };
}

describe.skipIf(!hasSources())("americas and oceania facts", () => {
  test("the brief's facts", () => {
    expect(held(1948, "A1:CAN:CA-NL")).toEqual({ polity: "newfoundland", ruler: "united-kingdom" });
    expect(held(1949, "A1:CAN:CA-NL")).toEqual({ polity: "canada", ruler: null });
    expect(held(1974, "A0:PNG")).toEqual({ polity: "papua-new-guinea", ruler: "australia" });
    expect(held(1975, "A0:PNG")).toEqual({ polity: "papua-new-guinea", ruler: null });
    expect(held(1980, "A0:BLZ")).toEqual({ polity: "belize", ruler: "united-kingdom" });
    expect(held(1981, "A0:BLZ")).toEqual({ polity: "belize", ruler: null });
  });

  test("North America and Greenland", () => {
    expect(held(1945, "A1:CAN:CA-ON")).toEqual({ polity: "canada", ruler: null });
    expect(held(1945, "A0:USA")).toEqual({ polity: "united-states", ruler: null });
    expect(held(1952, "A0:GRL")).toEqual({ polity: "greenland", ruler: "denmark" });
    expect(held(1953, "A0:GRL")).toEqual({ polity: "denmark", ruler: null });
    expect(held(1975, "A0:SPM")).toEqual({ polity: "saint-pierre-and-miquelon", ruler: "france" });
    expect(held(1976, "A0:SPM")).toEqual({ polity: "france", ruler: null });
    expect(held(2000, "A0:BMU")).toEqual({ polity: "bermuda", ruler: "united-kingdom" });
  });

  test("Central America and the Caribbean", () => {
    expect(holder(1972, "A0:BLZ")?.name).toBe("British Honduras");
    expect(holder(1973, "A0:BLZ")?.name).toBe("Belize");
    expect(held(1961, "A0:JAM")).toEqual({ polity: "jamaica", ruler: "united-kingdom" });
    expect(held(1962, "A0:JAM")).toEqual({ polity: "jamaica", ruler: null });
    expect(held(1961, "A0:TTO")).toEqual({ polity: "trinidad-and-tobago", ruler: "united-kingdom" });
    expect(held(1962, "A0:TTO")).toEqual({ polity: "trinidad-and-tobago", ruler: null });
    expect(held(1972, "A0:BHS")).toEqual({ polity: "bahamas", ruler: "united-kingdom" });
    expect(held(1973, "A0:BHS")).toEqual({ polity: "bahamas", ruler: null });
    expect(held(1982, "A0:KNA")).toEqual({ polity: "saint-kitts-and-nevis", ruler: "united-kingdom" });
    expect(held(1983, "A0:KNA")).toEqual({ polity: "saint-kitts-and-nevis", ruler: null });
    expect(holder(1983, "A0:KNA")?.name).toBe("Saint Kitts and Nevis");
    expect(holder(1986, "A0:KNA")?.name).toBe("Saint Kitts and Nevis");
    expect(holder(1987, "A0:KNA")?.name).toBe("Saint Kitts and Nevis");
    expect(held(1990, "A0:AIA")).toEqual({ polity: "anguilla", ruler: "united-kingdom" });
    expect(held(1953, "A0:CUW")).toEqual({ polity: "curacao", ruler: "netherlands" });
    expect(held(1954, "A0:CUW")).toEqual({ polity: "netherlands", ruler: null });
    expect(held(1945, "A0:BLM")).toEqual({ polity: "saint-barthelemy", ruler: "france" });
    expect(held(1946, "A0:BLM")).toEqual({ polity: "france", ruler: null });
    expect(held(1960, "A0:USG")).toEqual({ polity: "guantanamo-bay", ruler: "united-states" });
    expect(held(1960, "A0:PRI")).toEqual({ polity: "puerto-rico", ruler: "united-states" });
  });

  test("South America", () => {
    expect(held(1965, "A0:GUY")).toEqual({ polity: "guyana", ruler: "united-kingdom" });
    expect(holder(1965, "A0:GUY")?.name).toBe("British Guiana");
    expect(held(1966, "A0:GUY")).toEqual({ polity: "guyana", ruler: null });
    expect(held(1953, "A0:SUR")).toEqual({ polity: "suriname", ruler: "netherlands" });
    expect(held(1954, "A0:SUR")).toEqual({ polity: "netherlands", ruler: null });
    expect(held(1974, "A0:SUR")).toEqual({ polity: "netherlands", ruler: null });
    expect(held(1975, "A0:SUR")).toEqual({ polity: "suriname", ruler: null });
    expect(held(1982, "A0:FLK")).toEqual({ polity: "falkland-islands", ruler: "united-kingdom" });
    expect(held(1945, "A0:BRA")).toEqual({ polity: "brazil", ruler: null });
  });

  test("Australia, New Zealand and their islands", () => {
    expect(held(1946, "A0:HMD")).toEqual({ polity: "heard-island-and-mcdonald-islands", ruler: "united-kingdom" });
    expect(held(1947, "A0:HMD")).toEqual({ polity: "heard-island-and-mcdonald-islands", ruler: "australia" });
    expect(held(1957, "A0:IOA")).toEqual({ polity: "christmas-island", ruler: "united-kingdom" });
    expect(held(1958, "A0:IOA")).toEqual({ polity: "christmas-island", ruler: "australia" });
    expect(held(1950, "A0:NFK")).toEqual({ polity: "norfolk-island", ruler: "australia" });
    expect(held(1945, "A0:AUS")).toEqual({ polity: "australia", ruler: null });
    expect(held(1945, "A0:NZL")).toEqual({ polity: "new-zealand", ruler: null });
  });

  test("the Pacific islands", () => {
    expect(held(1946, "A0:PLW")).toEqual({ polity: "palau", ruler: "united-states" }); // occupied, since the seam fix (Peter, 9 December 2026)
    expect(held(1947, "A0:PLW")).toEqual({ polity: "palau", ruler: "united-states" });
    expect(held(1993, "A0:PLW")).toEqual({ polity: "palau", ruler: "united-states" });
    expect(held(1994, "A0:PLW")).toEqual({ polity: "palau", ruler: null });
    expect(held(1985, "A0:MHL")).toEqual({ polity: "marshall-islands", ruler: "united-states" });
    expect(held(1986, "A0:MHL")).toEqual({ polity: "marshall-islands", ruler: null });
    expect(held(1985, "A0:FSM")).toEqual({ polity: "micronesia", ruler: "united-states" });
    expect(held(1986, "A0:FSM")).toEqual({ polity: "micronesia", ruler: null });
    expect(holder(1985, "A0:MNP")?.name).toBe("Trust Territory of the Pacific Islands");
    expect(held(1985, "A0:MNP")).toEqual({ polity: "northern-mariana-islands", ruler: "united-states" });
    expect(held(1986, "A0:MNP")).toEqual({ polity: "northern-mariana-islands", ruler: "united-states" });
    expect(holder(1986, "A0:MNP")?.name).toBe("Northern Mariana Islands");
    expect(held(1961, "A0:WSM")).toEqual({ polity: "samoa", ruler: "new-zealand" });
    expect(held(1962, "A0:WSM")).toEqual({ polity: "samoa", ruler: null });
    expect(holder(1996, "A0:WSM")?.name).toBe("Western Samoa");
    expect(holder(1997, "A0:WSM")?.name).toBe("Samoa");
    expect(held(1964, "A0:COK")).toEqual({ polity: "cook-islands", ruler: "new-zealand" });
    expect(held(1965, "A0:COK")).toEqual({ polity: "cook-islands", ruler: null });
    expect(held(1967, "A0:NRU")).toEqual({ polity: "nauru", ruler: "australia" });
    expect(held(1968, "A0:NRU")).toEqual({ polity: "nauru", ruler: null });
    expect(held(1969, "A0:FJI")).toEqual({ polity: "fiji", ruler: "united-kingdom" });
    expect(held(1970, "A0:FJI")).toEqual({ polity: "fiji", ruler: null });
    expect(holder(1974, "A0:TUV")?.name).toBe("Gilbert and Ellice Islands");
    expect(held(1975, "A0:TUV")).toEqual({ polity: "tuvalu", ruler: "united-kingdom" });
    expect(held(1978, "A0:TUV")).toEqual({ polity: "tuvalu", ruler: null });
    expect(held(1978, "A0:KIR")).toEqual({ polity: "kiribati", ruler: "united-kingdom" });
    expect(held(1979, "A0:KIR")).toEqual({ polity: "kiribati", ruler: null });
    expect(held(1979, "A0:VUT")).toEqual({ polity: "vanuatu", ruler: "united-kingdom" });
    expect(held(1980, "A0:VUT")).toEqual({ polity: "vanuatu", ruler: null });
    expect(holder(1956, "A0:PYF")?.name).toBe("French Establishments in Oceania");
    expect(holder(1957, "A0:PYF")?.name).toBe("French Polynesia");
    expect(held(2020, "A0:NCL")).toEqual({ polity: "new-caledonia", ruler: "france" });
  });

  test("the whole region is covered", () => {
    expect(regionCoverage("americas-oceania")).toEqual([]);
  });
});
