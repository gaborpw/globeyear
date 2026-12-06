// Fact tests for the first slice of the 1880 to 1944 rows of europe-ussr (work item 9a, docs/1880-1944-plan.md): Germany, the Austrian and Czech lands,
// Alsace-Lorraine, North Schleswig, Denmark, the Low Countries, Switzerland and Liechtenstein. Each date was checked against the row's cited page.
// The region's coverage gate still starts in 1945 until 9d, so the slice's own atoms are checked here from 1880 (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources, realAtoms, realPeriods } from "../../src/real.ts";
import { checkCoverage, describeProblems } from "../../src/world.ts";
import { holder, label } from "./helpers.ts";

/** The atoms whose 1880 to 1944 holders 9a writes: each has exactly one holder on every 31 December from 1880. */
const SLICE = (id: string) =>
  /^A1:DEU:/.test(id) ||
  /^A1:AUT:/.test(id) ||
  /^A1:DNK:/.test(id) ||
  ["A1:FRA:FR-57", "A1:FRA:FR-67", "A1:FRA:FR-68", "A0:CZE", "A0:CZE~sudetenland", "A0:NLD", "A0:BEL", "A0:LUX", "A0:CHE", "A0:LIE"].includes(id);

const of = (year: number, atom: string) => {
  const h = holder(year, atom);
  return h && { polity: h.polity, ruler: h.ruler, occupied: h.occupied };
};

