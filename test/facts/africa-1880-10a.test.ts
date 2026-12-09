// Fact tests for the first slice of the 1880 to 1944 rows of africa (work item 10a, docs/1880-1944-plan.md): North Africa and the Horn, from
// Egypt and the Sudans to Morocco and Western Sahara, Ethiopia, Eritrea, Djibouti and the two Somalilands. Each date was checked against the
// row's cited page. The region is not complete, so africa stays out of REGIONS_FROM_EARLIEST and its own gate still starts in 1945; the slice's
// atoms are checked here from 1880 (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources, noStateEntries, realAtoms, realPeriods } from "../../src/real.ts";
import { checkCoverage, describeProblems } from "../../src/world.ts";
import { REGIONS_FROM_EARLIEST, coverageFrom } from "../../src/years.ts";
import { holder, label } from "./helpers.ts";

/** The Natural Earth units whose atoms 10a writes from 1880: every atom whose parent is one of these, cut pieces included. */
const UNITS = ["EGY", "SDN", "SDS", "LBY", "TUN", "DZA", "MAR", "SAH", "ETH", "ERI", "DJI", "SOL", "SOM"];
const SLICE = (parent: string) => UNITS.includes(parent);

const of = (year: number, atom: string) => {
  const h = holder(year, atom);
  return h && { polity: h.polity, ruler: h.ruler, occupied: h.occupied };
};
const own = (polity: string) => ({ polity, ruler: null, occupied: false });
const under = (polity: string, ruler: string) => ({ polity, ruler, occupied: false });
const occ = (polity: string, ruler: string) => ({ polity, ruler, occupied: true });

const CAIRO = "A0:EGY";
const HALAIB = "A0:EGY~halaib";
const KHARTOUM = "A0:SDN";
const JUBA = "A0:SDS";
const TRIPOLI = "A0:LBY";
const TUNIS = "A0:TUN";
const ALGIERS = "A0:DZA";
const RABAT = "A1:MAR:MA-07";
const TETOUAN = "A1:MAR:MA-01";
const DAKHLA = "A1:MAR:MA-16";
const LAAYOUNE = "A1:MAR:MA-15";
const SMARA = "A1:MAR:MA-14~saguia-el-hamra";
const TARFAYA = "A1:MAR:MA-15~tarfaya";
const WESTERN_SAHARA = "A0:SAH";
const ADDIS_ABABA = "A0:ETH";
const ASMARA = "A0:ERI";
const DJIBOUTI = "A0:DJI";
const BERBERA = "A0:SOL";
const MOGADISHU = "A0:SOM";
const KISMAYU = "A0:SOM~jubaland";

