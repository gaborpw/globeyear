// Fact tests for the fourth slice of the 1880 to 1944 rows of europe-ussr, part two (work item 9d-2, docs/1880-1944-plan.md): the Yugoslav
// lands, Albania, Greece and Cyprus. Serbia with the Sanjak piece and Vojvodina, Kosovo, Montenegro with its north-east piece, Bosnia, Croatia,
// Slovenia with the Littoral, North Macedonia, Albania, Greece's 15 atoms with Western Thrace, and Cyprus with Akrotiri and Dhekelia.
// Each date was checked against the row's cited page. The former Russian Empire is 9d-3, which completes the region.
// The region's coverage gate still starts in 1945 until 9d-3, so the slice's own atoms are checked here from 1880 (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources, realAtoms, realPeriods } from "../../src/real.ts";
import { checkCoverage, describeProblems } from "../../src/world.ts";
import { holder, label } from "./helpers.ts";

const WHOLE = ["A0:KOS", "A0:MNE", "A0:MNE~north-east", "A0:BIH", "A0:SVN", "A0:SVN~littoral", "A0:MKD", "A0:ALB", "A0:CYP", "A0:CYN", "A0:ESB", "A0:WSB"];

/** The atoms whose 1880 to 1944 holders 9d-2 writes: each has exactly one holder on every 31 December from 1880. */
const SLICE = (id: string) => /^A1:(SRB|HRV|GRC):/.test(id) || WHOLE.includes(id);

const of = (year: number, atom: string) => {
  const h = holder(year, atom);
  return h && { polity: h.polity, ruler: h.ruler, occupied: h.occupied };
};
const own = (polity: string) => ({ polity, ruler: null, occupied: false });
const occ = (polity: string, ruler: string) => ({ polity, ruler, occupied: true });
const ruled = (polity: string, ruler: string) => ({ polity, ruler, occupied: false });

const SARAJEVO = "A0:BIH";
const BELGRADE = "A1:SRB:RS-00";
const NOVI_SAD = "A1:SRB:RS-06";
const NIS = "A1:SRB:RS-20";
const SANJAK = "A1:SRB:RS-16~sanjak";
const SKOPJE = "A0:MKD";
const ZAGREB = "A1:HRV:HR-21";
const RIJEKA = "A1:HRV:HR-08";
const ZADAR = "A1:HRV:HR-13";
const ISTRIA = "A1:HRV:HR-18";
const TIRANA = "A0:ALB";
const NICOSIA = "A0:CYP";
const ATHENS = "A1:GRC:GR-A1";
const THESSALONIKI = "A1:GRC:GR-B";
const LARISSA = "A1:GRC:GR-E";
const CRETE = "A1:GRC:GR-M";
const RHODES = "A1:GRC:GR-L";
const LESBOS = "A1:GRC:GR-K";
const XANTHI = "A1:GRC:GR-A~western-thrace";

