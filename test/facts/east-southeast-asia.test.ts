// Fact tests for the East and Southeast Asia rows of data/periods.csv (Task 6c, second half): dated facts from the task brief and from the research, and full coverage of the whole asia-middle-east region (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources } from "../../src/real.ts";
import { exists, holder, label, regionCoverage } from "./helpers.ts";

/** Polity and ruler together, so a fact about a ruler cannot pass on the wrong polity. */
function held(year: number, atom: string): { polity: string; ruler: string | null } | undefined {
  const h = holder(year, atom);
  return h === undefined ? undefined : { polity: h.polity, ruler: h.ruler };
}

describe.skipIf(!hasSources())("east and southeast asia facts", () => {
  test("the brief's facts", () => {
    expect(exists(1975, "vietnam-south")).toBe(true);
    expect(exists(1976, "vietnam")).toBe(true);
    expect(exists(1976, "vietnam-south")).toBe(false);
    expect(exists(2001, "timor-leste")).toBe(false);
    expect(exists(2002, "timor-leste")).toBe(true);
  });

  test("China, Taiwan and Tibet", () => {
    expect(held(1948, "A1:CHN:CN-BJ")).toEqual({ polity: "china", ruler: null });
    expect(holder(1948, "A1:CHN:CN-BJ")?.name).toBe("Republic of China");
    expect(holder(1949, "A1:CHN:CN-BJ")?.name).toBe("People's Republic of China");
    expect(held(1949, "A1:CHN:CN-XJ")).toEqual({ polity: "china", ruler: null });
    expect(held(1945, "A0:TWN")).toEqual({ polity: "china", ruler: null });
    expect(held(1948, "A0:TWN")).toEqual({ polity: "china", ruler: null });
    expect(held(1949, "A0:TWN")).toEqual({ polity: "taiwan", ruler: null });
    expect(held(1950, "A1:CHN:CN-XZ")).toEqual({ polity: "tibet", ruler: null });
    expect(held(1951, "A1:CHN:CN-XZ")).toEqual({ polity: "china", ruler: null });
  });

  test("Hong Kong and Macau", () => {
    expect(held(1945, "A0:HKG")).toEqual({ polity: "hong-kong", ruler: "united-kingdom" });
    expect(held(1996, "A0:HKG")).toEqual({ polity: "hong-kong", ruler: "united-kingdom" });
    expect(held(1997, "A0:HKG")).toEqual({ polity: "china", ruler: null });
    expect(held(1998, "A0:MAC")).toEqual({ polity: "macau", ruler: "portugal" });
    expect(held(1999, "A0:MAC")).toEqual({ polity: "china", ruler: null });
  });

  test("Japan, Mongolia and Thailand hold their land throughout", () => {
    expect(held(1945, "A0:JPN")?.polity).toBe("japan");
    expect(held(1945, "A0:MNG")).toEqual({ polity: "mongolia", ruler: null });
    expect(held(1945, "A0:THA")).toEqual({ polity: "thailand", ruler: null });
    expect(holder(1948, "A0:THA")?.name).toBe("Siam");
    expect(holder(1949, "A0:THA")?.name).toBe("Thailand");
  });

  test("Japan is under the Allied Powers from the surrender of 2 September 1945 until 28 April 1952", () => {
    expect(holder(1945, "A0:JPN")).toEqual({ polity: "japan", name: "Japan", ruler: "allies", occupied: true });
    expect(label(1951, "A0:JPN")).toEqual({ name: "Japan", ruler: "Allied Powers", occupied: true });
    expect(label(1952, "A0:JPN")).toEqual({ name: "Japan", ruler: null });
    // since the seam fix (Peter, 9 December 2026) the South Seas Mandate is United States-occupied from the surrender to the trusteeship, not Japan's
    expect(label(1946, "A0:PLW")).toEqual({ name: "South Seas Mandate", ruler: "United States", occupied: true });
  });

  test("Korea: occupied in two zones, then two states", () => {
    expect(held(1945, "A0:KOR")).toEqual({ polity: "korea-occupied", ruler: "united-states" });
    expect(held(1947, "A0:PRK")).toEqual({ polity: "korea-occupied", ruler: "ussr" });
    expect(label(1947, "A0:KOR")).toEqual({ name: "Korea", ruler: "United States", occupied: true });
    expect(label(1947, "A0:PRK")).toEqual({ name: "Korea", ruler: "Soviet Union", occupied: true });
    expect(held(1948, "A0:KOR")).toEqual({ polity: "korea-south", ruler: null });
    expect(held(1948, "A0:PRK")).toEqual({ polity: "korea-north", ruler: null });
    expect(exists(1948, "korea-occupied")).toBe(false);
  });

  test("the Philippines", () => {
    expect(held(1945, "A0:PHL")).toEqual({ polity: "philippines", ruler: "united-states" });
    expect(held(1946, "A0:PHL")).toEqual({ polity: "philippines", ruler: null });
  });

  test("Indochina", () => {
    expect(held(1952, "A0:LAO")).toEqual({ polity: "laos", ruler: "france" });
    expect(held(1953, "A0:LAO")).toEqual({ polity: "laos", ruler: null });
    expect(held(1952, "A0:KHM")).toEqual({ polity: "cambodia", ruler: "france" });
    expect(holder(1969, "A0:KHM")?.name).toBe("Cambodia");
    expect(holder(1970, "A0:KHM")?.name).toBe("Khmer Republic");
    expect(holder(1975, "A0:KHM")?.name).toBe("Cambodia");
    expect(held(1975, "A0:KHM")).toEqual({ polity: "cambodia", ruler: null });
    expect(held(1953, "A0:KHM")).toEqual({ polity: "cambodia", ruler: null });
    expect(held(1953, "A1:VNM:VN-HN")).toEqual({ polity: "vietnam", ruler: "france" });
    expect(held(1953, "A1:VNM:VN-SG")).toEqual({ polity: "vietnam", ruler: "france" });
    expect(held(1954, "A1:VNM:VN-HN")).toEqual({ polity: "vietnam-north", ruler: null });
    expect(held(1954, "A1:VNM:VN-24")).toEqual({ polity: "vietnam-north", ruler: null });
    expect(held(1954, "A1:VNM:VN-25")).toEqual({ polity: "vietnam-south", ruler: null });
    expect(held(1975, "A1:VNM:VN-SG")).toEqual({ polity: "vietnam-south", ruler: null });
    expect(held(1976, "A1:VNM:VN-SG")).toEqual({ polity: "vietnam", ruler: null });
    expect(held(1976, "A1:VNM:VN-HN")).toEqual({ polity: "vietnam", ruler: null });
    expect(exists(1976, "vietnam-north")).toBe(false);
  });

  test("Burma and Myanmar", () => {
    expect(held(1947, "A0:MMR")).toEqual({ polity: "myanmar", ruler: "united-kingdom" });
    expect(held(1948, "A0:MMR")).toEqual({ polity: "myanmar", ruler: null });
    expect(holder(1988, "A0:MMR")?.name).toBe("Burma");
    expect(holder(1989, "A0:MMR")?.name).toBe("Myanmar");
  });

  test("Malaya, Borneo, Singapore and Malaysia", () => {
    expect(held(1956, "A1:MYS:MY-10")).toEqual({ polity: "malaya", ruler: "united-kingdom" });
    expect(held(1957, "A1:MYS:MY-10")).toEqual({ polity: "malaya", ruler: null });
    expect(held(1962, "A1:MYS:MY-10")).toEqual({ polity: "malaya", ruler: null });
    expect(held(1963, "A1:MYS:MY-10")).toEqual({ polity: "malaysia", ruler: null });
    expect(held(1962, "A1:MYS:MY-12")).toEqual({ polity: "north-borneo", ruler: "united-kingdom" });
    expect(held(1963, "A1:MYS:MY-12")).toEqual({ polity: "malaysia", ruler: null });
    expect(held(1962, "A1:MYS:MY-13")).toEqual({ polity: "sarawak", ruler: "united-kingdom" });
    expect(held(1963, "A1:MYS:MY-13")).toEqual({ polity: "malaysia", ruler: null });
    expect(held(1962, "A0:SGP")).toEqual({ polity: "singapore", ruler: "united-kingdom" });
    expect(held(1964, "A0:SGP")).toEqual({ polity: "malaysia", ruler: null });
    expect(held(1965, "A0:SGP")).toEqual({ polity: "singapore", ruler: null });
    expect(held(1983, "A0:BRN")).toEqual({ polity: "brunei", ruler: "united-kingdom" });
    expect(held(1984, "A0:BRN")).toEqual({ polity: "brunei", ruler: null });
  });

  test("Indonesia and western New Guinea", () => {
    expect(held(1948, "A1:IDN:ID-JK")).toEqual({ polity: "indonesia", ruler: "netherlands" });
    expect(held(1949, "A1:IDN:ID-JK")).toEqual({ polity: "indonesia", ruler: null });
    expect(held(1961, "A1:IDN:ID-PA")).toEqual({ polity: "netherlands-new-guinea", ruler: "netherlands" });
    expect(held(1962, "A1:IDN:ID-PB")).toEqual({ polity: "west-new-guinea-un", ruler: null });
    expect(held(1963, "A1:IDN:ID-PA")).toEqual({ polity: "indonesia", ruler: null });
  });

  test("East Timor's four holders", () => {
    expect(held(1974, "A0:TLS")).toEqual({ polity: "timor-leste", ruler: "portugal" });
    expect(held(1975, "A0:TLS")).toEqual({ polity: "indonesia", ruler: null });
    expect(held(1998, "A0:TLS")).toEqual({ polity: "indonesia", ruler: null });
    expect(held(1999, "A0:TLS")).toEqual({ polity: "east-timor-un", ruler: null });
    expect(held(2001, "A0:TLS")).toEqual({ polity: "east-timor-un", ruler: null });
    expect(held(2002, "A0:TLS")).toEqual({ polity: "timor-leste", ruler: null });
  });

  test("the whole region is covered on every 31 December", () => {
    expect(regionCoverage("asia-middle-east")).toEqual([]);
  });
});
