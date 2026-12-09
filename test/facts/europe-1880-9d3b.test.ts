// Fact tests for the last slice of the 1880 to 1944 rows of europe-ussr (work item 9d-3b, docs/1880-1944-plan.md): Russia's 88 atoms (with the
// Arctic islands, Sakhalin and the Kurils, and Tuva), Kazakhstan and Baikonur. Each date was checked against the row's cited page. The slice
// completes the region, so europe-ussr is in REGIONS_FROM_EARLIEST and its coverage gate (test/facts/europe-ussr.test.ts) starts in 1880; the
// slice's own atoms are also checked here from 1880 (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources, noStateEntries, realAtoms, realPeriods } from "../../src/real.ts";
import { checkCoverage, describeProblems } from "../../src/world.ts";
import { REGIONS_FROM_EARLIEST, coverageFrom } from "../../src/years.ts";
import { holder, label } from "./helpers.ts";

/** Atoms of earlier slices that Natural Earth files under Russia: Kaliningrad and the Finnish pieces (9b), Crimea and Sevastopol (9d-3a). */
const EARLIER = ["A1:RUS:RU-KGD", "A1:RUS:RU-LEN~karelian-isthmus", "A1:RUS:RU-KR~ladoga-karelia", "A1:RUS:RU-MUR~petsamo", "A1:RUS:RU-MUR~salla", "A1:RUS:UA-43", "A1:RUS:UA-40"];

/** The atoms whose 1880 to 1944 holders 9d-3b writes: each has exactly one holder, or is listed as no state recorded, on every 31 December from 1880. */
const SLICE = (id: string) => (id.startsWith("A1:RUS:") && !EARLIER.includes(id)) || id === "A0:KAZ" || id === "A0:KAB";

const of = (year: number, atom: string) => {
  const h = holder(year, atom);
  return h && { polity: h.polity, ruler: h.ruler, occupied: h.occupied };
};
const own = (polity: string) => ({ polity, ruler: null, occupied: false });
const under = (polity: string, ruler: string) => ({ polity, ruler, occupied: false });
const occ = (polity: string, ruler: string) => ({ polity, ruler, occupied: true });

const MOSCOW = "A1:RUS:RU-MOS";
const PETERSBURG = "A1:RUS:RU-SPE";
const OMSK = "A1:RUS:RU-OMS";
const PERM = "A1:RUS:RU-PER";
const ORENBURG = "A1:RUS:RU-ORE";
const ARCHANGEL = "A1:RUS:RU-ARK";
const ROSTOV = "A1:RUS:RU-ROS";
const KRASNODAR = "A1:RUS:RU-KDA";
const VLADIKAVKAZ = "A1:RUS:RU-SE";
const KRASNOYARSK = "A1:RUS:RU-KYA";
const CHITA = "A1:RUS:RU-ZAB";
const VLADIVOSTOK = "A1:RUS:RU-PRI";
const KHABAROVSK = "A1:RUS:RU-KHA";
const SAKHALIN = "A1:RUS:RU-SAK";
const SOUTH_SAKHALIN = "A1:RUS:RU-SAK~south-sakhalin";
const KURILS = "A1:RUS:RU-SAK~kuril-islands";
const TUVA = "A1:RUS:RU-TY";
const FRANZ_JOSEF = "A1:RUS:RU-ARK~franz-josef-land";
const WRANGEL = "A1:RUS:RU-CHU~wrangel-island";
const SEVERNAYA_ZEMLYA = "A1:RUS:RU-KYA~severnaya-zemlya";
const ALMATY = "A0:KAZ";
const BAIKONUR = "A0:KAB";
const SMOLENSK = "A1:RUS:RU-SMO";
const PSKOV = "A1:RUS:RU-PSK";
const KURSK = "A1:RUS:RU-KRS";
const ELISTA = "A1:RUS:RU-KL";
const LENINGRAD = "A1:RUS:RU-LEN";