describe.skipIf(!hasSources())("africa 1880 to 1944, slice 10a", () => {
  test("the slice's atoms have exactly one holder, or no state recorded, on every 31 December from 1880 to 1944", () => {
    const atoms = realAtoms().filter((a) => SLICE(a.parent));
    // 13 whole-country atoms with Morocco's 16 provinces, and the four pieces cut from them (Halaib, Saguia el-Hamra, Tarfaya, Jubaland).
    expect(atoms).toHaveLength(32);
    const ids = new Set(atoms.map((a) => a.id));
    const periods = realPeriods()
      .map((p) => ({ ...p, atoms: p.atoms.filter((id) => ids.has(id)) }))
      .filter((p) => p.atoms.length > 0);
    const noState = noStateEntries()
      .map((e) => ({ ...e, atoms: e.atoms.filter((id) => ids.has(id)) }))
      .filter((e) => e.atoms.length > 0);
    expect(describeProblems(checkCoverage(periods, atoms, [], 1880, 1944, noState))).toBe("");
  });

  test("africa is not complete, so its gate still starts in 1945", () => {
    expect(REGIONS_FROM_EARLIEST).not.toContain("africa");
    expect(coverageFrom("africa")).toBe(1945);
  });

  test("Egypt: the Khedivate to 1882, British occupation, the protectorate of 1914, independence in 1922", () => {
    expect(of(1880, CAIRO)).toEqual(own("egypt"));
    expect(holder(1880, CAIRO)?.name).toBe("Egypt");
    expect(of(1881, CAIRO)).toEqual(own("egypt"));
    expect(of(1882, CAIRO)).toEqual(occ("egypt", "united-kingdom"));
    expect(of(1913, CAIRO)).toEqual(occ("egypt", "united-kingdom"));
    expect(of(1914, CAIRO)).toEqual(under("egypt", "united-kingdom"));
    expect(of(1921, CAIRO)).toEqual(under("egypt", "united-kingdom"));
    expect(of(1922, CAIRO)).toEqual(own("egypt"));
    expect(of(1944, CAIRO)).toEqual(own("egypt"));
    expect(label(1900, CAIRO)).toEqual({ name: "Egypt", ruler: "United Kingdom", occupied: true });
    expect(label(1880, KHARTOUM)).toEqual({ name: "Egyptian Sudan", ruler: "Egypt" });
    expect(label(1938, ADDIS_ABABA)).toEqual({ name: "Ethiopia", ruler: "Italy" });
  });

  test("Halaib: Egyptian, then run by the Sudan from November 1902", () => {
    expect(of(1880, HALAIB)).toEqual(own("egypt"));
    expect(of(1901, HALAIB)).toEqual(occ("egypt", "united-kingdom"));
    expect(of(1902, HALAIB)).toEqual(under("sudan", "united-kingdom"));
    expect(of(1944, HALAIB)).toEqual(under("sudan", "united-kingdom"));
  });

  test("the Sudan: Egyptian, the Mahdist State from 1884 to 1898, then the Anglo-Egyptian condominium", () => {
    expect(of(1880, KHARTOUM)).toEqual(under("sudan", "egypt"));
    expect(holder(1880, KHARTOUM)?.name).toBe("Egyptian Sudan");
    expect(of(1883, KHARTOUM)).toEqual(under("sudan", "egypt"));
    expect(of(1884, KHARTOUM)).toEqual(own("mahdist-state"));
    expect(of(1890, KHARTOUM)).toEqual(own("mahdist-state"));
    expect(holder(1890, KHARTOUM)?.name).toBe("Mahdist State");
    expect(of(1898, KHARTOUM)).toEqual(under("sudan", "united-kingdom"));
    expect(holder(1898, KHARTOUM)?.name).toBe("Anglo-Egyptian Sudan");
    expect(of(1944, KHARTOUM)).toEqual(under("sudan", "united-kingdom"));
    expect(of(1883, JUBA)).toEqual(under("sudan", "egypt"));
    expect(of(1884, JUBA)).toEqual(own("mahdist-state"));
    expect(of(1898, JUBA)).toEqual(under("sudan", "united-kingdom"));
  });

  test("Libya: the Ottoman vilayet of Tripoli to 1912, Italian to the rising of 1915, no single holder to 1930, Italian, then British-occupied", () => {
    expect(of(1880, TRIPOLI)).toEqual(own("ottoman-empire"));
    expect(holder(1880, TRIPOLI)?.name).toBe("Ottoman Empire");
    expect(of(1911, TRIPOLI)).toEqual(own("ottoman-empire"));
    expect(of(1912, TRIPOLI)).toEqual(under("libya", "italy"));
    expect(of(1913, TRIPOLI)).toEqual(under("libya", "italy"));
    expect(of(1914, TRIPOLI)).toEqual(under("libya", "italy"));
    // Peter's rule of 9 December 2026: from the rising of 1915 Italy held only the coast towns, and no single holder had most of the atom.
    for (const year of [1915, 1920, 1930]) expect(of(year, TRIPOLI), String(year)).toBeUndefined();
    expect(of(1931, TRIPOLI)).toEqual(under("libya", "italy"));
    expect(of(1942, TRIPOLI)).toEqual(under("libya", "italy"));
    expect(of(1943, TRIPOLI)).toEqual(occ("libya", "united-kingdom"));
    expect(of(1944, TRIPOLI)).toEqual(occ("libya", "united-kingdom"));
  });

  test("Tunisia and Algeria: the Bey to 1881, then France; Tunisia under the Axis on 31 December 1942; Algeria French from about 1900", () => {
    expect(of(1880, TUNIS)).toEqual(own("tunisia"));
    expect(of(1881, TUNIS)).toEqual(under("tunisia", "france"));
    expect(of(1941, TUNIS)).toEqual(under("tunisia", "france"));
    expect(of(1942, TUNIS)).toEqual(occ("tunisia", "germany"));
    expect(of(1943, TUNIS)).toEqual(under("tunisia", "france"));
    // Peter's rule of 9 December 2026: France held most of Algeria's area only once it took the Saharan oases, about 1900.
    for (const year of [1880, 1899]) expect(of(year, ALGIERS), String(year)).toBeUndefined();
    for (const year of [1900, 1942, 1944]) expect(of(year, ALGIERS), String(year)).toEqual(under("algeria", "france"));
  });

  test("Morocco: the Sultanate to 1912, then the French and Spanish protectorates", () => {
    expect(of(1880, RABAT)).toEqual(own("morocco"));
    expect(of(1911, RABAT)).toEqual(own("morocco"));
    expect(of(1912, RABAT)).toEqual(under("morocco", "france"));
    expect(of(1944, RABAT)).toEqual(under("morocco", "france"));
    expect(of(1911, TETOUAN)).toEqual(own("morocco"));
    expect(of(1912, TETOUAN)).toEqual(under("morocco", "spain"));
    expect(holder(1912, TETOUAN)?.name).toBe("Spanish Morocco");
    expect(of(1925, TETOUAN)).toEqual(under("morocco", "spain"));
  });

  test("Western Sahara: no state recorded until Spain's Rio de Oro (1885), Saguia el-Hamra (1904) and Cape Juby (1912)", () => {
    for (const atom of [WESTERN_SAHARA, DAKHLA, LAAYOUNE, SMARA, TARFAYA]) expect(holder(1884, atom), atom).toBeUndefined();
    for (const atom of [WESTERN_SAHARA, DAKHLA, LAAYOUNE]) expect(of(1885, atom), atom).toEqual(under("spanish-sahara", "spain"));
    expect(holder(1885, DAKHLA)?.name).toBe("Rio de Oro");
    expect(holder(1903, SMARA)).toBeUndefined();
    expect(of(1904, SMARA)).toEqual(under("spanish-sahara", "spain"));
    expect(holder(1911, TARFAYA)).toBeUndefined();
    expect(of(1912, TARFAYA)).toEqual(under("spanish-sahara", "spain"));
    expect(of(1944, WESTERN_SAHARA)).toEqual(under("spanish-sahara", "spain"));
  });

  test("Ethiopia: independent, Italian from May 1936, restored in May 1941", () => {
    expect(of(1880, ADDIS_ABABA)).toEqual(own("ethiopia"));
    expect(of(1935, ADDIS_ABABA)).toEqual(own("ethiopia"));
    expect(of(1936, ADDIS_ABABA)).toEqual(under("ethiopia", "italy"));
    expect(of(1938, ADDIS_ABABA)).toEqual(under("ethiopia", "italy"));
    expect(of(1940, ADDIS_ABABA)).toEqual(under("ethiopia", "italy"));
    expect(of(1941, ADDIS_ABABA)).toEqual(own("ethiopia"));
    expect(of(1942, ADDIS_ABABA)).toEqual(own("ethiopia"));
  });

  test("Eritrea: Egyptian Massawa, Italian from February 1885, the Colony of Eritrea from 1890, British-occupied from April 1941", () => {
    expect(of(1884, ASMARA)).toEqual(under("eritrea", "egypt"));
    expect(of(1885, ASMARA)).toEqual(under("eritrea", "italy"));
    expect(holder(1885, ASMARA)?.name).toBe("Massawa");
    expect(holder(1890, ASMARA)?.name).toBe("Eritrea");
    expect(of(1940, ASMARA)).toEqual(under("eritrea", "italy"));
    expect(of(1941, ASMARA)).toEqual(occ("eritrea", "united-kingdom"));
  });

  test("Djibouti and British Somaliland: Egyptian coasts to 1884, then France and Britain; Italy holds British Somaliland on 31 December 1940", () => {
    expect(of(1883, DJIBOUTI)).toEqual(under("djibouti", "egypt"));
    expect(of(1884, DJIBOUTI)).toEqual(under("djibouti", "france"));
    expect(of(1942, DJIBOUTI)).toEqual(under("djibouti", "france"));
    expect(of(1883, BERBERA)).toEqual(under("somaliland", "egypt"));
    expect(of(1884, BERBERA)).toEqual(under("somaliland", "united-kingdom"));
    expect(of(1939, BERBERA)).toEqual(under("somaliland", "united-kingdom"));
    expect(of(1940, BERBERA)).toEqual(occ("somaliland", "italy"));
    expect(of(1941, BERBERA)).toEqual(under("somaliland", "united-kingdom"));
  });

  test("Somalia and Jubaland: the Majeerteen and Zanzibar, Italian Somaliland from 1889, Jubaland British to 1924, British-occupied from 1941", () => {
    expect(of(1880, MOGADISHU)).toEqual(own("majeerteen"));
    expect(of(1889, MOGADISHU)).toEqual(under("somalia", "italy"));
    expect(of(1940, MOGADISHU)).toEqual(under("somalia", "italy"));
    expect(of(1941, MOGADISHU)).toEqual(occ("somalia", "united-kingdom"));
    expect(of(1880, KISMAYU)).toEqual(own("zanzibar"));
    expect(of(1890, KISMAYU)).toEqual(under("zanzibar", "united-kingdom"));
    expect(of(1895, KISMAYU)).toEqual(under("kenya", "united-kingdom"));
    expect(of(1924, KISMAYU)).toEqual(under("kenya", "united-kingdom"));
    expect(holder(1924, KISMAYU)?.name).toBe("Jubaland");
    expect(of(1925, KISMAYU)).toEqual(under("somalia", "italy"));
    expect(of(1926, KISMAYU)).toEqual(under("somalia", "italy"));
    expect(of(1941, KISMAYU)).toEqual(occ("somalia", "united-kingdom"));
  });
});
