// Fact tests for the second slice of the 1880 to 1944 rows of africa (work item 10b, docs/1880-1944-plan.md): West Africa from Mauritania and
// Senegal to Niger and Nigeria. Each date was checked against the row's cited page. The region is not complete, so africa stays out of
// REGIONS_FROM_EARLIEST and its own gate still starts in 1945; the slice's atoms are checked here from 1880 (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources, noStateEntries, realAtoms, realPeriods } from "../../src/real.ts";
import { checkCoverage, describeProblems } from "../../src/world.ts";
import { REGIONS_FROM_EARLIEST, coverageFrom } from "../../src/years.ts";
import { holder, label } from "./helpers.ts";

/** The Natural Earth units whose atoms 10b writes from 1880. None is split into provinces or cut, so each is one whole-country atom. */
const UNITS = ["MRT", "SEN", "GMB", "GNB", "GIN", "SLE", "LBR", "MLI", "BFA", "CIV", "GHA", "TGO", "BEN", "NER", "NGA"];
const SLICE = (parent: string) => UNITS.includes(parent);

const of = (year: number, atom: string) => {
  const h = holder(year, atom);
  return h && { polity: h.polity, ruler: h.ruler, occupied: h.occupied };
};
const own = (polity: string) => ({ polity, ruler: null, occupied: false });
const under = (polity: string, ruler: string) => ({ polity, ruler, occupied: false });
const occ = (polity: string, ruler: string) => ({ polity, ruler, occupied: true });

const NOUAKCHOTT = "A0:MRT";
const DAKAR = "A0:SEN";
const BANJUL = "A0:GMB";
const BISSAU = "A0:GNB";
const CONAKRY = "A0:GIN";
const FREETOWN = "A0:SLE";
const MONROVIA = "A0:LBR";
const BAMAKO = "A0:MLI";
const OUAGADOUGOU = "A0:BFA";
const ABIDJAN = "A0:CIV";
const KUMASI = "A0:GHA";
const LOME = "A0:TGO";
const ABOMEY = "A0:BEN";
const ZINDER = "A0:NER";
const LAGOS = "A0:NGA";