describe.skipIf(!hasSources())("europe-ussr 1880 to 1944, slice 9d-3b", () => {
  test("the slice's atoms have exactly one holder on every 31 December from 1880 to 1944", () => {
    const atoms = realAtoms().filter((a) => SLICE(a.id));
    // 90, and the seven pieces the front of 31 December 1941 cuts from Russian provinces and the Crimea (test/facts/fronts-1941.test.ts).
    expect(atoms).toHaveLength(97);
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

  test("the slice completes europe-ussr, whose coverage gate now starts in 1880", () => {
    expect(REGIONS_FROM_EARLIEST).toContain("europe-ussr");
    expect(coverageFrom("europe-ussr")).toBe(1880);
  });

  test("1880 to 1916: the Russian Empire, with the Kurils Japanese, South Sakhalin Japanese from 1905, and Tuva Chinese to 1911", () => {
    expect(of(1880, MOSCOW)).toEqual(own("russian-empire"));
    expect(holder(1880, MOSCOW)?.name).toBe("Russia");
    for (const atom of [PETERSBURG, OMSK, ARCHANGEL, VLADIVOSTOK, SAKHALIN, SOUTH_SAKHALIN, ALMATY, BAIKONUR]) expect(of(1880, atom), atom).toEqual(own("russian-empire"));
    expect(of(1916, MOSCOW)).toEqual(own("russian-empire"));
    expect(of(1880, KURILS)).toEqual(own("japan"));
    expect(of(1904, SOUTH_SAKHALIN)).toEqual(own("russian-empire"));
    expect(of(1905, SOUTH_SAKHALIN)).toEqual(own("japan"));
    expect(holder(1905, SOUTH_SAKHALIN)?.name).toBe("Karafuto");
    expect(of(1905, SAKHALIN)).toEqual(own("russian-empire"));
    expect(of(1880, TUVA)).toEqual(own("china"));
    expect(of(1914, TUVA)).toEqual(under("tuva", "russian-empire"));
    expect(holder(1914, TUVA)?.name).toBe("Uryankhai");
  });

  test("the Arctic islands are no state's until the Soviets occupied them", () => {
    // The Red October raised the Soviet flag on Wrangel Island in August 1924 but took the colony off and left; the first Soviet settlement came in 1926.
    expect(holder(1925, WRANGEL)).toBeUndefined();
    expect(of(1926, WRANGEL)).toEqual(own("ussr"));
    expect(holder(1928, FRANZ_JOSEF)).toBeUndefined();
    expect(of(1929, FRANZ_JOSEF)).toEqual(own("ussr"));
    expect(holder(1929, SEVERNAYA_ZEMLYA)).toBeUndefined();
    expect(of(1930, SEVERNAYA_ZEMLYA)).toEqual(own("ussr"));
  });

  test("1917 to 1922: the Civil War by its 31 December holders", () => {
    expect(of(1917, MOSCOW)).toEqual(own("russian-sfsr"));
    expect(holder(1917, MOSCOW)?.name).toBe("Soviet Russia");
    expect(of(1917, ROSTOV)).toEqual(own("don"));
    expect(of(1917, KRASNODAR)).toEqual(own("kuban"));
    expect(of(1917, VLADIKAVKAZ)).toEqual(own("terek"));
    expect(of(1917, ORENBURG)).toEqual(own("orenburg-cossacks"));
    expect(of(1917, OMSK)).toEqual(own("russian-sfsr"));
    expect(of(1917, ALMATY)).toEqual(own("alash-orda"));
    // Kolchak's Russian State held Omsk on 31 December 1918; Perm had been captured by Siberian troops by 26 December (FRUS 1918, Russia, vol. II).
    expect(of(1918, OMSK)).toEqual(own("russian-state"));
    expect(holder(1918, OMSK)?.name).toBe("Russian State");
    expect(of(1918, PERM)).toEqual(own("russian-state"));
    expect(of(1918, ARCHANGEL)).toEqual(own("northern-region"));
    expect(of(1918, ROSTOV)).toEqual(own("don"));
    expect(of(1918, KRASNODAR)).toEqual(own("south-russia"));
    expect(of(1918, ALMATY)).toEqual(own("alash-orda"));
    // Omsk on 31 December 1919: Soviet Russia recovered it on 14 November 1919 (Encyclopaedia Britannica, 13th ed., 1926, new vol. 3, p. 419),
    // and on 24 December the Bolsheviks held all territory west of Achinsk (FRUS 1919, Russia, p. 232), so it is not Kolchak's.
    expect(of(1919, OMSK)).toEqual(own("russian-sfsr"));
    expect(of(1919, KRASNOYARSK)).toEqual(own("russian-state"));
    expect(of(1919, ROSTOV)).toEqual(own("south-russia"));
    expect(of(1919, ARCHANGEL)).toEqual(own("northern-region"));
    expect(of(1919, CHITA)).toEqual(own("russian-state"));
    expect(of(1920, CHITA)).toEqual(own("far-eastern-republic"));
    expect(holder(1920, CHITA)?.name).toBe("Far Eastern Republic");
    expect(of(1920, ARCHANGEL)).toEqual(own("russian-sfsr"));
    expect(of(1920, ROSTOV)).toEqual(own("russian-sfsr"));
    // Vladivostok on 31 December 1921: neither the Far Eastern Republic nor Japan, but the Priamur Provisional Government, which had
    // originated about three months before August 1921 and whose area ran from Pogranichnaya to the Ussuri (FRUS 1921, vol. II, p. 730); the
    // White partisans had taken Khabarovsk by 13 December 1921 (same volume, p. 732).
    expect(of(1920, VLADIVOSTOK)).toEqual(own("far-eastern-republic"));
    expect(of(1921, VLADIVOSTOK)).toEqual(own("priamurye"));
    expect(of(1921, KHABAROVSK)).toEqual(own("priamurye"));
    expect(of(1921, CHITA)).toEqual(own("far-eastern-republic"));
    expect(of(1920, SAKHALIN)).toEqual(occ("far-eastern-republic", "japan"));
    expect(of(1919, TUVA)).toEqual(own("china"));
  });

  test("1922 to 1940: the Soviet Union, with Japan in North Sakhalin to 1925 and Tannu Tuva on its own", () => {
    for (const atom of [MOSCOW, OMSK, VLADIVOSTOK, CHITA, ROSTOV]) expect(of(1922, atom), atom).toEqual(own("ussr"));
    expect(of(1923, ALMATY)).toEqual(own("ussr"));
    expect(holder(1923, ALMATY)?.name).toBe("Soviet Union");
    expect(of(1923, BAIKONUR)).toEqual(own("ussr"));
    expect(of(1924, SAKHALIN)).toEqual(occ("ussr", "japan"));
    expect(label(1924, SAKHALIN)).toEqual({ name: "Sakhalin", ruler: "Japan", occupied: true });
    expect(of(1925, SAKHALIN)).toEqual(own("ussr"));
    expect(of(1930, TUVA)).toEqual(own("tuva"));
    expect(holder(1930, TUVA)?.name).toBe("Tannu Tuva");
    expect(of(1940, SOUTH_SAKHALIN)).toEqual(own("japan"));
    expect(of(1940, KURILS)).toEqual(own("japan"));
  });

  test("1941 to 1944: German occupation at the year-end lines", () => {
    expect(of(1941, SMOLENSK)).toEqual(occ("ussr", "germany"));
    expect(of(1942, SMOLENSK)).toEqual(occ("ussr", "germany"));
    expect(label(1942, SMOLENSK)).toEqual({ name: "Russia", ruler: "Germany", occupied: true });
    expect(of(1943, SMOLENSK)).toEqual(own("ussr"));
    expect(of(1944, SMOLENSK)).toEqual(own("ussr"));
    expect(of(1942, KURSK)).toEqual(occ("ussr", "germany"));
    expect(of(1943, KURSK)).toEqual(own("ussr"));
    expect(of(1943, PSKOV)).toEqual(occ("ussr", "germany"));
    expect(of(1944, PSKOV)).toEqual(own("ussr"));
    expect(of(1941, KRASNODAR)).toEqual(own("ussr"));
    expect(of(1942, KRASNODAR)).toEqual(occ("ussr", "germany"));
    expect(of(1942, ELISTA)).toEqual(occ("ussr", "germany"));
    expect(of(1943, ELISTA)).toEqual(own("ussr"));
    expect(of(1942, ROSTOV)).toEqual(occ("ussr", "germany"));
    for (const atom of [MOSCOW, LENINGRAD, PETERSBURG, OMSK]) for (const year of [1941, 1942, 1943]) expect(of(year, atom), `${atom} ${year}`).toEqual(own("ussr"));
    expect(of(1943, TUVA)).toEqual(own("tuva"));
    expect(of(1944, TUVA)).toEqual(own("ussr"));
    for (const atom of [MOSCOW, SMOLENSK, PSKOV, KRASNODAR, VLADIVOSTOK, SAKHALIN, ALMATY]) expect(of(1944, atom), atom).toEqual(own("ussr"));
  });
});