describe.skipIf(!hasSources())("europe-ussr 1880 to 1944, slice 9d-2", () => {
  test("the slice's atoms have exactly one holder on every 31 December from 1880 to 1944", () => {
    const atoms = realAtoms().filter((a) => SLICE(a.id));
    expect(atoms).toHaveLength(26 + 21 + 15 + WHOLE.length);
    const ids = new Set(atoms.map((a) => a.id));
    const periods = realPeriods()
      .map((p) => ({ ...p, atoms: p.atoms.filter((id) => ids.has(id)) }))
      .filter((p) => p.atoms.length > 0);
    const problems = checkCoverage(periods, atoms, [], 1880, 1944);
    expect(describeProblems(problems)).toBe("");
  });

  test("1880: Bosnia Ottoman under Austro-Hungarian occupation, Cyprus under British, Macedonia and Thessaly Ottoman", () => {
    expect(of(1880, SARAJEVO)).toEqual(occ("ottoman-empire", "austria-hungary"));
    expect(label(1880, SARAJEVO)).toEqual({ name: "Ottoman Empire", ruler: "Austria-Hungary", occupied: true });
    expect(of(1880, NICOSIA)).toEqual(occ("ottoman-empire", "united-kingdom"));
    expect(of(1880, BELGRADE)).toEqual(own("serbia"));
    expect(of(1880, NOVI_SAD)).toEqual(own("austria-hungary"));
    expect(of(1880, "A0:MNE")).toEqual(own("montenegro"));
    expect(of(1880, SANJAK)).toEqual(own("ottoman-empire"));
    for (const atom of [SKOPJE, "A0:KOS", TIRANA, THESSALONIKI, LARISSA, CRETE, RHODES]) expect(of(1880, atom), atom).toEqual(own("ottoman-empire"));
    expect(of(1880, ATHENS)).toEqual(own("greece"));
    expect(of(1880, ZAGREB)).toEqual(own("austria-hungary"));
  });

  test("1881 to 1908: Thessaly Greek, occupied by the Turks at the end of 1897, Crete autonomous, Bosnia annexed", () => {
    expect(of(1881, LARISSA)).toEqual(own("greece"));
    expect(of(1897, LARISSA)).toEqual(occ("greece", "ottoman-empire"));
    expect(label(1897, LARISSA)).toEqual({ name: "Greece", ruler: "Ottoman Empire", occupied: true });
    expect(of(1898, LARISSA)).toEqual(own("greece"));
    expect(of(1900, CRETE)).toEqual(own("crete"));
    expect(of(1908, SARAJEVO)).toEqual(own("austria-hungary"));
    expect(holder(1908, SARAJEVO)?.name).toBe("Bosnia and Herzegovina");
  });

  test("1912 and 1913: the Balkan Wars, the Dodecanese occupied by Italy, Albania independent", () => {
    expect(of(1912, SKOPJE)).toEqual(occ("ottoman-empire", "serbia"));
    expect(of(1912, THESSALONIKI)).toEqual(occ("ottoman-empire", "greece"));
    expect(of(1912, "A0:MNE~north-east")).toEqual(occ("ottoman-empire", "montenegro"));
    expect(of(1912, RHODES)).toEqual(occ("ottoman-empire", "italy"));
    expect(of(1912, CRETE)).toEqual(own("greece"));
    expect(of(1913, THESSALONIKI)).toEqual(own("greece"));
    expect(holder(1913, THESSALONIKI)?.name).toBe("Greece");
    expect(of(1913, SKOPJE)).toEqual(own("serbia"));
    expect(of(1913, "A0:KOS")).toEqual(own("serbia"));
    expect(of(1913, TIRANA)).toEqual(own("albania"));
    expect(of(1913, LESBOS)).toEqual(occ("ottoman-empire", "greece"));
    expect(of(1914, LESBOS)).toEqual(own("greece"));
    expect(of(1913, XANTHI)).toEqual(own("bulgaria"));
  });

  test("1914 to 1918: Cyprus annexed, Serbia, Montenegro and Albania occupied, a second Greek government at Salonika", () => {
    expect(of(1914, NICOSIA)).toEqual(ruled("cyprus", "united-kingdom"));
    expect(label(1914, NICOSIA)).toEqual({ name: "Cyprus", ruler: "United Kingdom" });
    expect(of(1914, BELGRADE)).toEqual(own("serbia"));
    expect(of(1915, BELGRADE)).toEqual(occ("serbia", "austria-hungary"));
    expect(of(1915, NIS)).toEqual(occ("serbia", "bulgaria"));
    expect(of(1915, SKOPJE)).toEqual(occ("serbia", "bulgaria"));
    expect(of(1916, "A0:MNE")).toEqual(occ("montenegro", "austria-hungary"));
    expect(of(1916, TIRANA)).toEqual(occ("albania", "austria-hungary"));
    expect(of(1916, "A1:GRC:GR-A")).toEqual(occ("greece", "bulgaria"));
    expect(of(1916, THESSALONIKI)).toEqual(own("greece"));
    expect(holder(1916, THESSALONIKI)?.name).toBe("Provisional Government of National Defence");
    expect(holder(1916, ATHENS)?.name).toBe("Greece");
    expect(holder(1917, THESSALONIKI)?.name).toBe("Greece");
  });

  test("1918 to 1924: the Kingdom of Serbs, Croats and Slovenes, Italy in Istria, Dalmatia and Albania, Western Thrace", () => {
    for (const atom of [BELGRADE, ZAGREB, SARAJEVO, "A0:MNE", SKOPJE, NOVI_SAD, "A0:SVN"]) {
      expect(of(1918, atom), atom).toEqual(own("yugoslavia"));
      expect(holder(1918, atom)?.name, atom).toBe("Kingdom of Serbs, Croats and Slovenes");
    }
    expect(of(1918, ISTRIA)).toEqual(own("italy"));
    expect(of(1918, "A0:SVN~littoral")).toEqual(own("italy"));
    expect(of(1920, ZADAR)).toEqual(occ("yugoslavia", "italy"));
    expect(of(1923, ZADAR)).toEqual(own("yugoslavia"));
    expect(of(1919, TIRANA)).toEqual(occ("albania", "italy"));
    expect(of(1920, TIRANA)).toEqual(own("albania"));
    expect(of(1919, XANTHI)).toEqual(occ("bulgaria", "allies"));
    expect(label(1919, XANTHI)).toEqual({ name: "Bulgaria", ruler: "Allied Powers", occupied: true });
    expect(of(1920, XANTHI)).toEqual(own("greece"));
    // Italian Fiume (1924) is the smaller part of the Primorje-Gorski Kotar atom, which follows its larger, Yugoslav part (docs/conventions.md, Atoms).
    expect(of(1924, ISTRIA)).toEqual(own("italy"));
    expect(of(1924, RIJEKA)).toEqual(own("yugoslavia"));
    expect(of(1924, RHODES)).toEqual(ruled("dodecanese", "italy"));
    expect(holder(1930, BELGRADE)?.name).toBe("Yugoslavia");
  });

  test("1939 to 1943: Italy in Albania, the partition of Yugoslavia, the occupation of Greece", () => {
    expect(of(1940, TIRANA)).toEqual(occ("albania", "italy"));
    expect(label(1940, TIRANA)).toEqual({ name: "Albania", ruler: "Italy", occupied: true });
    expect(of(1940, ATHENS)).toEqual(own("greece"));
    expect(of(1941, ZAGREB)).toEqual(own("croatia"));
    expect(holder(1941, ZAGREB)?.name).toBe("Independent State of Croatia");
    expect(of(1941, SARAJEVO)).toEqual(own("croatia"));
    expect(of(1941, BELGRADE)).toEqual(occ("yugoslavia", "germany"));
    expect(holder(1941, BELGRADE)?.name).toBe("Serbia");
    expect(of(1941, NIS)).toEqual(occ("yugoslavia", "germany"));
    expect(of(1942, NIS)).toEqual(occ("yugoslavia", "bulgaria"));
    expect(of(1941, SKOPJE)).toEqual(own("bulgaria"));
    expect(of(1941, NOVI_SAD)).toEqual(own("hungary"));
    expect(of(1941, "A0:SVN")).toEqual(own("germany"));
    expect(of(1941, "A0:KOS")).toEqual(occ("albania", "italy"));
    expect(of(1941, "A0:MNE")).toEqual(occ("yugoslavia", "italy"));
    expect(of(1941, ATHENS)).toEqual(occ("greece", "germany"));
    expect(of(1941, LARISSA)).toEqual(occ("greece", "italy"));
    expect(of(1941, CRETE)).toEqual(occ("greece", "germany"));
    expect(of(1941, XANTHI)).toEqual(own("bulgaria"));
    expect(of(1943, LARISSA)).toEqual(occ("greece", "germany"));
    expect(of(1943, TIRANA)).toEqual(occ("albania", "germany"));
    expect(of(1943, RHODES)).toEqual(occ("dodecanese", "germany"));
    expect(of(1943, ISTRIA)).toEqual(occ("italy", "germany"));
  });

  test("1944: Greece, Albania, Serbia, Macedonia and Dalmatia freed; Croatia, Bosnia and Slovenia still Axis-held", () => {
    for (const atom of [ATHENS, THESSALONIKI, LARISSA, XANTHI, LESBOS]) expect(of(1944, atom), atom).toEqual(own("greece"));
    expect(of(1944, TIRANA)).toEqual(own("albania"));
    for (const atom of [BELGRADE, NIS, NOVI_SAD, SKOPJE, ZADAR, "A0:MNE"]) {
      expect(of(1944, atom), atom).toEqual(own("yugoslavia"));
      expect(holder(1944, atom)?.name, atom).toBe("Yugoslavia");
    }
    expect(of(1944, ZAGREB)).toEqual(own("croatia"));
    expect(of(1944, SARAJEVO)).toEqual(own("croatia"));
    expect(of(1944, "A0:SVN")).toEqual(own("germany"));
    expect(of(1944, RHODES)).toEqual(occ("dodecanese", "germany"));
    expect(of(1944, NICOSIA)).toEqual(ruled("cyprus", "united-kingdom"));
  });
});
