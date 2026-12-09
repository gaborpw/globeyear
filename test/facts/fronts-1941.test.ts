// Fact tests for the year-end front of 31 December 1941 (work item 8, docs/1880-1944-plan.md): the eight provinces the front cuts by 3,000 km2
// or more, drawn from the dated lines of Ziemke and Bauer, Moscow to Stalingrad (CMH Pub 30-12-1), Maps 7, 8, 10 and 11. Each holder was checked
// against the map and the text the cut's note cites.
import { describe, expect, test } from "vitest";
import { hasSources } from "../../src/real.ts";
import { holder, label } from "./helpers.ts";

const of = (year: number, atom: string) => {
  const h = holder(year, atom);
  return h && { polity: h.polity, ruler: h.ruler, occupied: h.occupied };
};
const own = (polity: string) => ({ polity, ruler: null, occupied: false });
const occ = (polity: string, ruler: string) => ({ polity, ruler, occupied: true });

describe.skipIf(!hasSources())("the front of 31 December 1941", () => {
  test("west of the front: the German side of Leningrad, Novgorod, Tver and Moscow provinces", () => {
    for (const atom of ["A1:RUS:RU-LEN~south-west-1941", "A1:RUS:RU-NGR~west-1941", "A1:RUS:RU-TVE~south-west-1941", "A1:RUS:RU-MOW~west-1941"]) {
      expect(of(1940, atom), atom).toEqual(own("ussr"));
      expect(of(1941, atom), atom).toEqual(occ("ussr", "germany"));
    }
    expect(label(1941, "A1:RUS:RU-NGR~west-1941")).toEqual({ name: "Russia", ruler: "Germany", occupied: true });
    for (const atom of ["A1:RUS:RU-LEN", "A1:RUS:RU-NGR", "A1:RUS:RU-TVE", "A1:RUS:RU-MOW"]) expect(of(1941, atom), atom).toEqual(own("ussr"));
  });

  test("the siege of Leningrad and the Demyansk salient carry on; the land west of Moscow is free from 1942", () => {
    expect(of(1942, "A1:RUS:RU-LEN~south-west-1941")).toEqual(occ("ussr", "germany"));
    expect(of(1943, "A1:RUS:RU-LEN~south-west-1941")).toEqual(occ("ussr", "germany"));
    expect(of(1944, "A1:RUS:RU-LEN~south-west-1941")).toEqual(own("ussr"));
    expect(of(1942, "A1:RUS:RU-NGR~west-1941")).toEqual(occ("ussr", "germany"));
    expect(of(1943, "A1:RUS:RU-NGR~west-1941")).toEqual(occ("ussr", "germany"));
    expect(of(1944, "A1:RUS:RU-NGR~west-1941")).toEqual(own("ussr"));
    for (const atom of ["A1:RUS:RU-TVE~south-west-1941", "A1:RUS:RU-MOW~west-1941"]) expect(of(1942, atom), atom).toEqual(own("ussr"));
  });

  test("east of the front: the Soviet side of Kaluga, Orel and Kharkiv provinces and the Kerch Peninsula", () => {
    for (const atom of ["A1:RUS:RU-KLU~east-1941", "A1:RUS:RU-ORL~east-1941", "A1:UKR:UA-63~east-1941", "A1:RUS:UA-43~kerch-1941"]) {
      expect(of(1941, atom), atom).toEqual(own("ussr"));
    }
    expect(of(1941, "A1:RUS:RU-KLU")).toEqual(occ("ussr", "germany"));
    expect(of(1941, "A1:RUS:RU-ORL")).toEqual(occ("ussr", "germany"));
    expect(of(1941, "A1:UKR:UA-63")).toEqual(occ("ussr", "germany"));
    expect(of(1941, "A1:RUS:UA-43")).toEqual(occ("ussr", "germany"));
    // In 1942 the Orel bulge held, while the Germans took the Donets and the Kerch Peninsula again.
    expect(of(1942, "A1:RUS:RU-ORL~east-1941")).toEqual(own("ussr"));
    expect(of(1942, "A1:UKR:UA-63~east-1941")).toEqual(occ("ussr", "germany"));
    expect(of(1942, "A1:RUS:UA-43~kerch-1941")).toEqual(occ("ussr", "germany"));
    expect(of(1940, "A1:RUS:UA-43~kerch-1941")).toEqual(own("ussr"));
    expect(of(1944, "A1:RUS:UA-43~kerch-1941")).toEqual(own("ussr"));
  });

  test("Belgorod province, not cut, goes whole to its larger side: Soviet in 1941, German from July 1942 to August 1943", () => {
    expect(of(1940, "A1:RUS:RU-BEL")).toEqual(own("ussr"));
    expect(of(1941, "A1:RUS:RU-BEL")).toEqual(own("ussr"));
    expect(of(1942, "A1:RUS:RU-BEL")).toEqual(occ("ussr", "germany"));
    expect(of(1943, "A1:RUS:RU-BEL")).toEqual(own("ussr"));
  });
});
