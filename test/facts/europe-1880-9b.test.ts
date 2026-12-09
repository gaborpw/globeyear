// Fact tests for the second slice of the 1880 to 1944 rows of europe-ussr (work item 9b, docs/1880-1944-plan.md): Poland with its German, Russian
// and Austrian parts, Danzig, East Prussia, Memel, Lithuania, Latvia, Estonia, Finland with Aland and the Karelian pieces, and the interwar Polish
// east (western Belarus and Galicia and Volhynia in western Ukraine). Each date was checked against the row's cited page.
// The region's coverage gate still starts in 1945 until 9d, so the slice's own atoms are checked here from 1880 (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources, realAtoms, realPeriods } from "../../src/real.ts";
import { checkCoverage, describeProblems } from "../../src/world.ts";
import { holder, label } from "./helpers.ts";

/** The atoms whose 1880 to 1944 holders 9b writes: each has exactly one holder on every 31 December from 1880. */
const SLICE = (id: string) =>
  /^A1:POL:/.test(id) ||
  /^A1:LTU:/.test(id) ||
  [
    "A0:LVA",
    "A0:EST",
    "A0:FIN",
    "A0:ALD",
    "A1:RUS:RU-KGD",
    "A1:RUS:RU-LEN~karelian-isthmus",
    "A1:RUS:RU-KR~ladoga-karelia",
    "A1:RUS:RU-MUR~petsamo",
    "A1:RUS:RU-MUR~salla",
    "A1:BLR:BY-BR",
    "A1:BLR:BY-HR",
    "A1:BLR:BY-MI~maladzyechna-nyasvizh",
    "A1:BLR:BY-VI~braslaw-hlybokaye",
    "A1:UKR:UA-07",
    "A1:UKR:UA-56",
    "A1:UKR:UA-46",
    "A1:UKR:UA-26",
    "A1:UKR:UA-61",
  ].includes(id);

const of = (year: number, atom: string) => {
  const h = holder(year, atom);
  return h && { polity: h.polity, ruler: h.ruler, occupied: h.occupied };
};
const own = (polity: string) => ({ polity, ruler: null, occupied: false });
const occ = (polity: string, ruler: string) => ({ polity, ruler, occupied: true });

const WARSAW = "A1:POL:PL-MZ";
const LUBLIN = "A1:POL:PL-LU";
const POZNAN = "A1:POL:PL-WP";
const KRAKOW = "A1:POL:PL-MA";
const BIALYSTOK = "A1:POL:PL-PD";
const DANZIG = "A1:POL:PL-PM~danzig";
const VILNIUS = "A1:LTU:LT-VL~vilnius";
const KAUNAS = "A1:LTU:LT-KU";
const MEMEL = "A1:LTU:LT-KL";
const LVIV = "A1:UKR:UA-46";
const VYBORG = "A1:RUS:RU-LEN~karelian-isthmus";
const PETSAMO = "A1:RUS:RU-MUR~petsamo";

