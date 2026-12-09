// Fact tests for the third slice of the 1880 to 1944 rows of europe-ussr (work item 9c, docs/1880-1944-plan.md): France (all but Alsace and Moselle,
// which are 9a's) with its five overseas units, Britain, Ireland, the Channel Islands and the Isle of Man, Spain, Portugal, Italy, the microstates,
// Malta, Gibraltar, Norway with Svalbard and Bouvet Island, Sweden, Iceland and the Faroes. Each date was checked against the row's cited page.
// Fiume, Zara, Istria and the Dodecanese lie in Croatian, Slovene and Greek atoms, so 9d writes them with the Yugoslav lands and Greece.
// The region's coverage gate still starts in 1945 until 9d, so the slice's own atoms are checked here from 1880 (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources, noStateEntries, realAtoms, realPeriods } from "../../src/real.ts";
import { checkCoverage, describeProblems } from "../../src/world.ts";
import { holder, label } from "./helpers.ts";

const NINE_A = ["A1:FRA:FR-57", "A1:FRA:FR-67", "A1:FRA:FR-68"];
const WHOLE = ["A0:GBR", "A0:IRL", "A0:IMN", "A0:GGY", "A0:JEY", "A0:ESP", "A0:PRT", "A0:AND", "A0:GIB", "A0:MLT", "A0:MCO", "A0:SMR", "A0:VAT", "A0:SWE", "A0:ISL", "A0:FRO"];

/** The atoms whose 1880 to 1944 holders 9c writes: each has exactly one holder on every 31 December from 1880, or no state where unclaimed.json says so. */
const SLICE = (id: string) => (/^A1:FRA:/.test(id) && !NINE_A.includes(id)) || /^A1:ITA:/.test(id) || /^A1:NOR:/.test(id) || WHOLE.includes(id);

const of = (year: number, atom: string) => {
  const h = holder(year, atom);
  return h && { polity: h.polity, ruler: h.ruler, occupied: h.occupied };
};
const own = (polity: string) => ({ polity, ruler: null, occupied: false });
const occ = (polity: string, ruler: string) => ({ polity, ruler, occupied: true });
const ruled = (polity: string, ruler: string) => ({ polity, ruler, occupied: false });

const PARIS = "A1:FRA:FR-75";
const CLERMONT = "A1:FRA:FR-63";
const LILLE = "A1:FRA:FR-59";
const NICE = "A1:FRA:FR-06";
const AJACCIO = "A1:FRA:FR-2A";
const OSLO = "A1:NOR:NO-03";
const FINNMARK = "A1:NOR:NO-20";
const SVALBARD = "A1:NOR:NO-21";
const BOUVET = "A1:NOR:BVT00";
const ROME = "A1:ITA:IT-RM";
const MILAN = "A1:ITA:IT-MI";
const PALERMO = "A1:ITA:IT-PA";
const NAPLES = "A1:ITA:IT-NA";
const FLORENCE = "A1:ITA:IT-FI";
const BOLOGNA = "A1:ITA:IT-BO";
const BOLZANO = "A1:ITA:IT-BZ";
const TRIESTE = "A1:ITA:IT-TS";
const GORIZIA = "A1:ITA:IT-GO";
const UDINE = "A1:ITA:IT-UD";

