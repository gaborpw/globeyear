// Fact tests for the fourth slice of the 1880 to 1944 rows of europe-ussr, part one (work item 9d-1, docs/1880-1944-plan.md): the Danube lands.
// Hungary, Slovakia and Carpatho-Ukraine; Romania with Transylvania, the Banat, the Dobruja, Bessarabia (Moldova and the Budjak) and the
// Bukovina (Chernivtsi and Southern Bukovina); Bulgaria with Eastern Rumelia, the Rhodope and Pirin, and Southern Dobruja. Each date was checked
// against the row's cited page. The Yugoslav lands, Albania, Greece and Cyprus are 9d-2; the former Russian Empire is 9d-3.
// The region's coverage gate still starts in 1945 until 9d-3, so the slice's own atoms are checked here from 1880 (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources, realAtoms, realPeriods } from "../../src/real.ts";
import { checkCoverage, describeProblems } from "../../src/world.ts";
import { holder, label } from "./helpers.ts";

const WHOLE = ["A0:HUN", "A0:SVK", "A0:MDA", "A1:UKR:UA-21", "A1:UKR:UA-77", "A1:UKR:UA-51~budjak"];

/** The atoms whose 1880 to 1944 holders 9d-1 writes: each has exactly one holder on every 31 December from 1880. */
const SLICE = (id: string) => /^A1:ROU:/.test(id) || /^A1:BGR:/.test(id) || WHOLE.includes(id);

const of = (year: number, atom: string) => {
  const h = holder(year, atom);
  return h && { polity: h.polity, ruler: h.ruler, occupied: h.occupied };
};
const own = (polity: string) => ({ polity, ruler: null, occupied: false });
const occ = (polity: string, ruler: string) => ({ polity, ruler, occupied: true });

const BUCHAREST = "A1:ROU:RO-B";
const IASI = "A1:ROU:RO-IS";
const BRAILA = "A1:ROU:RO-BR";
const CONSTANTA = "A1:ROU:RO-CT";
const CLUJ = "A1:ROU:RO-CJ";
const ORADEA = "A1:ROU:RO-BH";
const SIBIU = "A1:ROU:RO-SB";
const TIMISOARA = "A1:ROU:RO-TM";
const ARAD = "A1:ROU:RO-AR";
const SUCEAVA_BUKOVINA = "A1:ROU:RO-SV~bukovina";
const CHISINAU = "A0:MDA";
const CHERNIVTSI = "A1:UKR:UA-77";
const UZHHOROD = "A1:UKR:UA-21";
const SOFIA = "A1:BGR:BG-22";
const PLOVDIV = "A1:BGR:BG-16";
const DOBRICH = "A1:BGR:BG-08";
const KARDZHALI = "A1:BGR:BG-09";

