// Fact tests for the africa rows of data/periods.csv: dated facts from the task brief and from the research, and full coverage of the region (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources } from "../../src/real.ts";
import { exists, holder, regionCoverage } from "./helpers.ts";

/** Polity and ruler together, so a fact about a ruler cannot pass on the wrong polity. */
function held(year: number, atom: string): { polity: string; ruler: string | null } | undefined {
  const h = holder(year, atom);
  return h === undefined ? undefined : { polity: h.polity, ruler: h.ruler };
}

describe.skipIf(!hasSources())("africa facts", () => {
  test("the brief's facts", () => {
    expect(held(1959, "A0:NGA")).toEqual({ polity: "nigeria", ruler: "united-kingdom" });
    expect(held(1960, "A0:NGA")).toEqual({ polity: "nigeria", ruler: null });
    expect(exists(1992, "eritrea")).toBe(false);
    expect(exists(1993, "eritrea")).toBe(true);
    expect(exists(2010, "south-sudan")).toBe(false);
    expect(exists(2011, "south-sudan")).toBe(true);
    expect(exists(1959, "uar")).toBe(true);
    expect(exists(1962, "uar")).toBe(false);
    expect(held(1989, "A0:NAM")).toEqual({ polity: "namibia", ruler: "south-africa" });
    expect(held(1990, "A0:NAM")).toEqual({ polity: "namibia", ruler: null });
  });

  test("North Africa: Libya, Tunisia, Algeria and Egypt", () => {
    // British-occupied until the Treaty of Peace with Italy took effect on 15 September 1947, not Italian again (Peter, 9 December 2026)
    expect(held(1946, "A0:LBY")).toEqual({ polity: "libya", ruler: "united-kingdom" });
    expect(held(1948, "A0:LBY")).toEqual({ polity: "libya", ruler: "united-kingdom" });
    expect(held(1950, "A0:LBY")).toEqual({ polity: "libya", ruler: "united-kingdom" });
    expect(held(1951, "A0:LBY")).toEqual({ polity: "libya", ruler: null });
    expect(held(1955, "A0:TUN")).toEqual({ polity: "tunisia", ruler: "france" });
    expect(held(1956, "A0:TUN")).toEqual({ polity: "tunisia", ruler: null });
    expect(held(1961, "A0:DZA")).toEqual({ polity: "algeria", ruler: "france" });
    expect(held(1962, "A0:DZA")).toEqual({ polity: "algeria", ruler: null });
    expect(held(1957, "A0:EGY")).toEqual({ polity: "egypt", ruler: null });
    expect(held(1958, "A0:EGY")).toEqual({ polity: "uar", ruler: null });
    expect(held(1961, "A0:EGY")).toEqual({ polity: "egypt", ruler: null });
  });

  test("Morocco's two protectorates end in 1956; Spain leaves Western Sahara in 1976", () => {
    expect(held(1955, "A1:MAR:MA-07")).toEqual({ polity: "morocco", ruler: "france" });
    expect(held(1956, "A1:MAR:MA-07")).toEqual({ polity: "morocco", ruler: null });
    expect(held(1955, "A1:MAR:MA-01")).toEqual({ polity: "morocco", ruler: "spain" });
    expect(held(1956, "A1:MAR:MA-01")).toEqual({ polity: "morocco", ruler: null });
    expect(held(1975, "A0:SAH")).toEqual({ polity: "spanish-sahara", ruler: "spain" });
    expect(held(1976, "A0:SAH")).toEqual({ polity: "western-sahara", ruler: null });
  });

  test("Western Sahara's provinces after Spain: Morocco in the north, Mauritania in the south until 1979", () => {
    expect(held(1975, "A1:MAR:MA-15")).toEqual({ polity: "spanish-sahara", ruler: "spain" });
    expect(held(1975, "A1:MAR:MA-16")).toEqual({ polity: "spanish-sahara", ruler: "spain" });
    expect(held(1976, "A1:MAR:MA-15")).toEqual({ polity: "morocco", ruler: null });
    expect(held(1976, "A1:MAR:MA-16")).toEqual({ polity: "mauritania", ruler: null });
    expect(held(1978, "A1:MAR:MA-16")).toEqual({ polity: "mauritania", ruler: null });
    expect(held(1979, "A1:MAR:MA-16")).toEqual({ polity: "morocco", ruler: null });
  });

  test("West Africa: Gold Coast, Guinea, Upper Volta", () => {
    expect(held(1956, "A0:GHA")).toEqual({ polity: "ghana", ruler: "united-kingdom" });
    expect(held(1957, "A0:GHA")).toEqual({ polity: "ghana", ruler: null });
    expect(held(1957, "A0:GIN")).toEqual({ polity: "guinea", ruler: "france" });
    expect(held(1958, "A0:GIN")).toEqual({ polity: "guinea", ruler: null });
    expect(held(1946, "A0:BFA")).toEqual({ polity: "cote-d-ivoire", ruler: "france" });
    expect(held(1947, "A0:BFA")).toEqual({ polity: "burkina-faso", ruler: "france" });
    expect(holder(1983, "A0:BFA")?.name).toBe("Upper Volta");
    expect(holder(1984, "A0:BFA")?.name).toBe("Burkina Faso");
  });

  test("Central Africa: the Congo and the Cameroons", () => {
    expect(held(1959, "A0:COD")).toEqual({ polity: "dr-congo", ruler: "belgium" });
    expect(held(1960, "A0:COD")).toEqual({ polity: "dr-congo", ruler: null });
    expect(holder(1972, "A0:COD")?.name).toBe("Zaire");
    expect(holder(1997, "A0:COD")?.name).toBe("Democratic Republic of the Congo");
    expect(held(1960, "A1:CMR:CM-NW")).toEqual({ polity: "southern-cameroons", ruler: "united-kingdom" });
    expect(held(1961, "A1:CMR:CM-NW")).toEqual({ polity: "cameroon", ruler: null });
    expect(held(1959, "A1:CMR:CM-CE")).toEqual({ polity: "cameroon", ruler: "france" });
    expect(held(1960, "A1:CMR:CM-CE")).toEqual({ polity: "cameroon", ruler: null });
  });

  test("East Africa and the Horn", () => {
    expect(held(1960, "A0:TZA")).toEqual({ polity: "tanganyika", ruler: "united-kingdom" });
    expect(held(1961, "A0:TZA")).toEqual({ polity: "tanganyika", ruler: null });
    expect(held(1964, "A0:TZA")).toEqual({ polity: "tanzania", ruler: null });
    expect(held(1961, "A0:RWA")).toEqual({ polity: "ruanda-urundi", ruler: "belgium" });
    expect(held(1962, "A0:RWA")).toEqual({ polity: "rwanda", ruler: null });
    expect(held(1962, "A0:BDI")).toEqual({ polity: "burundi", ruler: null });
    expect(held(1946, "A0:ERI")).toEqual({ polity: "eritrea", ruler: "united-kingdom" });
    expect(held(1946, "A0:SOM")).toEqual({ polity: "somalia", ruler: "united-kingdom" });
    expect(held(1950, "A0:SOM")).toEqual({ polity: "somalia", ruler: "italy" });
    expect(held(1951, "A0:ERI")).toEqual({ polity: "eritrea", ruler: "united-kingdom" });
    expect(held(1952, "A0:ERI")).toEqual({ polity: "ethiopia", ruler: null });
    expect(held(1959, "A0:SOL")).toEqual({ polity: "somaliland", ruler: "united-kingdom" });
    expect(held(1960, "A0:SOL")).toEqual({ polity: "somalia", ruler: null });
    expect(held(1990, "A0:SOL")).toEqual({ polity: "somalia", ruler: null });
    expect(held(1991, "A0:SOL")).toEqual({ polity: "somaliland", ruler: null });
    expect(held(2010, "A0:SDS")).toEqual({ polity: "sudan", ruler: null });
  });

  test("Southern Africa: Portugal's colonies, Rhodesia and the High Commission territories", () => {
    expect(held(1974, "A0:AGO")).toEqual({ polity: "angola", ruler: "portugal" });
    expect(held(1975, "A0:AGO")).toEqual({ polity: "angola", ruler: null });
    expect(held(1974, "A0:MOZ")).toEqual({ polity: "mozambique", ruler: "portugal" });
    expect(held(1975, "A0:MOZ")).toEqual({ polity: "mozambique", ruler: null });
    expect(held(1964, "A0:ZWE")).toEqual({ polity: "zimbabwe", ruler: "united-kingdom" });
    expect(held(1965, "A0:ZWE")).toEqual({ polity: "rhodesia", ruler: null });
    expect(held(1978, "A0:ZWE")).toEqual({ polity: "rhodesia", ruler: null });
    expect(held(1979, "A0:ZWE")).toEqual({ polity: "zimbabwe", ruler: "united-kingdom" });
    expect(held(1980, "A0:ZWE")).toEqual({ polity: "zimbabwe", ruler: null });
    expect(held(1965, "A0:BWA")).toEqual({ polity: "botswana", ruler: "united-kingdom" });
    expect(held(1966, "A0:BWA")).toEqual({ polity: "botswana", ruler: null });
    expect(held(1990, "A0:ZAF")).toEqual({ polity: "south-africa", ruler: null });
  });

  test("islands", () => {
    expect(held(1964, "A0:IOT")).toEqual({ polity: "mauritius", ruler: "united-kingdom" });
    expect(held(1965, "A0:IOT")).toEqual({ polity: "british-indian-ocean-territory", ruler: "united-kingdom" });
    expect(held(1967, "A0:MUS")).toEqual({ polity: "mauritius", ruler: "united-kingdom" });
    expect(held(1968, "A0:MUS")).toEqual({ polity: "mauritius", ruler: null });
    expect(held(1974, "A0:COM")).toEqual({ polity: "comoros", ruler: "france" });
    expect(held(1975, "A0:COM")).toEqual({ polity: "comoros", ruler: null });
    expect(held(1954, "A0:ATF")).toEqual({ polity: "madagascar", ruler: "france" });
    expect(held(1955, "A0:ATF")).toEqual({ polity: "french-southern-lands", ruler: "france" });
  });

  test("the region is covered on every 31 December", () => {
    expect(regionCoverage("africa")).toEqual([]);
  });
});
