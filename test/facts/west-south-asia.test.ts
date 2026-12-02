// Fact tests for the West and South Asia rows of data/periods.csv (Task 6c, first half): dated facts from the task brief and from the research, and full coverage of this half's atoms (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources } from "../../src/real.ts";
import { exists, holder, regionCoverage } from "./helpers.ts";

// The parent country codes of this half of asia-middle-east. East and Southeast Asia, the region's second half, is a later task.
const WEST_SOUTH_ASIA = [
  "AFG", "ARE", "BGD", "BHR", "BTN", "IND", "IRN", "IRQ", "ISR", "JOR", "KWT", "LBN",
  "LKA", "MDV", "NPL", "OMN", "PAK", "PSX", "QAT", "SAU", "SYR", "TUR", "YEM",
];

/** Polity and ruler together, so a fact about a ruler cannot pass on the wrong polity. */
function held(year: number, atom: string): { polity: string; ruler: string | null } | undefined {
  const h = holder(year, atom);
  return h === undefined ? undefined : { polity: h.polity, ruler: h.ruler };
}

/** The parent code of an atom id: `A0:IRQ` and `A1:IND:IN-GA` give IRQ and IND. */
function parentOf(id: string): string {
  return id.split(":")[1];
}

describe.skipIf(!hasSources())("west and south asia facts", () => {
  test("the brief's facts", () => {
    expect(exists(1946, "india-british")).toBe(true);
    expect(exists(1947, "india")).toBe(true);
    expect(exists(1947, "pakistan")).toBe(true);
    expect(exists(1970, "bangladesh")).toBe(false);
    expect(exists(1971, "bangladesh")).toBe(true);
    expect(exists(1989, "yemen-north")).toBe(true);
    expect(exists(1990, "yemen")).toBe(true);
  });

  test("Palestine, Israel and Jordan", () => {
    expect(held(1947, "A0:ISR")).toEqual({ polity: "palestine-mandate", ruler: "united-kingdom" });
    expect(held(1947, "A0:PSX")).toEqual({ polity: "palestine-mandate", ruler: "united-kingdom" });
    expect(held(1948, "A0:ISR")).toEqual({ polity: "israel", ruler: null });
    expect(held(1948, "A0:PSX")).toEqual({ polity: "palestine", ruler: null });
    expect(held(1967, "A0:PSX")).toEqual({ polity: "palestine", ruler: null });
    expect(held(1945, "A0:JOR")).toEqual({ polity: "jordan", ruler: "united-kingdom" });
    expect(held(1946, "A0:JOR")).toEqual({ polity: "jordan", ruler: null });
    expect(holder(1948, "A0:JOR")?.name).toBe("Transjordan");
    expect(holder(1949, "A0:JOR")?.name).toBe("Jordan");
  });

  test("Syria and Lebanon are independent from the start; Syria joins the United Arab Republic", () => {
    expect(held(1945, "A0:SYR")).toEqual({ polity: "syria", ruler: null });
    expect(held(1945, "A0:LBN")).toEqual({ polity: "lebanon", ruler: null });
    expect(held(1957, "A0:SYR")).toEqual({ polity: "syria", ruler: null });
    expect(held(1958, "A0:SYR")).toEqual({ polity: "uar", ruler: null });
    expect(held(1960, "A0:SYR")).toEqual({ polity: "uar", ruler: null });
    expect(held(1961, "A0:SYR")).toEqual({ polity: "syria", ruler: null });
  });

  test("the Gulf: British protection ends in 1961 and 1971", () => {
    expect(held(1960, "A0:KWT")).toEqual({ polity: "kuwait", ruler: "united-kingdom" });
    expect(held(1961, "A0:KWT")).toEqual({ polity: "kuwait", ruler: null });
    expect(held(1990, "A0:KWT")).toEqual({ polity: "kuwait", ruler: null });
    expect(held(1970, "A0:BHR")).toEqual({ polity: "bahrain", ruler: "united-kingdom" });
    expect(held(1971, "A0:BHR")).toEqual({ polity: "bahrain", ruler: null });
    expect(held(1970, "A0:QAT")).toEqual({ polity: "qatar", ruler: "united-kingdom" });
    expect(held(1971, "A0:QAT")).toEqual({ polity: "qatar", ruler: null });
    expect(held(1970, "A0:ARE")).toEqual({ polity: "united-arab-emirates", ruler: "united-kingdom" });
    expect(held(1971, "A0:ARE")).toEqual({ polity: "united-arab-emirates", ruler: null });
    expect(holder(1970, "A0:ARE")?.name).toBe("Trucial States");
    expect(holder(1969, "A0:OMN")?.name).toBe("Muscat and Oman");
    expect(holder(1970, "A0:OMN")?.name).toBe("Oman");
    expect(held(1970, "A0:OMN")).toEqual({ polity: "oman", ruler: null });
  });

  test("the two Yemens and their union", () => {
    expect(held(1966, "A1:YEM:YE-AD")).toEqual({ polity: "yemen-south", ruler: "united-kingdom" });
    expect(held(1967, "A1:YEM:YE-AD")).toEqual({ polity: "yemen-south", ruler: null });
    expect(held(1967, "A1:YEM:YE-HD")).toEqual({ polity: "yemen-south", ruler: null });
    expect(held(1989, "A1:YEM:YE-HD")).toEqual({ polity: "yemen-south", ruler: null });
    expect(holder(1966, "A1:YEM:YE-SA")?.name).toBe("Yemen");
    expect(holder(1967, "A1:YEM:YE-SA")?.name).toBe("North Yemen");
    expect(held(1989, "A1:YEM:YE-SA")).toEqual({ polity: "yemen-north", ruler: null });
    expect(held(1990, "A1:YEM:YE-SA")).toEqual({ polity: "yemen", ruler: null });
    expect(held(1990, "A1:YEM:YE-AD")).toEqual({ polity: "yemen", ruler: null });
    expect(exists(1990, "yemen-north")).toBe(false);
    expect(exists(1990, "yemen-south")).toBe(false);
  });

  test("partition, Bangladesh, and the Portuguese and French settlements", () => {
    expect(held(1946, "A1:IND:IN-UP")).toEqual({ polity: "india-british", ruler: "united-kingdom" });
    expect(held(1946, "A0:PAK")).toEqual({ polity: "india-british", ruler: "united-kingdom" });
    expect(held(1947, "A1:IND:IN-UP")).toEqual({ polity: "india", ruler: null });
    expect(held(1947, "A1:IND:IN-JK")).toEqual({ polity: "india", ruler: null });
    expect(held(1947, "A0:PAK")).toEqual({ polity: "pakistan", ruler: null });
    expect(held(1970, "A0:BGD")).toEqual({ polity: "pakistan", ruler: null });
    expect(held(1971, "A0:BGD")).toEqual({ polity: "bangladesh", ruler: null });
    expect(held(1971, "A0:PAK")).toEqual({ polity: "pakistan", ruler: null });
    expect(held(1960, "A1:IND:IN-GA")).toEqual({ polity: "portuguese-india", ruler: "portugal" });
    expect(held(1961, "A1:IND:IN-GA")).toEqual({ polity: "india", ruler: null });
    // The atom follows Dadra and Nagar Haveli, its larger part, freed in 1954; Daman and Diu stayed Portuguese until 1961.
    expect(held(1953, "A1:IND:IN-DH")).toEqual({ polity: "portuguese-india", ruler: "portugal" });
    expect(held(1954, "A1:IND:IN-DH")).toEqual({ polity: "india", ruler: null });
    expect(held(1961, "A1:IND:IN-DH")).toEqual({ polity: "india", ruler: null });
    expect(held(1953, "A1:IND:IN-PY")).toEqual({ polity: "french-india", ruler: "france" });
    expect(held(1954, "A1:IND:IN-PY")).toEqual({ polity: "india", ruler: null });
  });

  test("Sikkim: a protectorate until 1975", () => {
    expect(held(1946, "A1:IND:IN-SK")).toEqual({ polity: "sikkim", ruler: "united-kingdom" });
    expect(held(1947, "A1:IND:IN-SK")).toEqual({ polity: "sikkim", ruler: "india" });
    expect(held(1974, "A1:IND:IN-SK")).toEqual({ polity: "sikkim", ruler: "india" });
    expect(held(1975, "A1:IND:IN-SK")).toEqual({ polity: "india", ruler: null });
  });

  test("Ceylon and Sri Lanka, the Maldives", () => {
    expect(held(1947, "A0:LKA")).toEqual({ polity: "sri-lanka", ruler: "united-kingdom" });
    expect(held(1948, "A0:LKA")).toEqual({ polity: "sri-lanka", ruler: null });
    expect(holder(1971, "A0:LKA")?.name).toBe("Ceylon");
    expect(holder(1972, "A0:LKA")?.name).toBe("Sri Lanka");
    expect(held(1964, "A0:MDV")).toEqual({ polity: "maldives", ruler: "united-kingdom" });
    expect(held(1965, "A0:MDV")).toEqual({ polity: "maldives", ruler: null });
    expect(holder(1968, "A0:MDV")?.name).toBe("Maldive Islands");
    expect(holder(1969, "A0:MDV")?.name).toBe("Maldives");
  });

  test("states that held their land throughout", () => {
    expect(held(1945, "A0:TUR")).toEqual({ polity: "turkey", ruler: null });
    expect(holder(2021, "A0:TUR")?.name).toBe("Turkey");
    expect(holder(2022, "A0:TUR")?.name).toBe("Turkiye");
    expect(held(1945, "A0:IRN")).toEqual({ polity: "iran", ruler: null });
    expect(held(1945, "A0:IRQ")).toEqual({ polity: "iraq", ruler: null });
    expect(held(1945, "A0:SAU")).toEqual({ polity: "saudi-arabia", ruler: null });
    expect(held(1945, "A0:AFG")).toEqual({ polity: "afghanistan", ruler: null });
    expect(held(1945, "A0:NPL")).toEqual({ polity: "nepal", ruler: null });
    expect(held(1945, "A0:BTN")).toEqual({ polity: "bhutan", ruler: null });
  });

  test("this half of the region is covered on every 31 December", () => {
    const problems = regionCoverage("asia-middle-east").filter((p) => WEST_SOUTH_ASIA.includes(parentOf(p.atom)));
    expect(problems).toEqual([]);
  });
});