describe.skipIf(!hasSources())("europe-ussr 1880 to 1944, slice 9d-1", () => {
  test("the slice's atoms have exactly one holder on every 31 December from 1880 to 1944", () => {
    const atoms = realAtoms().filter((a) => SLICE(a.id));
    expect(atoms).toHaveLength(43 + 28 + WHOLE.length);
    const ids = new Set(atoms.map((a) => a.id));
    const periods = realPeriods()
      .map((p) => ({ ...p, atoms: p.atoms.filter((id) => ids.has(id)) }))
      .filter((p) => p.atoms.length > 0);
    const problems = checkCoverage(periods, atoms, [], 1880, 1944);
    expect(describeProblems(problems)).toBe("");
  });

  test("1880: Romania and Bulgaria independent of Ottoman rule in fact, Eastern Rumelia Ottoman, Transylvania and the Bukovina Austro-Hungarian", () => {
    expect(of(1880, BUCHAREST)).toEqual(own("romania"));
    expect(of(1880, CONSTANTA)).toEqual(own("romania"));
    expect(of(1880, SOFIA)).toEqual(own("bulgaria"));
    expect(of(1880, PLOVDIV)).toEqual(own("ottoman-empire"));
    expect(holder(1880, PLOVDIV)?.name).toBe("Eastern Rumelia");
    expect(of(1880, KARDZHALI)).toEqual(own("ottoman-empire"));
    for (const atom of [CLUJ, ORADEA, TIMISOARA, "A0:HUN", "A0:SVK", UZHHOROD, CHERNIVTSI, SUCEAVA_BUKOVINA]) {
      expect(of(1880, atom), atom).toEqual(own("austria-hungary"));
    }
    expect(of(1880, CHISINAU)).toEqual(own("russian-empire"));
    expect(of(1880, "A1:UKR:UA-51~budjak")).toEqual(own("russian-empire"));
  });

  test("1885 and 1912 to 1913: Eastern Rumelia joins Bulgaria; the Rhodope and Southern Dobruja change hands in the Balkan Wars", () => {
    expect(of(1885, PLOVDIV)).toEqual(own("bulgaria"));
    expect(of(1912, KARDZHALI)).toEqual(occ("ottoman-empire", "bulgaria"));
    expect(label(1912, KARDZHALI)).toEqual({ name: "Ottoman Empire", ruler: "Bulgaria", occupied: true });
    expect(of(1913, KARDZHALI)).toEqual(own("bulgaria"));
    expect(of(1912, DOBRICH)).toEqual(own("bulgaria"));
    expect(of(1913, DOBRICH)).toEqual(own("romania"));
  });

  test("1916 to 1917: the Central Powers in Wallachia and the Dobruja, the Russians in the Bukovina, Moldavia Romanian", () => {
    expect(of(1916, BUCHAREST)).toEqual(occ("romania", "germany"));
    expect(label(1916, BUCHAREST)).toEqual({ name: "Romania", ruler: "Germany", occupied: true });
    expect(of(1916, BRAILA)).toEqual(own("romania"));
    expect(of(1917, BRAILA)).toEqual(occ("romania", "germany"));
    expect(of(1916, CONSTANTA)).toEqual(occ("romania", "bulgaria"));
    expect(of(1916, DOBRICH)).toEqual(occ("romania", "bulgaria"));
    expect(of(1917, IASI)).toEqual(own("romania"));
    expect(of(1916, CHERNIVTSI)).toEqual(occ("austria-hungary", "russian-empire"));
    expect(of(1917, CHERNIVTSI)).toEqual(own("austria-hungary"));
    expect(of(1917, CHISINAU)).toEqual(own("moldova"));
    expect(holder(1917, CHISINAU)?.name).toBe("Moldavian Republic");
  });

  test("1918 to 1920: Greater Romania, Hungary independent, Czechoslovakia in Slovakia and Ruthenia", () => {
    expect(of(1918, BUCHAREST)).toEqual(own("romania"));
    expect(of(1918, CHISINAU)).toEqual(own("romania"));
    expect(of(1918, CHERNIVTSI)).toEqual(own("romania"));
    expect(of(1918, SIBIU)).toEqual(own("romania"));
    expect(of(1918, ORADEA)).toEqual(own("hungary"));
    expect(of(1918, TIMISOARA)).toEqual(occ("hungary", "yugoslavia"));
    expect(of(1918, DOBRICH)).toEqual(own("romania"));
    expect(of(1918, "A0:HUN")).toEqual(own("hungary"));
    expect(of(1918, "A0:SVK")).toEqual(own("czechoslovakia"));
    for (const atom of [CLUJ, ORADEA, TIMISOARA, ARAD]) expect(of(1919, atom), atom).toEqual(own("romania"));
    expect(of(1919, UZHHOROD)).toEqual(own("czechoslovakia"));
    expect(of(1920, "A0:HUN")).toEqual(own("hungary"));
  });

  test("1939 to 1941: Slovakia and Ruthenia, the Soviet and Axis partitions of Romania", () => {
    expect(of(1939, "A0:SVK")).toEqual(own("slovakia"));
    expect(of(1939, UZHHOROD)).toEqual(own("hungary"));
    expect(of(1940, CHISINAU)).toEqual(own("ussr"));
    expect(holder(1940, CHISINAU)?.name).toBe("Soviet Union");
    expect(of(1940, CHERNIVTSI)).toEqual(own("ussr"));
    expect(of(1940, SUCEAVA_BUKOVINA)).toEqual(own("romania"));
    for (const atom of [CLUJ, ORADEA, "A1:ROU:RO-MM", "A1:ROU:RO-HR"]) expect(of(1940, atom), atom).toEqual(own("hungary"));
    for (const atom of [SIBIU, ARAD, TIMISOARA]) expect(of(1940, atom), atom).toEqual(own("romania"));
    expect(of(1940, DOBRICH)).toEqual(own("bulgaria"));
    expect(of(1941, CHISINAU)).toEqual(own("romania"));
    expect(of(1941, CHERNIVTSI)).toEqual(own("romania"));
  });

  test("1944: Romania switched sides and holds its land, the Soviet Union back in Bessarabia and the Bukovina, Hungary and Ruthenia under Soviet occupation", () => {
    expect(of(1944, BUCHAREST)).toEqual(own("romania"));
    expect(of(1944, CLUJ)).toEqual(own("romania"));
    expect(of(1944, CHISINAU)).toEqual(own("ussr"));
    expect(of(1944, CHERNIVTSI)).toEqual(own("ussr"));
    expect(of(1944, SUCEAVA_BUKOVINA)).toEqual(own("romania"));
    expect(of(1944, "A0:HUN")).toEqual(occ("hungary", "ussr"));
    expect(label(1944, "A0:HUN")).toEqual({ name: "Hungary", ruler: "Soviet Union", occupied: true });
    expect(of(1944, UZHHOROD)).toEqual(occ("hungary", "ussr"));
    expect(of(1944, "A0:SVK")).toEqual(own("slovakia"));
    expect(of(1944, SOFIA)).toEqual(own("bulgaria"));
    expect(of(1944, DOBRICH)).toEqual(own("bulgaria"));
  });
});
