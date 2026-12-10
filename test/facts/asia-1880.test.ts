// Fact tests for the 1880 to 1944 rows of asia-middle-east (work item 11, docs/1880-1944-plan.md), written under Peter's majority rule of
// 9 December 2026: each atom has one holder per 31 December, whoever held most of it. The rows complete the region, so asia-middle-east is in
// REGIONS_FROM_EARLIEST and its coverage gate (regionCoverage) starts in 1880. About two key years per major country (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources } from "../../src/real.ts";
import { REGIONS_FROM_EARLIEST, coverageFrom } from "../../src/years.ts";
import { describeProblems } from "../../src/world.ts";
import { holder, label, regionCoverage } from "./helpers.ts";

const of = (year: number, atom: string) => {
  const h = holder(year, atom);
  return h && { polity: h.polity, ruler: h.ruler, occupied: h.occupied };
};
const own = (polity: string) => ({ polity, ruler: null, occupied: false });
const under = (polity: string, ruler: string) => ({ polity, ruler, occupied: false });
const occ = (polity: string, ruler: string) => ({ polity, ruler, occupied: true });

const ANKARA = "A0:TUR";
const KARS = "A0:TUR~kars";
const HATAY = "A0:TUR~hatay";
const DAMASCUS = "A0:SYR";
const BEIRUT = "A0:LBN";
const JERUSALEM = "A0:ISR";
const AMMAN = "A0:JOR";
const BAGHDAD = "A0:IRQ";
const RIYADH = "A0:SAU";
const SANAA = "A1:YEM:YE-SN";
const ADEN = "A1:YEM:YE-AD";
const TEHRAN = "A0:IRN";
const KABUL = "A0:AFG";
const DELHI = "A1:IND:IN-DL";
const GOA = "A1:IND:IN-GA";
const MANDALAY = "A0:MMR~upper-burma";
const RANGOON = "A0:MMR";
const BEIJING = "A1:CHN:CN-BJ";
const SHENYANG = "A1:CHN:CN-LN";
const CHONGQING = "A1:CHN:CN-CQ";
const LHASA = "A1:CHN:CN-XZ";
const ULAANBAATAR = "A0:MNG";
const SEOUL = "A0:KOR";
const PYONGYANG = "A0:PRK";
const TAIPEI = "A0:TWN";
const TOKYO = "A0:JPN";
const MANILA = "A0:PHL";
const JAKARTA = "A1:IDN:ID-JK";
const KUALA_LUMPUR = "A1:MYS:MY-14";
const ALOR_SETAR = "A1:MYS:MY-02";
const SINGAPORE = "A0:SGP";
const HANOI = "A1:VNM:VN-HN";
const SAIGON = "A1:VNM:VN-SG";
const VIENTIANE = "A0:LAO";
const SAYABOURY = "A0:LAO~luang-prabang-right-bank";
const BANGKOK = "A0:THA";
const HONG_KONG = "A0:HKG";

