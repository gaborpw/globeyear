// Fact tests for the fourth slice of the 1880 to 1944 rows of europe-ussr, part three (work item 9d-3a, docs/1880-1944-plan.md): Ukraine and
// Belarus outside 9b and 9d-1, Moldova east of the Dniester, Crimea and Sevastopol, Georgia, Armenia, Azerbaijan, Kyrgyzstan, and Uzbekistan,
// Tajikistan and Turkmenistan with Khiva and Bukhara. Each date was checked against the row's cited page. European Russia, the North Caucasus,
// Siberia, the Far East and Kazakhstan are 9d-3b, which completes the region and adds it to REGIONS_FROM_EARLIEST.
// The region's coverage gate still starts in 1945 until then, so the slice's own atoms are checked here from 1880 (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources, noStateEntries, realAtoms, realPeriods } from "../../src/real.ts";
import { checkCoverage, describeProblems } from "../../src/world.ts";
import { holder, label } from "./helpers.ts";

const UKRAINE = ["05", "09", "12", "14", "18", "23", "30", "32", "35", "48", "51", "53", "59", "63", "65", "68", "71", "74"].map((n) => `A1:UKR:UA-${n}`);
const BELARUS = ["HM", "HO", "MA", "MI", "VI"].map((n) => `A1:BLR:BY-${n}`);
const WHOLE = [...UKRAINE, ...BELARUS, "A0:MDA~left-bank", "A1:RUS:UA-43", "A1:RUS:UA-40", "A0:GEO", "A0:ARM", "A0:AZE", "A0:KGZ"];

/** The atoms whose 1880 to 1944 holders 9d-3a writes: each has exactly one holder, or is listed as no state recorded, on every 31 December from 1880. */
const SLICE = (id: string) => /^A1:(UZB|TJK|TKM):/.test(id) || WHOLE.includes(id);

const of = (year: number, atom: string) => {
  const h = holder(year, atom);
  return h && { polity: h.polity, ruler: h.ruler, occupied: h.occupied };
};
const own = (polity: string) => ({ polity, ruler: null, occupied: false });
const under = (polity: string, ruler: string) => ({ polity, ruler, occupied: false });
const occ = (polity: string, ruler: string) => ({ polity, ruler, occupied: true });

const KYIV = "A1:UKR:UA-30";
const KHARKIV = "A1:UKR:UA-63";
const ODESA = "A1:UKR:UA-51";
const TIRASPOL = "A0:MDA~left-bank";
const SIMFEROPOL = "A1:RUS:UA-43";
const SEVASTOPOL = "A1:RUS:UA-40";
const MINSK = "A1:BLR:BY-HM";
const GOMEL = "A1:BLR:BY-HO";
const TBILISI = "A0:GEO";
const BAKU = "A0:AZE";
const YEREVAN = "A0:ARM";
const TASHKENT = "A1:UZB:UZ-TK";
const BUKHARA = "A1:UZB:UZ-BU";
const DUSHANBE = "A1:TJK:TJ-DU";
const KHIVA = "A1:UZB:UZ-XO";
const ASHGABAT = "A1:TKM:TM-A";
const MERV = "A1:TKM:TM-M";
const KRASNOVODSK = "A1:TKM:TM-B";
const WEST_PAMIR = "A1:TJK:TJ-GB~west-pamir";
const MURGHAB = "A1:TJK:TJ-GB";

