// Fact tests for the europe-ussr rows of data/periods.csv: dated facts from the task brief and from the research, and full coverage of the region (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources } from "../../src/real.ts";
import { exists, holder, label, regionCoverage } from "./helpers.ts";

describe.skipIf(!hasSources())("europe-ussr facts", () => {
  test("the brief's facts", () => {
    expect(exists(1985, "ussr")).toBe(true);
    expect(exists(1985, "germany-east")).toBe(true);
    expect(exists(1985, "germany-west")).toBe(true);
    expect(exists(1985, "germany")).toBe(false);
    expect(exists(1991, "ussr")).toBe(false);
    expect(exists(1991, "russia")).toBe(true);
    expect(exists(1990, "germany")).toBe(true);
    expect(exists(1992, "czechoslovakia")).toBe(true);
    expect(exists(1993, "czechoslovakia")).toBe(false);
    expect(exists(2005, "montenegro")).toBe(false);
    expect(exists(2006, "montenegro")).toBe(true);
    expect(exists(2007, "kosovo")).toBe(false);
    expect(exists(2008, "kosovo")).toBe(true);
  });

  test("the occupation of Germany ends in 1949", () => {
    expect(holder(1948, "A1:DEU:DE-BY")?.polity).toBe("germany-occupied");
    expect(holder(1949, "A1:DEU:DE-BY")?.polity).toBe("germany-west");
    expect(holder(1948, "A1:DEU:DE-SN")?.polity).toBe("germany-occupied");
    expect(holder(1949, "A1:DEU:DE-SN")?.polity).toBe("germany-east");
  });

  test("occupied Germany reads as Germany under the Allied Powers, one shape with no zones", () => {
    // four zones administered by the main Allied powers after the surrender of 8 May 1945 (history.state.gov, German Democratic Republic)
    expect(holder(1947, "A1:DEU:DE-BY")).toEqual({ polity: "germany-occupied", name: "Germany", ruler: "allies", occupied: true });
    expect(label(1947, "A1:DEU:DE-BY")).toEqual({ name: "Germany", ruler: "Allied Powers", occupied: true });
    expect(label(1947, "A1:DEU:DE-SN")).toEqual(label(1947, "A1:DEU:DE-BY"));
    expect(label(1949, "A1:DEU:DE-BY")).toEqual({ name: "West Germany", ruler: null });
  });

  test("Austria is occupied by the four powers until the State Treaty of 15 May 1955", () => {
    expect(holder(1950, "A1:AUT:AT-9")).toEqual({ polity: "austria", name: "Austria", ruler: "allies", occupied: true });
    expect(label(1950, "A1:AUT:AT-9")).toEqual({ name: "Austria", ruler: "Allied Powers", occupied: true });
    expect(label(1954, "A1:AUT:AT-9")).toEqual({ name: "Austria", ruler: "Allied Powers", occupied: true });
    expect(label(1955, "A1:AUT:AT-9")).toEqual({ name: "Austria", ruler: null });
  });

  test("the Saar is French-protected from 1947 and West German from 1957", () => {
    expect(holder(1946, "A1:DEU:DE-SL")?.polity).toBe("germany-occupied");
    expect(holder(1947, "A1:DEU:DE-SL")?.polity).toBe("saar");
    expect(holder(1947, "A1:DEU:DE-SL")?.ruler).toBe("france");
    expect(holder(1956, "A1:DEU:DE-SL")?.polity).toBe("saar");
    expect(holder(1957, "A1:DEU:DE-SL")?.polity).toBe("germany-west");
  });

  test("Berlin is drawn with East Germany, then with Germany", () => {
    expect(holder(1989, "A1:DEU:DE-BE")?.polity).toBe("germany-east");
    expect(holder(1990, "A1:DEU:DE-BE")?.polity).toBe("germany");
  });

  test("the Baltic states are Soviet until 1991", () => {
    expect(holder(1990, "A0:EST")?.polity).toBe("ussr");
    expect(holder(1991, "A0:EST")?.polity).toBe("estonia");
    expect(holder(1990, "A1:LTU:LT-VL")?.polity).toBe("ussr");
    expect(holder(1991, "A1:LTU:LT-VL")?.polity).toBe("lithuania");
  });

  test("Cyprus and Malta leave British rule", () => {
    // a colony and its successor share one slug: only the ruler changes
    expect(holder(1959, "A0:CYP")?.polity).toBe("cyprus");
    expect(holder(1959, "A0:CYP")?.ruler).toBe("united-kingdom");
    expect(holder(1960, "A0:CYP")?.polity).toBe("cyprus");
    expect(holder(1960, "A0:CYP")?.ruler).toBeNull();
    expect(holder(1963, "A0:MLT")?.polity).toBe("malta");
    expect(holder(1963, "A0:MLT")?.ruler).toBe("united-kingdom");
    expect(holder(1964, "A0:MLT")?.polity).toBe("malta");
    expect(holder(1964, "A0:MLT")?.ruler).toBeNull();
    expect(holder(1982, "A0:CYN")?.polity).toBe("cyprus");
    expect(holder(1983, "A0:CYN")?.polity).toBe("cyprus-north");
  });

  test("Yugoslavia breaks up", () => {
    expect(holder(1990, "A0:SVN")?.polity).toBe("yugoslavia");
    expect(holder(1991, "A0:SVN")?.polity).toBe("slovenia");
    expect(holder(1991, "A0:BIH")?.polity).toBe("yugoslavia");
    expect(holder(1992, "A0:BIH")?.polity).toBe("bosnia-and-herzegovina");
    expect(holder(1992, "A1:SRB:RS-00")?.polity).toBe("serbia-and-montenegro");
    expect(holder(2006, "A1:SRB:RS-00")?.polity).toBe("serbia");
  });

  test("Baikonur goes with Kazakhstan", () => {
    expect(holder(1990, "A0:KAB")?.polity).toBe("ussr");
    expect(holder(1992, "A0:KAB")?.polity).toBe("kazakhstan");
  });

  test("Crimea is Soviet, then Ukrainian, then Russian from 2014; the rest of Russia and Ukraine stay put", () => {
    expect(holder(1985, "A1:RUS:UA-43")?.polity).toBe("ussr");
    expect(holder(2013, "A1:RUS:UA-43")?.polity).toBe("ukraine");
    expect(holder(2014, "A1:RUS:UA-43")?.polity).toBe("russia");
    expect(holder(1995, "A1:RUS:RU-MOW")?.polity).toBe("russia");
    expect(holder(2013, "A1:RUS:RU-MOW")?.polity).toBe("russia");
    expect(holder(2013, "A1:UKR:UA-32")?.polity).toBe("ukraine");
    expect(holder(2014, "A1:UKR:UA-32")?.polity).toBe("ukraine");
  });

  test("self-governing parts stay with their state, with no ruler", () => {
    expect(holder(1947, "A0:FRO")?.polity).toBe("denmark");
    expect(holder(1948, "A0:FRO")?.polity).toBe("denmark");
    expect(holder(1948, "A0:FRO")?.ruler).toBeNull();
    expect(holder(1990, "A0:ALD")?.polity).toBe("finland");
    expect(holder(1990, "A0:ALD")?.ruler).toBeNull();
  });

  test("the region is covered on every 31 December", () => {
    expect(regionCoverage("europe-ussr")).toEqual([]);
  });
});