describe.skipIf(!hasSources())("europe-ussr 1880 to 1944, slice 9a", () => {
  test("the slice's atoms have exactly one holder on every 31 December from 1880 to 1944", () => {
    const atoms = realAtoms().filter((a) => SLICE(a.id));
    expect(atoms).toHaveLength(16 + 9 + 6 + 3 + 2 + 5);
    const ids = new Set(atoms.map((a) => a.id));
    const periods = realPeriods()
      .map((p) => ({ ...p, atoms: p.atoms.filter((id) => ids.has(id)) }))
      .filter((p) => p.atoms.length > 0);
    const problems = checkCoverage(periods, atoms, [], 1880, 1944);
    expect(describeProblems(problems)).toBe("");
  });

  test("1913: the German Empire holds Alsace-Lorraine and North Schleswig; Austria-Hungary holds Austria and Bohemia", () => {
    for (const atom of ["A1:FRA:FR-57", "A1:FRA:FR-67", "A1:FRA:FR-68", "A1:DNK:DK-83~north-schleswig", "A1:DEU:DE-BY", "A1:DEU:DE-RP", "A1:DEU:DE-SL"]) {
      expect(of(1913, atom), atom).toEqual({ polity: "germany", ruler: null, occupied: false });
    }
    for (const atom of ["A1:AUT:AT-9", "A1:AUT:AT-1", "A0:CZE", "A0:CZE~sudetenland"]) {
      expect(of(1913, atom), atom).toEqual({ polity: "austria-hungary", ruler: null, occupied: false });
    }
    expect(holder(1913, "A0:CZE")?.name).toBe("Austria-Hungary");
  });

  test("the First World War: Belgium and Luxembourg under German occupation, the Netherlands neutral", () => {
    expect(of(1916, "A0:BEL")).toEqual({ polity: "belgium", ruler: "germany", occupied: true });
    expect(label(1916, "A0:BEL")).toEqual({ name: "Belgium", ruler: "Germany", occupied: true });
    expect(of(1916, "A0:LUX")).toEqual({ polity: "luxembourg", ruler: "germany", occupied: true });
    expect(of(1916, "A0:NLD")).toEqual({ polity: "netherlands", ruler: null, occupied: false });
    expect(of(1918, "A0:BEL")).toEqual({ polity: "belgium", ruler: null, occupied: false });
  });

  test("1918 and 1919: Alsace-Lorraine is French from the Armistice; the left bank of the Rhine is under French occupation", () => {
    expect(of(1918, "A1:FRA:FR-67")).toEqual({ polity: "france", ruler: null, occupied: false });
    expect(of(1919, "A1:FRA:FR-57")).toEqual({ polity: "france", ruler: null, occupied: false });
    expect(of(1919, "A1:DEU:DE-RP")).toEqual({ polity: "germany", ruler: "france", occupied: true });
    expect(label(1919, "A1:DEU:DE-RP")).toEqual({ name: "Germany", ruler: "France", occupied: true });
    expect(of(1919, "A1:DEU:DE-SL")).toEqual({ polity: "germany", ruler: "france", occupied: true });
    expect(of(1918, "A1:AUT:AT-9")).toEqual({ polity: "austria", ruler: null, occupied: false });
    expect(of(1918, "A0:CZE")).toEqual({ polity: "czechoslovakia", ruler: null, occupied: false });
    expect(of(1919, "A1:AUT:AT-1")).toEqual({ polity: "hungary", ruler: null, occupied: false });
  });

  test("1923: the Saar under the League, North Schleswig Danish, Burgenland Austrian, the Rhineland still occupied", () => {
    expect(of(1923, "A1:DEU:DE-SL")).toEqual({ polity: "saar", ruler: null, occupied: false });
    expect(of(1923, "A1:DNK:DK-83~north-schleswig")).toEqual({ polity: "denmark", ruler: null, occupied: false });
    expect(of(1923, "A1:AUT:AT-1")).toEqual({ polity: "austria", ruler: null, occupied: false });
    expect(of(1929, "A1:DEU:DE-RP")?.ruler).toBe("france");
    expect(of(1930, "A1:DEU:DE-RP")).toEqual({ polity: "germany", ruler: null, occupied: false });
    expect(of(1934, "A1:DEU:DE-SL")?.polity).toBe("saar");
    expect(of(1935, "A1:DEU:DE-SL")?.polity).toBe("germany");
  });

  test("1938 and 1939: Austria and the Sudetenland annexed, Bohemia and Moravia occupied", () => {
    expect(of(1937, "A1:AUT:AT-3")?.polity).toBe("austria");
    expect(of(1938, "A1:AUT:AT-3")).toEqual({ polity: "germany", ruler: null, occupied: false });
    expect(of(1938, "A0:CZE~sudetenland")).toEqual({ polity: "germany", ruler: null, occupied: false });
    expect(of(1938, "A0:CZE")).toEqual({ polity: "czechoslovakia", ruler: null, occupied: false });
    expect(of(1939, "A0:CZE")).toEqual({ polity: "czechoslovakia", ruler: "germany", occupied: true });
    expect(label(1939, "A0:CZE")).toEqual({ name: "Bohemia and Moravia", ruler: "Germany", occupied: true });
  });

  test("1942: the Low Countries and Denmark occupied, Alsace-Lorraine and Luxembourg annexed in fact", () => {
    for (const atom of ["A0:NLD", "A0:BEL", "A1:DNK:DK-82", "A1:DNK:DK-83~north-schleswig"]) {
      expect(of(1942, atom)?.ruler, atom).toBe("germany");
      expect(of(1942, atom)?.occupied, atom).toBe(true);
    }
    expect(label(1942, "A0:NLD")).toEqual({ name: "Netherlands", ruler: "Germany", occupied: true });
    for (const atom of ["A1:FRA:FR-67", "A0:LUX"]) expect(of(1942, atom), atom).toEqual({ polity: "germany", ruler: null, occupied: false });
    expect(holder(1942, "A0:LUX")?.name).toBe("Luxembourg");
    expect(of(1942, "A0:CHE")).toEqual({ polity: "switzerland", ruler: null, occupied: false });
  });

  test("1944: Belgium, Luxembourg, Metz and Strasbourg freed; the Netherlands, the Colmar Pocket and Germany still held", () => {
    expect(of(1944, "A0:BEL")).toEqual({ polity: "belgium", ruler: null, occupied: false });
    expect(of(1944, "A0:LUX")).toEqual({ polity: "luxembourg", ruler: null, occupied: false });
    expect(of(1944, "A1:FRA:FR-57")?.polity).toBe("france");
    expect(of(1944, "A1:FRA:FR-67")?.polity).toBe("france");
    expect(of(1944, "A1:FRA:FR-68")?.polity).toBe("germany");
    expect(of(1944, "A0:NLD")?.ruler).toBe("germany");
    expect(of(1944, "A1:DEU:DE-BE")?.polity).toBe("germany");
    expect(of(1944, "A1:AUT:AT-9")?.polity).toBe("germany");
  });

  test("the floor moves to 1880 for the states that held their land unchanged", () => {
    expect(of(1880, "A0:CHE")?.polity).toBe("switzerland");
    expect(of(1880, "A0:LIE")?.polity).toBe("liechtenstein");
    expect(of(1880, "A0:NLD")?.polity).toBe("netherlands");
    expect(of(1880, "A1:DNK:DK-84")?.polity).toBe("denmark");
  });
});
