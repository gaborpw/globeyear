// Fact tests for the africa rows of data/periods.csv: dated facts from the task brief and from the research, and full coverage of the region (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources } from "../../src/real.ts";
import { lastFullYear } from "../../src/years.ts";
import { exists, holder, regionCoverage } from "./helpers.ts";

describe.skipIf(!hasSources())("africa facts", () => {
  test("the brief's facts", () => {
    expect(holder(1959, "A0:NGA")?.polity).toBe("nigeria");
    expect(holder(1959, "A0:NGA")?.ruler).toBe("united-kingdom");
    expect(holder(1960, "A0:NGA")?.polity).toBe("nigeria");
    expect(holder(1960, "A0:NGA")?.ruler).toBeNull();
    expect(exists(1992, "eritrea")).toBe(false);
    expect(exists(1993, "eritrea")).toBe(true);
    expect(exists(2010, "south-sudan")).toBe(false);
    expect(exists(2011, "south-sudan")).toBe(true);
    expect(exists(1959, "uar")).toBe(true);
    expect(exists(1962, "uar")).toBe(false);
    expect(holder(1989, "A0:NAM")?.polity).toBe("namibia");
    expect(holder(1989, "A0:NAM")?.ruler).toBe("south-africa");
    expect(holder(1990, "A0:NAM")?.polity).toBe("namibia");
    expect(holder(1990, "A0:NAM")?.ruler).toBeNull();
  });

  test("North Africa: Libya, Tunisia, Algeria and Egypt", () => {
    expect(holder(1946, "A0:LBY")?.ruler).toBe("italy");
    expect(holder(1948, "A0:LBY")?.ruler).toBe("united-kingdom");
    expect(holder(1950, "A0:LBY")?.ruler).toBe("united-kingdom");
    expect(holder(1951, "A0:LBY")?.ruler).toBeNull();
    expect(holder(1955, "A0:TUN")?.ruler).toBe("france");
    expect(holder(1956, "A0:TUN")?.ruler).toBeNull();
    expect(holder(1961, "A0:DZA")?.ruler).toBe("france");
    expect(holder(1962, "A0:DZA")?.polity).toBe("algeria");
    expect(holder(1962, "A0:DZA")?.ruler).toBeNull();
    expect(holder(1957, "A0:EGY")?.polity).toBe("egypt");
    expect(holder(1958, "A0:EGY")?.polity).toBe("uar");
    expect(holder(1961, "A0:EGY")?.polity).toBe("egypt");
  });

  test("Morocco's two protectorates end in 1956; Spain leaves Western Sahara in 1976", () => {
    expect(holder(1955, "A1:MAR:MA-07")?.ruler).toBe("france");
    expect(holder(1955, "A1:MAR:MA-01")?.ruler).toBe("spain");
    expect(holder(1956, "A1:MAR:MA-01")?.polity).toBe("morocco");
    expect(holder(1956, "A1:MAR:MA-01")?.ruler).toBeNull();
    expect(holder(1975, "A0:SAH")?.ruler).toBe("spain");
    expect(holder(1976, "A0:SAH")?.polity).toBe("western-sahara");
    expect(holder(1976, "A0:SAH")?.ruler).toBeNull();
  });

  test("West Africa: Gold Coast, Guinea, Upper Volta", () => {
    expect(holder(1956, "A0:GHA")?.ruler).toBe("united-kingdom");
    expect(holder(1957, "A0:GHA")?.polity).toBe("ghana");
    expect(holder(1957, "A0:GHA")?.ruler).toBeNull();
    expect(holder(1957, "A0:GIN")?.ruler).toBe("france");
    expect(holder(1958, "A0:GIN")?.ruler).toBeNull();
    expect(holder(1983, "A0:BFA")?.name).toBe("Upper Volta");
    expect(holder(1984, "A0:BFA")?.name).toBe("Burkina Faso");
  });

  test("Central Africa: the Congo and the Cameroons", () => {
    expect(holder(1959, "A0:COD")?.ruler).toBe("belgium");
    expect(holder(1960, "A0:COD")?.ruler).toBeNull();
    expect(holder(1972, "A0:COD")?.name).toBe("Zaire");
    expect(holder(1997, "A0:COD")?.name).toBe("Democratic Republic of the Congo");
    expect(holder(1960, "A1:CMR:CM-NW")?.ruler).toBe("united-kingdom");
    expect(holder(1961, "A1:CMR:CM-NW")?.polity).toBe("cameroon");
    expect(holder(1960, "A1:CMR:CM-CE")?.polity).toBe("cameroon");
    expect(holder(1960, "A1:CMR:CM-CE")?.ruler).toBeNull();
  });

  test("East Africa and the Horn", () => {
    expect(holder(1960, "A0:TZA")?.polity).toBe("tanganyika");
    expect(holder(1964, "A0:TZA")?.polity).toBe("tanzania");
    expect(holder(1961, "A0:RWA")?.polity).toBe("ruanda-urundi");
    expect(holder(1962, "A0:RWA")?.polity).toBe("rwanda");
    expect(holder(1962, "A0:BDI")?.polity).toBe("burundi");
    expect(holder(1951, "A0:ERI")?.ruler).toBe("united-kingdom");
    expect(holder(1952, "A0:ERI")?.polity).toBe("ethiopia");
    expect(holder(1959, "A0:SOL")?.ruler).toBe("united-kingdom");
    expect(holder(1960, "A0:SOL")?.polity).toBe("somalia");
    expect(holder(1990, "A0:SOL")?.polity).toBe("somalia");
    expect(holder(1991, "A0:SOL")?.polity).toBe("somaliland");
    expect(holder(2010, "A0:SDS")?.polity).toBe("sudan");
  });

  test("Southern Africa: Portugal's colonies, Rhodesia and the High Commission territories", () => {
    expect(holder(1974, "A0:AGO")?.ruler).toBe("portugal");
    expect(holder(1975, "A0:AGO")?.ruler).toBeNull();
    expect(holder(1974, "A0:MOZ")?.ruler).toBe("portugal");
    expect(holder(1975, "A0:MOZ")?.polity).toBe("mozambique");
    expect(holder(1964, "A0:ZWE")?.ruler).toBe("united-kingdom");
    expect(holder(1965, "A0:ZWE")?.polity).toBe("rhodesia");
    expect(holder(1980, "A0:ZWE")?.polity).toBe("zimbabwe");
    expect(holder(1980, "A0:ZWE")?.ruler).toBeNull();
    expect(holder(1965, "A0:BWA")?.ruler).toBe("united-kingdom");
    expect(holder(1966, "A0:BWA")?.ruler).toBeNull();
    expect(holder(1990, "A0:ZAF")?.polity).toBe("south-africa");
    expect(holder(1990, "A0:ZAF")?.ruler).toBeNull();
  });

  test("islands", () => {
    expect(holder(1964, "A0:IOT")?.polity).toBe("mauritius");
    expect(holder(1965, "A0:IOT")?.polity).toBe("british-indian-ocean-territory");
    expect(holder(1967, "A0:MUS")?.ruler).toBe("united-kingdom");
    expect(holder(1968, "A0:MUS")?.ruler).toBeNull();
    expect(holder(1974, "A0:COM")?.ruler).toBe("france");
    expect(holder(1975, "A0:COM")?.ruler).toBeNull();
  });

  test("the region is covered on every 31 December, except Heard Island", () => {
    // A0:HMD (Heard Island and McDonald Islands) is left unwritten: the day the UK handed it to Australia in 1947 was not found on a page that opened,
    // and its ruler from then, australia, has no row yet (the americas-oceania task writes it). Every other africa atom is covered.
    const years = Array.from({ length: lastFullYear() - 1945 + 1 }, (_, i) => 1945 + i);
    expect(regionCoverage("africa")).toEqual(years.map((year) => ({ year, atom: "A0:HMD", kind: "unclaimed", polities: [] })));
  });
});