describe.skipIf(!hasSources())("europe-ussr 1880 to 1944, slice 9c", () => {
  test("the slice's atoms have exactly one holder on every 31 December from 1880 to 1944", () => {
    const atoms = realAtoms().filter((a) => SLICE(a.id));
    expect(atoms).toHaveLength(98 + 110 + 21 + WHOLE.length);
    const ids = new Set(atoms.map((a) => a.id));
    const periods = realPeriods()
      .map((p) => ({ ...p, atoms: p.atoms.filter((id) => ids.has(id)) }))
      .filter((p) => p.atoms.length > 0);
    const noState = noStateEntries()
      .map((e) => ({ ...e, atoms: e.atoms.filter((id) => ids.has(id)) }))
      .filter((e) => e.atoms.length > 0);
    const problems = checkCoverage(periods, atoms, [], 1880, 1944, noState);
    expect(describeProblems(problems)).toBe("");
  });

  test("Sweden-Norway to 1905, then two kingdoms", () => {
    expect(of(1904, OSLO)).toEqual(own("sweden-norway"));
    expect(of(1904, "A0:SWE")).toEqual(own("sweden-norway"));
    expect(holder(1904, OSLO)?.name).toBe("Sweden-Norway");
    expect(of(1905, OSLO)).toEqual(own("norway"));
    expect(of(1905, "A0:SWE")).toEqual(own("sweden"));
  });

  test("1913: the Western European states and their dependencies", () => {
    expect(of(1913, PARIS)).toEqual(own("france"));
    expect(of(1913, "A1:FRA:FR-GF")).toEqual(ruled("french-guiana", "france"));
    // a colony until the law of 19 March 1946 made it a department (Peter, 9 December 2026)
    expect(of(1945, "A1:FRA:FR-GF")).toEqual(ruled("french-guiana", "france"));
    expect(of(1913, "A1:FRA:FR-RE")).toEqual(ruled("reunion", "france"));
    for (const atom of [BOLZANO, "A1:ITA:IT-TN", TRIESTE, GORIZIA]) expect(of(1913, atom), atom).toEqual(own("austria-hungary"));
    expect(of(1913, ROME)).toEqual(own("italy"));
    expect(of(1913, "A0:VAT")).toEqual(own("italy"));
    expect(of(1913, "A0:IRL")).toEqual(own("united-kingdom"));
    expect(holder(1913, "A0:IRL")?.name).toBe("United Kingdom");
    expect(of(1913, "A0:MLT")).toEqual(ruled("malta", "united-kingdom"));
    expect(of(1913, "A0:GIB")).toEqual(ruled("gibraltar", "united-kingdom"));
    expect(of(1913, "A0:ISL")).toEqual(ruled("iceland", "denmark"));
    expect(holder(1913, "A0:FRO")).toMatchObject({ polity: "denmark", name: "Faroe Islands", ruler: null });
    expect(of(1913, "A0:ESP")).toEqual(own("spain"));
    expect(of(1913, "A0:PRT")).toEqual(own("portugal"));
    expect(holder(1913, SVALBARD)).toBeUndefined();
    expect(holder(1913, BOUVET)).toBeUndefined();
  });

  test("the First World War: northern France and north-eastern Italy occupied, Gorizia Italian in 1916", () => {
    expect(of(1914, LILLE)).toEqual(occ("france", "germany"));
    expect(label(1915, LILLE)).toEqual({ name: "France", ruler: "Germany", occupied: true });
    expect(of(1917, "A1:FRA:FR-08")).toEqual(occ("france", "germany"));
    expect(of(1916, "A1:FRA:FR-80")).toEqual(own("france"));
    expect(of(1916, GORIZIA)).toEqual(occ("austria-hungary", "italy"));
    expect(of(1917, GORIZIA)).toEqual(own("austria-hungary"));
    expect(of(1917, UDINE)).toEqual(occ("italy", "austria-hungary"));
    expect(of(1917, "A1:ITA:IT-BL")).toEqual(occ("italy", "austria-hungary"));
    expect(of(1917, "A1:ITA:IT-TV")).toEqual(own("italy"));
    expect(of(1918, LILLE)).toEqual(own("france"));
    expect(of(1918, UDINE)).toEqual(own("italy"));
    for (const atom of [BOLZANO, "A1:ITA:IT-TN", TRIESTE, GORIZIA]) expect(of(1918, atom), atom).toEqual(own("italy"));
  });

  test("1918 to 1938: Iceland sovereign, the Irish Free State, Svalbard and Bouvet Norwegian, the Vatican City", () => {
    expect(of(1917, "A0:ISL")).toEqual(ruled("iceland", "denmark"));
    expect(of(1918, "A0:ISL")).toEqual(own("iceland"));
    expect(of(1921, "A0:IRL")).toEqual(own("united-kingdom"));
    expect(of(1922, "A0:IRL")).toEqual(own("ireland"));
    expect(holder(1922, "A0:IRL")?.name).toBe("Irish Free State");
    expect(holder(1936, "A0:IRL")?.name).toBe("Irish Free State");
    expect(holder(1937, "A0:IRL")?.name).toBe("Ireland");
    expect(holder(1924, SVALBARD)).toBeUndefined();
    expect(of(1925, SVALBARD)).toEqual(own("norway"));
    expect(holder(1926, BOUVET)).toBeUndefined();
    expect(of(1927, BOUVET)).toEqual(own("norway"));
    expect(of(1928, "A0:VAT")).toEqual(own("italy"));
    expect(of(1929, "A0:VAT")).toEqual(own("vatican-city"));
  });

  test("Spain: the Civil War, with the whole atom given to the side that held its larger part", () => {
    expect(holder(1935, "A0:ESP")).toMatchObject({ polity: "spain", name: "Spain" });
    for (const year of [1936, 1937, 1938]) expect(holder(year, "A0:ESP"), String(year)).toMatchObject({ polity: "spain", name: "Nationalist Spain", ruler: null });
    expect(holder(1939, "A0:ESP")).toMatchObject({ polity: "spain", name: "Spain" });
  });

  test("1940 and 1941: the occupied and the unoccupied zones, Norway and the Channel Islands occupied", () => {
    expect(of(1940, PARIS)).toEqual(occ("france", "germany"));
    expect(label(1940, PARIS)).toEqual({ name: "France", ruler: "Germany", occupied: true });
    expect(of(1940, LILLE)).toEqual(occ("france", "germany"));
    expect(of(1940, "A1:FRA:FR-33")).toEqual(occ("france", "germany"));
    expect(of(1940, CLERMONT)).toEqual(own("france"));
    expect(holder(1941, CLERMONT)?.name).toBe("Vichy France");
    expect(of(1940, NICE)).toEqual(own("france"));
    expect(of(1941, OSLO)).toEqual(occ("norway", "germany"));
    expect(label(1941, OSLO)).toEqual({ name: "Norway", ruler: "Germany", occupied: true });
    expect(of(1941, SVALBARD)).toEqual(own("norway"));
    expect(of(1940, "A0:GGY")).toEqual(occ("guernsey", "germany"));
    expect(of(1940, "A0:JEY")).toEqual(occ("jersey", "germany"));
    expect(of(1939, "A0:JEY")).toEqual(ruled("jersey", "united-kingdom"));
    expect(of(1941, "A0:ISL")).toEqual(own("iceland"));
    expect(of(1941, "A0:SWE")).toEqual(own("sweden"));
  });

  test("1942: all of France occupied, the south-east and Corsica by Italy", () => {
    expect(of(1942, PARIS)).toEqual(occ("france", "germany"));
    expect(of(1942, CLERMONT)).toEqual(occ("france", "germany"));
    expect(of(1942, NICE)).toEqual(occ("france", "italy"));
    expect(label(1942, NICE)).toEqual({ name: "France", ruler: "Italy", occupied: true });
    expect(of(1942, AJACCIO)).toEqual(occ("france", "italy"));
    expect(of(1942, "A0:MCO")).toEqual(occ("monaco", "italy"));
    expect(of(1942, ROME)).toEqual(own("italy"));
  });

  test("1943: Corsica free, the Italian zone German; Italy split between the Allies, the Italian Social Republic and German zones", () => {
    expect(of(1943, NICE)).toEqual(occ("france", "germany"));
    expect(of(1943, AJACCIO)).toEqual(own("france"));
    expect(of(1943, "A0:MCO")).toEqual(occ("monaco", "germany"));
    for (const atom of [PALERMO, NAPLES, "A1:ITA:IT-BA", "A1:ITA:IT-SS", "A1:ITA:IT-CE", "A1:ITA:IT-CH"]) expect(of(1943, atom), atom).toEqual(occ("italy", "allies"));
    expect(label(1943, NAPLES)).toEqual({ name: "Italy", ruler: "Allied Powers", occupied: true });
    for (const atom of [ROME, MILAN, FLORENCE, BOLOGNA, "A1:ITA:IT-FR"]) expect(of(1943, atom), atom).toEqual(own("italian-social-republic"));
    expect(holder(1943, MILAN)?.name).toBe("Italian Social Republic");
    for (const atom of [BOLZANO, "A1:ITA:IT-TN", "A1:ITA:IT-BL", TRIESTE, GORIZIA, UDINE]) expect(of(1943, atom), atom).toEqual(occ("italy", "germany"));
    expect(of(1943, "A0:VAT")).toEqual(own("vatican-city"));
    expect(of(1943, "A0:SMR")).toEqual(own("san-marino"));
  });

  test("1944: France and Monaco freed, the Gothic Line in Italy, Norway and the Channel Islands still occupied", () => {
    for (const atom of [PARIS, CLERMONT, NICE, LILLE, "A1:FRA:FR-56", "A1:FRA:FR-44", "A1:FRA:FR-90", "A1:FRA:FR-88"]) expect(of(1944, atom), atom).toEqual(own("france"));
    expect(holder(1944, PARIS)?.name).toBe("France");
    expect(of(1944, "A0:MCO")).toEqual(own("monaco"));
    for (const atom of [ROME, FLORENCE, "A1:ITA:IT-RA", "A1:ITA:IT-RN", "A1:ITA:IT-LU"]) expect(of(1944, atom), atom).toEqual(occ("italy", "allies"));
    for (const atom of [BOLOGNA, MILAN, "A1:ITA:IT-MS", "A1:ITA:IT-SP"]) expect(of(1944, atom), atom).toEqual(own("italian-social-republic"));
    expect(of(1944, TRIESTE)).toEqual(occ("italy", "germany"));
    expect(of(1944, OSLO)).toEqual(occ("norway", "germany"));
    expect(of(1944, FINNMARK)).toEqual(occ("norway", "germany"));
    expect(of(1944, "A0:GGY")).toEqual(occ("guernsey", "germany"));
    expect(of(1944, "A0:ISL")).toEqual(own("iceland"));
    expect(of(1944, "A0:IRL")).toEqual(own("ireland"));
    expect(of(1944, "A0:GBR")).toEqual(own("united-kingdom"));
  });
});