describe.skipIf(!hasSources())("europe-ussr 1880 to 1944, slice 9d-3a", () => {
  test("the slice's atoms have exactly one holder on every 31 December from 1880 to 1944", () => {
    const atoms = realAtoms().filter((a) => SLICE(a.id));
    expect(atoms).toHaveLength(17 + 6 + 8 + WHOLE.length);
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

  test("1880 to 1913: the Russian Empire with its protectorates Bukhara and Khiva; the Turkmen oases and the Pamirs taken later", () => {
    for (const atom of [KYIV, MINSK, SIMFEROPOL, TBILISI, BAKU, YEREVAN, TASHKENT, KRASNOVODSK]) expect(of(1880, atom), atom).toEqual(own("russian-empire"));
    expect(of(1913, TASHKENT)).toEqual(own("russian-empire"));
    expect(of(1913, BUKHARA)).toEqual(under("bukhara", "russian-empire"));
    expect(holder(1913, BUKHARA)?.name).toBe("Bukhara");
    expect(label(1913, BUKHARA)).toEqual({ name: "Bukhara", ruler: "Russia" });
    expect(of(1913, DUSHANBE)).toEqual(under("bukhara", "russian-empire"));
    expect(of(1913, KHIVA)).toEqual(under("khiva", "russian-empire"));
    expect(holder(1880, ASHGABAT)).toBeUndefined();
    expect(of(1881, ASHGABAT)).toEqual(own("russian-empire"));
    expect(holder(1883, MERV)).toBeUndefined();
    expect(of(1884, MERV)).toEqual(own("russian-empire"));
    expect(holder(1880, WEST_PAMIR)).toBeUndefined();
    expect(of(1890, WEST_PAMIR)).toEqual(own("afghanistan"));
    expect(of(1913, WEST_PAMIR)).toEqual(under("bukhara", "russian-empire"));
    expect(holder(1890, MURGHAB)).toBeUndefined();
    expect(of(1913, MURGHAB)).toEqual(own("russian-empire"));
  });

  test("1917 to 1921: the Ukrainian People's Republic, the Whites and the Poles, the Transcaucasian republics, Bukhara and Khiva on their own", () => {
    expect(of(1917, KYIV)).toEqual(own("ukrainian-peoples-republic"));
    expect(of(1918, KYIV)).toEqual(own("ukrainian-peoples-republic"));
    expect(of(1917, KHARKIV)).toEqual(own("russian-sfsr"));
    expect(of(1919, KYIV)).toEqual(own("russian-sfsr"));
    expect(holder(1919, KYIV)?.name).toBe("Ukrainian SSR");
    expect(of(1919, ODESA)).toEqual(own("south-russia"));
    expect(of(1919, SIMFEROPOL)).toEqual(own("south-russia"));
    expect(of(1920, SIMFEROPOL)).toEqual(own("russian-sfsr"));
    expect(of(1919, MINSK)).toEqual(own("poland"));
    expect(of(1920, MINSK)).toEqual(own("russian-sfsr"));
    expect(of(1917, TBILISI)).toEqual(own("transcaucasia"));
    expect(of(1919, TBILISI)).toEqual(own("georgia"));
    expect(of(1920, TBILISI)).toEqual(own("georgia"));
    expect(of(1921, TBILISI)).toEqual(own("russian-sfsr"));
    expect(of(1919, BAKU)).toEqual(own("azerbaijan"));
    expect(of(1920, BAKU)).toEqual(own("russian-sfsr"));
    expect(of(1920, YEREVAN)).toEqual(own("russian-sfsr"));
    expect(of(1918, ASHGABAT)).toEqual(own("transcaspia"));
    expect(of(1919, ASHGABAT)).toEqual(own("russian-sfsr"));
    expect(of(1919, KRASNOVODSK)).toEqual(own("transcaspia"));
    expect(of(1919, BUKHARA)).toEqual(own("bukhara"));
    expect(of(1920, BUKHARA)).toEqual(own("bukharan-peoples-republic"));
    expect(of(1920, DUSHANBE)).toEqual(own("bukhara"));
    expect(of(1919, KHIVA)).toEqual(own("khiva"));
    expect(of(1920, KHIVA)).toEqual(own("khorezm"));
  });

  test("1922 to 1940: the Soviet Union, with Central Asia's people's republics delimited in 1924", () => {
    expect(of(1922, KYIV)).toEqual(own("ussr"));
    expect(holder(1922, KYIV)?.name).toBe("Soviet Union");
    for (const atom of [MINSK, TBILISI, TASHKENT, SIMFEROPOL, TIRASPOL]) expect(of(1922, atom), atom).toEqual(own("ussr"));
    expect(of(1923, BUKHARA)).toEqual(own("bukharan-peoples-republic"));
    expect(of(1923, KHIVA)).toEqual(own("khorezm"));
    for (const atom of [BUKHARA, KHIVA, DUSHANBE]) expect(of(1924, atom), atom).toEqual(own("ussr"));
  });

  test("1941 to 1944: German and Romanian occupation and the year-end lines", () => {
    expect(of(1941, KYIV)).toEqual(occ("ussr", "germany"));
    expect(of(1942, KYIV)).toEqual(occ("ussr", "germany"));
    expect(label(1942, KYIV)).toEqual({ name: "Ukraine", ruler: "Germany", occupied: true });
    expect(of(1943, KYIV)).toEqual(own("ussr"));
    expect(of(1941, ODESA)).toEqual(occ("ussr", "romania"));
    expect(of(1943, TIRASPOL)).toEqual(occ("ussr", "romania"));
    expect(of(1941, "A1:UKR:UA-09")).toEqual(own("ussr"));
    expect(of(1942, "A1:UKR:UA-09")).toEqual(occ("ussr", "germany"));
    expect(of(1941, SEVASTOPOL)).toEqual(own("ussr"));
    expect(of(1942, SEVASTOPOL)).toEqual(occ("ussr", "germany"));
    expect(of(1941, SIMFEROPOL)).toEqual(occ("ussr", "germany"));
    expect(of(1943, KHARKIV)).toEqual(own("ussr"));
    expect(of(1943, GOMEL)).toEqual(occ("ussr", "germany"));
    expect(of(1943, MINSK)).toEqual(occ("ussr", "germany"));
    for (const atom of [KYIV, ODESA, TIRASPOL, SEVASTOPOL, SIMFEROPOL, MINSK, GOMEL]) expect(of(1944, atom), atom).toEqual(own("ussr"));
    for (const atom of [TBILISI, TASHKENT, BUKHARA, ASHGABAT]) expect(of(1942, atom), atom).toEqual(own("ussr"));
  });
});