describe.skipIf(!hasSources())("africa 1880 to 1944, slice 10b", () => {
  test("the slice's atoms have exactly one holder, or no state recorded, on every 31 December from 1880 to 1944", () => {
    const atoms = realAtoms().filter((a) => SLICE(a.parent));
    expect(atoms.map((a) => a.id).sort()).toEqual(UNITS.map((u) => `A0:${u}`).sort());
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

  test("the old colonies of the coast: French Senegal, British Gambia and Sierra Leone, Portuguese Guinea, all through Vichy", () => {
    for (const year of [1880, 1900, 1940, 1941, 1942, 1944]) {
      expect(of(year, DAKAR), String(year)).toEqual(under("senegal", "france"));
      expect(of(year, BANJUL), String(year)).toEqual(under("gambia", "united-kingdom"));
      expect(of(year, FREETOWN), String(year)).toEqual(under("sierra-leone", "united-kingdom"));
      expect(of(year, BISSAU), String(year)).toEqual(under("guinea-bissau", "portugal"));
    }
    expect(holder(1880, BISSAU)?.name).toBe("Portuguese Guinea");
    // Vichy's French West Africa is France's: the colony keeps its ruler, and its tag names France.
    expect(label(1941, DAKAR)).toEqual({ name: "Senegal", ruler: "France" });
  });

  test("Liberia is independent throughout", () => {
    for (const year of [1880, 1892, 1910, 1930, 1944]) expect(of(year, MONROVIA), String(year)).toEqual(own("liberia"));
    expect(holder(1910, MONROVIA)?.name).toBe("Liberia");
  });

  test("Ghana: Asante to the British entry into Kumasi in January 1896, then the Gold Coast", () => {
    expect(of(1880, KUMASI)).toEqual(own("asante"));
    expect(holder(1880, KUMASI)?.name).toBe("Ashanti");
    expect(of(1895, KUMASI)).toEqual(own("asante"));
    expect(of(1896, KUMASI)).toEqual(under("ghana", "united-kingdom"));
    expect(holder(1896, KUMASI)?.name).toBe("Gold Coast");
    expect(of(1944, KUMASI)).toEqual(under("ghana", "united-kingdom"));
  });

  test("Togo: no state recorded to July 1884, German Togoland, occupied in August 1914, French Togoland from 1920", () => {
    expect(holder(1880, LOME)).toBeUndefined();
    expect(holder(1883, LOME)).toBeUndefined();
    expect(of(1884, LOME)).toEqual(under("togo", "germany"));
    expect(holder(1884, LOME)?.name).toBe("Togoland");
    expect(of(1913, LOME)).toEqual(under("togo", "germany"));
    expect(of(1914, LOME)).toEqual(occ("togo", "france"));
    expect(of(1919, LOME)).toEqual(occ("togo", "france"));
    expect(of(1920, LOME)).toEqual(under("togo", "france"));
    expect(holder(1920, LOME)?.name).toBe("French Togoland");
    expect(of(1944, LOME)).toEqual(under("togo", "france"));
  });

  test("Benin: the kingdom of Dahomey to the fall of Abomey in November 1892, then the French settlements of Benin and the colony of Dahomey", () => {
    expect(of(1880, ABOMEY)).toEqual(own("dahomey"));
    expect(of(1891, ABOMEY)).toEqual(own("dahomey"));
    expect(of(1892, ABOMEY)).toEqual(under("benin", "france"));
    expect(holder(1892, ABOMEY)?.name).toBe("Benin");
    expect(of(1895, ABOMEY)).toEqual(under("benin", "france"));
    expect(holder(1895, ABOMEY)?.name).toBe("Dahomey");
    expect(of(1944, ABOMEY)).toEqual(under("benin", "france"));
  });

  test("Nigeria: the Sokoto Caliphate, Northern Nigeria from 1 January 1900, Nigeria from 1914", () => {
    expect(of(1880, LAGOS)).toEqual(own("sokoto-caliphate"));
    expect(holder(1880, LAGOS)?.name).toBe("Sokoto Caliphate");
    expect(of(1899, LAGOS)).toEqual(own("sokoto-caliphate"));
    expect(of(1900, LAGOS)).toEqual(under("nigeria", "united-kingdom"));
    expect(holder(1900, LAGOS)?.name).toBe("Northern Nigeria");
    expect(holder(1913, LAGOS)?.name).toBe("Northern Nigeria");
    expect(holder(1914, LAGOS)?.name).toBe("Nigeria");
    expect(of(1944, LAGOS)).toEqual(under("nigeria", "united-kingdom"));
  });

  test("Mali: the Toucouleur Empire to the fall of Nioro on 1 January 1891, then the French Sudan under its successive names", () => {
    expect(of(1880, BAMAKO)).toEqual(own("toucouleur-empire"));
    expect(of(1890, BAMAKO)).toEqual(own("toucouleur-empire"));
    expect(of(1891, BAMAKO)).toEqual(under("mali", "france"));
    expect(holder(1891, BAMAKO)?.name).toBe("French Sudan");
    expect(holder(1900, BAMAKO)?.name).toBe("Upper Senegal and Middle Niger");
    expect(holder(1903, BAMAKO)?.name).toBe("Senegambia and Niger");
    expect(holder(1905, BAMAKO)?.name).toBe("Upper Senegal and Niger");
    expect(holder(1919, BAMAKO)?.name).toBe("Upper Senegal and Niger");
    expect(holder(1920, BAMAKO)?.name).toBe("French Sudan");
    expect(of(1944, BAMAKO)).toEqual(under("mali", "france"));
  });

  test("Burkina Faso: the Mossi to September 1896, French Sudan, Upper Volta from 1919, the Ivory Coast from 1933", () => {
    expect(of(1880, OUAGADOUGOU)).toEqual(own("mossi"));
    expect(of(1895, OUAGADOUGOU)).toEqual(own("mossi"));
    expect(of(1896, OUAGADOUGOU)).toEqual(under("mali", "france"));
    expect(holder(1896, OUAGADOUGOU)?.name).toBe("French Sudan");
    expect(holder(1918, OUAGADOUGOU)?.name).toBe("Upper Senegal and Niger");
    expect(of(1919, OUAGADOUGOU)).toEqual(under("burkina-faso", "france"));
    expect(holder(1919, OUAGADOUGOU)?.name).toBe("Upper Volta");
    expect(of(1932, OUAGADOUGOU)).toEqual(under("burkina-faso", "france"));
    expect(of(1933, OUAGADOUGOU)).toEqual(under("cote-d-ivoire", "france"));
    expect(of(1944, OUAGADOUGOU)).toEqual(under("cote-d-ivoire", "france"));
  });

  test("Guinea: Samori's state, Upper Guinea under the French Sudan from April 1891, French Guinea from the occupation of Timbo in 1896", () => {
    expect(of(1880, CONAKRY)).toEqual(own("samori"));
    expect(of(1890, CONAKRY)).toEqual(own("samori"));
    expect(of(1891, CONAKRY)).toEqual(under("mali", "france"));
    expect(of(1895, CONAKRY)).toEqual(under("mali", "france"));
    expect(of(1896, CONAKRY)).toEqual(under("guinea", "france"));
    expect(holder(1896, CONAKRY)?.name).toBe("French Guinea");
    expect(of(1944, CONAKRY)).toEqual(under("guinea", "france"));
  });

  test("Cote d'Ivoire is French from the 1880 floor", () => {
    for (const year of [1880, 1893, 1897, 1944]) expect(of(year, ABIDJAN), String(year)).toEqual(under("cote-d-ivoire", "france"));
    expect(holder(1900, ABIDJAN)?.name).toBe("Ivory Coast");
  });

  test("Niger: the Sultanate of Agades to 1900, then the French military territory, a part of Upper Senegal and Niger from 1904 to 1910", () => {
    expect(of(1880, ZINDER)).toEqual(own("agadez"));
    expect(holder(1880, ZINDER)?.name).toBe("Agades");
    expect(of(1899, ZINDER)).toEqual(own("agadez"));
    expect(of(1900, ZINDER)).toEqual(under("niger", "france"));
    expect(of(1904, ZINDER)).toEqual(under("mali", "france"));
    expect(of(1910, ZINDER)).toEqual(under("mali", "france"));
    expect(of(1911, ZINDER)).toEqual(under("niger", "france"));
    expect(holder(1944, ZINDER)?.name).toBe("Niger");
  });

  test("Mauritania: Trarza to its submission in December 1902, then French Mauritania", () => {
    expect(of(1880, NOUAKCHOTT)).toEqual(own("trarza"));
    expect(of(1901, NOUAKCHOTT)).toEqual(own("trarza"));
    expect(of(1902, NOUAKCHOTT)).toEqual(under("mauritania", "france"));
    expect(holder(1902, NOUAKCHOTT)?.name).toBe("Mauritania");
    expect(of(1944, NOUAKCHOTT)).toEqual(under("mauritania", "france"));
  });
});