describe.skipIf(!hasSources())("europe-ussr 1880 to 1944, slice 9b", () => {
  test("the slice's atoms have exactly one holder on every 31 December from 1880 to 1944", () => {
    const atoms = realAtoms().filter((a) => SLICE(a.id));
    expect(atoms).toHaveLength(24 + 11 + 4 + 1 + 4 + 4 + 5);
    const ids = new Set(atoms.map((a) => a.id));
    const periods = realPeriods()
      .map((p) => ({ ...p, atoms: p.atoms.filter((id) => ids.has(id)) }))
      .filter((p) => p.atoms.length > 0);
    const problems = checkCoverage(periods, atoms, [], 1880, 1944);
    expect(describeProblems(problems)).toBe("");
  });

  test("1913: the partitions; Finland and the Baltic in the Russian Empire", () => {
    for (const atom of [WARSAW, LUBLIN, BIALYSTOK, KAUNAS, "A0:LVA", "A0:EST", "A0:FIN", "A1:BLR:BY-BR", "A1:UKR:UA-56"]) {
      expect(of(1913, atom), atom).toEqual(own("russian-empire"));
    }
    expect(holder(1913, WARSAW)?.name).toBe("Russia");
    for (const atom of [POZNAN, DANZIG, MEMEL, "A1:RUS:RU-KGD", "A1:POL:PL-SL~east-upper-silesia"]) expect(of(1913, atom), atom).toEqual(own("germany"));
    for (const atom of [KRAKOW, LVIV, "A1:UKR:UA-61"]) expect(of(1913, atom), atom).toEqual(own("austria-hungary"));
  });

  test("the First World War: Galicia under Russia in 1914, Russian Poland and Lithuania under the Central Powers from 1915", () => {
    expect(of(1914, LVIV)).toEqual(occ("austria-hungary", "russian-empire"));
    expect(label(1914, LVIV)).toEqual({ name: "Austria-Hungary", ruler: "Russia", occupied: true });
    expect(of(1914, WARSAW)).toEqual(own("russian-empire"));
    expect(of(1915, LVIV)).toEqual(own("austria-hungary"));
    expect(of(1916, WARSAW)).toEqual(occ("russian-empire", "germany"));
    expect(label(1916, WARSAW)).toEqual({ name: "Poland", ruler: "Germany", occupied: true });
    expect(of(1916, LUBLIN)).toEqual(occ("russian-empire", "austria-hungary"));
    expect(of(1916, KAUNAS)).toEqual(occ("russian-empire", "germany"));
    expect(of(1916, "A1:UKR:UA-61")).toEqual(occ("austria-hungary", "russian-empire"));
    expect(of(1917, "A0:EST")).toEqual(own("russian-sfsr"));
    expect(of(1917, "A0:FIN")).toEqual(own("finland"));
  });

  test("1918 to 1920: the new states and the wars over their borders", () => {
    expect(of(1918, WARSAW)).toEqual(own("poland"));
    expect(of(1918, LVIV)).toEqual(own("west-ukraine"));
    expect(of(1918, "A0:EST")).toEqual(own("russian-sfsr"));
    expect(of(1918, "A0:LVA")).toEqual(own("latvia"));
    expect(of(1918, KAUNAS)).toEqual(own("lithuania"));
    expect(of(1918, POZNAN)).toEqual(own("germany"));
    expect(of(1919, POZNAN)).toEqual(own("poland"));
    expect(of(1919, LVIV)).toEqual(own("poland"));
    expect(of(1919, VILNIUS)).toEqual(own("poland"));
    expect(of(1919, "A0:EST")).toEqual(own("estonia"));
    expect(of(1919, DANZIG)).toEqual(own("germany"));
    expect(of(1920, VILNIUS)).toEqual(own("poland"));
    expect(of(1920, DANZIG)).toEqual(own("danzig"));
    expect(of(1920, MEMEL)).toEqual(own("memel"));
    expect(of(1920, "A1:POL:PL-SL~east-upper-silesia")).toEqual(own("upper-silesia"));
    expect(of(1920, "A1:POL:PL-PM")).toEqual(own("poland"));
    expect(of(1920, "A1:BLR:BY-MI~maladzyechna-nyasvizh")).toEqual(own("poland"));
  });

  test("1922 to 1938: Upper Silesia divided, Memel Lithuanian, Petsamo Finnish", () => {
    expect(of(1922, "A1:POL:PL-SL~east-upper-silesia")).toEqual(own("poland"));
    expect(of(1922, "A1:POL:PL-SL~west-upper-silesia")).toEqual(own("germany"));
    expect(of(1922, MEMEL)).toEqual(own("memel"));
    expect(of(1923, MEMEL)).toEqual(own("lithuania"));
    expect(of(1925, PETSAMO)).toEqual(own("finland"));
    expect(of(1938, VILNIUS)).toEqual(own("poland"));
    expect(of(1938, "A1:UKR:UA-56")).toEqual(own("poland"));
    expect(of(1938, DANZIG)).toEqual(own("danzig"));
  });

  test("1939: Poland partitioned, Vilnius to Lithuania, Petsamo occupied", () => {
    expect(of(1939, MEMEL)).toEqual(own("germany"));
    expect(of(1939, DANZIG)).toEqual(own("germany"));
    expect(of(1939, POZNAN)).toEqual(own("germany"));
    expect(of(1939, WARSAW)).toEqual(occ("poland", "germany"));
    expect(label(1939, WARSAW)).toEqual({ name: "General Government", ruler: "Germany", occupied: true });
    expect(of(1939, BIALYSTOK)).toEqual(own("ussr"));
    expect(of(1939, LVIV)).toEqual(own("ussr"));
    expect(of(1939, VILNIUS)).toEqual(own("lithuania"));
    expect(of(1939, KAUNAS)).toEqual(own("lithuania"));
    expect(of(1939, PETSAMO)).toEqual(occ("finland", "ussr"));
  });

  test("1940: the Baltic states annexed, the Karelian Isthmus Soviet, Petsamo back to Finland", () => {
    for (const atom of ["A0:LVA", "A0:EST", KAUNAS, VILNIUS, "A1:LTU:LT-TE"]) expect(of(1940, atom), atom).toEqual(own("ussr"));
    expect(of(1940, MEMEL)).toEqual(own("germany"));
    expect(of(1940, VYBORG)).toEqual(own("ussr"));
    expect(of(1940, "A1:RUS:RU-MUR~salla")).toEqual(own("ussr"));
    expect(of(1940, PETSAMO)).toEqual(own("finland"));
  });

  test("1941 to 1943: German occupation of the Soviet gains of 1939 and 1940; Finland back on the Isthmus", () => {
    expect(of(1942, "A0:LVA")).toEqual(occ("ussr", "germany"));
    expect(label(1942, "A0:LVA")).toEqual({ name: "Latvia", ruler: "Germany", occupied: true });
    expect(label(1943, KAUNAS)).toEqual({ name: "Lithuania", ruler: "Germany", occupied: true });
    expect(of(1942, LVIV)).toEqual(occ("ussr", "germany"));
    expect(of(1942, BIALYSTOK)).toEqual(occ("ussr", "germany"));
    expect(of(1941, VYBORG)).toEqual(own("finland"));
    expect(of(1943, "A1:RUS:RU-KR~ladoga-karelia")).toEqual(own("finland"));
    expect(of(1942, WARSAW)).toEqual(occ("poland", "germany"));
  });

  test("1944: the Soviet return, the Lublin Committee's Poland, Finland's armistice", () => {
    for (const atom of [VYBORG, PETSAMO, "A1:RUS:RU-MUR~salla", "A1:RUS:RU-KR~ladoga-karelia", "A0:LVA", "A0:EST", KAUNAS, VILNIUS, MEMEL, LVIV, "A1:BLR:BY-BR"]) {
      expect(of(1944, atom), atom).toEqual(own("ussr"));
    }
    expect(of(1944, LUBLIN)).toEqual(own("poland"));
    expect(of(1944, BIALYSTOK)).toEqual(own("poland"));
    expect(of(1944, WARSAW)).toEqual(occ("poland", "germany"));
    expect(of(1944, KRAKOW)).toEqual(occ("poland", "germany"));
    expect(of(1944, POZNAN)).toEqual(own("germany"));
    expect(of(1944, "A1:RUS:RU-KGD")).toEqual(own("germany"));
    expect(of(1944, "A0:FIN")).toEqual(own("finland"));
  });
});