describe.skipIf(!hasSources())("asia and the middle east 1880 to 1944, item 11", () => {
  test("asia-middle-east is complete, so its gate starts in 1880 and every atom has one holder on every 31 December", () => {
    expect(REGIONS_FROM_EARLIEST).toContain("asia-middle-east");
    expect(coverageFrom("asia-middle-east")).toBe(1880);
    expect(describeProblems(regionCoverage("asia-middle-east"))).toBe("");
  });

  test("Anatolia: the Ottoman Empire, then the Ankara government from 1920; Kars Russian to 1916; Hatay French Syria to 1938", () => {
    expect(of(1880, ANKARA)).toEqual(own("ottoman-empire"));
    expect(of(1919, ANKARA)).toEqual(own("ottoman-empire"));
    expect(of(1920, ANKARA)).toEqual(own("turkey"));
    expect(of(1944, ANKARA)).toEqual(own("turkey"));
    expect(of(1900, KARS)).toEqual(own("russian-empire"));
    expect(of(1922, KARS)).toEqual(own("turkey"));
    expect(of(1930, HATAY)).toEqual(under("syria", "france"));
    expect(of(1939, HATAY)).toEqual(own("turkey"));
  });

  test("the Levant and Iraq: Ottoman, occupied in 1917 and 1918, then the mandates", () => {
    expect(of(1913, DAMASCUS)).toEqual(own("ottoman-empire"));
    expect(of(1919, DAMASCUS)).toEqual(own("syria"));
    expect(of(1925, DAMASCUS)).toEqual(under("syria", "france"));
    expect(of(1944, DAMASCUS)).toEqual(own("syria"));
    expect(of(1918, BEIRUT)).toEqual(occ("lebanon", "france"));
    expect(of(1943, BEIRUT)).toEqual(own("lebanon"));
    expect(of(1916, JERUSALEM)).toEqual(own("ottoman-empire"));
    expect(of(1917, JERUSALEM)).toEqual(occ("palestine-mandate", "united-kingdom"));
    expect(of(1930, JERUSALEM)).toEqual(under("palestine-mandate", "united-kingdom"));
    expect(of(1930, AMMAN)).toEqual(under("jordan", "united-kingdom"));
    expect(of(1916, BAGHDAD)).toEqual(own("ottoman-empire"));
    expect(of(1917, BAGHDAD)).toEqual(occ("iraq", "united-kingdom"));
    expect(of(1920, BAGHDAD)).toEqual(under("iraq", "united-kingdom"));
    expect(of(1932, BAGHDAD)).toEqual(own("iraq"));
  });

  test("Arabia, Yemen, Persia and Afghanistan", () => {
    expect(of(1895, RIYADH)).toEqual(own("jabal-shammar"));
    expect(of(1913, RIYADH)).toEqual(own("saudi-arabia"));
    expect(holder(1932, RIYADH)?.name).toBe("Saudi Arabia");
    expect(of(1900, SANAA)).toEqual(own("ottoman-empire"));
    expect(of(1920, SANAA)).toEqual(own("yemen-north"));
    expect(of(1900, ADEN)).toEqual(under("yemen-south", "united-kingdom"));
    expect(holder(1900, TEHRAN)?.name).toBe("Persia");
    expect(holder(1940, TEHRAN)?.name).toBe("Iran");
    expect(of(1900, KABUL)).toEqual(own("afghanistan"));
  });

  test("South Asia: British India with the princely states, Portuguese Goa, and Burma", () => {
    expect(of(1900, DELHI)).toEqual(under("india-british", "united-kingdom"));
    expect(of(1944, DELHI)).toEqual(under("india-british", "united-kingdom"));
    expect(of(1900, GOA)).toEqual(under("portuguese-india", "portugal"));
    expect(of(1880, MANDALAY)).toEqual(own("myanmar"));
    expect(of(1900, MANDALAY)).toEqual(under("myanmar", "united-kingdom"));
    expect(of(1942, RANGOON)).toEqual(occ("myanmar", "japan"));
  });

  test("China: Qing to 1911, the Republic from 1912, Manchukuo from 1932, the Japanese occupation from 1937", () => {
    expect(of(1911, BEIJING)).toEqual(own("china"));
    expect(holder(1911, BEIJING)?.name).toBe("China");
    expect(holder(1912, BEIJING)?.name).toBe("Republic of China");
    expect(of(1938, BEIJING)).toEqual(occ("china", "japan"));
    expect(of(1902, SHENYANG)).toEqual(occ("china", "russian-empire"));
    expect(of(1931, SHENYANG)).toEqual(occ("china", "japan"));
    expect(of(1935, SHENYANG)).toEqual(own("manchukuo"));
    expect(of(1944, CHONGQING)).toEqual(own("china"));
    expect(of(1900, LHASA)).toEqual(under("tibet", "china"));
    expect(of(1920, LHASA)).toEqual(own("tibet"));
    expect(of(1900, ULAANBAATAR)).toEqual(own("china"));
    expect(of(1915, ULAANBAATAR)).toEqual(own("mongolia"));
    expect(of(1920, ULAANBAATAR)).toEqual(occ("mongolia", "china"));
    expect(of(1930, ULAANBAATAR)).toEqual(own("mongolia"));
    expect(of(1941, HONG_KONG)).toEqual(occ("hong-kong", "japan"));
  });

  test("Manchukuo, a puppet state, is its own polity with no ruler from 1932 to 1944", () => {
    // docs/conventions.md, "Puppet and client states": Manchukuo is named there as its own polity with no ruler.
    const CHANGCHUN = "A1:CHN:CN-JL";
    const HARBIN = "A1:CHN:CN-HL";
    expect(of(1931, SHENYANG)).toEqual(occ("china", "japan"));
    expect(of(1931, CHANGCHUN)).toEqual(occ("china", "japan"));
    expect(of(1931, HARBIN)).toEqual(own("china"));
    expect(holder(1931, HARBIN)?.name).toBe("Republic of China");
    for (const year of [1932, 1933, 1938, 1944]) {
      for (const atom of [SHENYANG, CHANGCHUN, HARBIN]) {
        expect(of(year, atom)).toEqual(own("manchukuo"));
        expect(holder(year, atom)?.name).toBe("Manchukuo");
      }
    }
    expect(label(1935, SHENYANG)).toEqual({ name: "Manchukuo", ruler: null });
    expect(of(1945, SHENYANG)).toEqual(own("china"));
  });

  test("Korea, Taiwan and Japan", () => {
    expect(of(1900, SEOUL)).toEqual(own("korea"));
    expect(of(1938, SEOUL)).toEqual(under("korea", "japan"));
    expect(of(1938, PYONGYANG)).toEqual(under("korea", "japan"));
    expect(of(1894, TAIPEI)).toEqual(own("china"));
    expect(of(1900, TAIPEI)).toEqual(under("taiwan", "japan"));
    expect(of(1880, TOKYO)).toEqual(own("japan"));
    expect(of(1944, TOKYO)).toEqual(own("japan"));
  });

  test("Southeast Asia: the colonies and the Japanese occupations at year end", () => {
    expect(of(1890, MANILA)).toEqual(under("philippines", "spain"));
    expect(of(1898, MANILA)).toEqual(own("philippines"));
    expect(of(1920, MANILA)).toEqual(under("philippines", "united-states"));
    expect(of(1943, MANILA)).toEqual(occ("philippines", "japan"));
    expect(of(1900, JAKARTA)).toEqual(under("indonesia", "netherlands"));
    expect(of(1942, JAKARTA)).toEqual(occ("indonesia", "japan"));
    expect(of(1900, KUALA_LUMPUR)).toEqual(under("malaya", "united-kingdom"));
    expect(of(1900, ALOR_SETAR)).toEqual(under("malaya", "thailand"));
    expect(of(1910, ALOR_SETAR)).toEqual(under("malaya", "united-kingdom"));
    expect(of(1941, ALOR_SETAR)).toEqual(occ("malaya", "japan"));
    expect(of(1942, SINGAPORE)).toEqual(occ("singapore", "japan"));
    expect(of(1880, HANOI)).toEqual(own("vietnam"));
    expect(of(1880, SAIGON)).toEqual(under("vietnam", "france"));
    expect(holder(1900, HANOI)?.name).toBe("French Indochina");
    expect(of(1890, VIENTIANE)).toEqual(own("thailand"));
    expect(of(1900, VIENTIANE)).toEqual(under("laos", "france"));
    expect(of(1941, SAYABOURY)).toEqual(own("thailand"));
    expect(holder(1900, BANGKOK)?.name).toBe("Siam");
    expect(holder(1940, BANGKOK)?.name).toBe("Thailand");
  });
});
