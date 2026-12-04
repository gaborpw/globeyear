// Whole-table checks on the real data/periods.csv: every atom named is real and claimable, every ruler has rows, and no polity claims one atom twice at once (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { JOINT_RULERS } from "../../src/periods.ts";
import { hasSources, realAtoms, realPeriods, unclaimedIds } from "../../src/real.ts";
import { holder } from "./helpers.ts";
import { EARLIEST_YEAR } from "../../src/years.ts";

describe.skipIf(!hasSources())("the periods table", () => {
  const periods = realPeriods();

  test("every atom named in a row is a real atom", () => {
    const known = new Set(realAtoms().map((a) => a.id));
    const unknown = [...new Set(periods.flatMap((p) => p.atoms))].filter((id) => !known.has(id)).sort();
    expect(unknown).toEqual([]);
  });

  test("no row names an unclaimed atom", () => {
    const left = new Set(unclaimedIds());
    const named = periods.flatMap((p) => p.atoms.filter((id) => left.has(id)).map((id) => `${p.polity} ${id}`));
    expect(named).toEqual([]);
  });

  test("every ruler is the polity of some row, or a joint occupier", () => {
    const polities = new Set([...periods.map((p) => p.polity), ...JOINT_RULERS.keys()]);
    const orphans = [...new Set(periods.flatMap((p) => (p.ruler !== null && !polities.has(p.ruler) ? [p.ruler] : [])))].sort();
    expect(orphans).toEqual([]);
  });

  test("a note mentions the floor only as its leading floor; marker, and floor rows start on 1945-01-01 or, for the earlier rows, 1880-01-01", () => {
    const misplaced = periods.filter((p) => /\bfloor\b/.test(p.note) !== p.note.startsWith("floor;")).map((p) => `${p.polity} ${p.start}`);
    expect(misplaced).toEqual([]);
    const floorDays = [`${EARLIEST_YEAR}-01-01`, "1945-01-01"];
    const lateFloors = periods.filter((p) => p.note.startsWith("floor;") && !floorDays.includes(p.start)).map((p) => `${p.polity} ${p.start}`);
    expect(lateFloors).toEqual([]);
  });

  test("no two rows of one polity overlap in time on the same atom", () => {
    const overlaps: string[] = [];
    for (let i = 0; i < periods.length; i++) {
      for (let j = i + 1; j < periods.length; j++) {
        const a = periods[i];
        const b = periods[j];
        if (a.polity !== b.polity) continue;
        // Inclusive ranges overlap when each starts on or before the other ends; a null end is open.
        const meet = (a.end === null || b.start <= a.end) && (b.end === null || a.start <= b.end);
        if (!meet) continue;
        for (const id of a.atoms) if (b.atoms.includes(id)) overlaps.push(`${a.polity} ${id} ${a.start} ${b.start}`);
      }
    }
    expect(overlaps).toEqual([]);
  });

  test("a territory under its state's polity is named for the entity it was at the time", () => {
    const want: Array<[polity: string, atom: string, year: number, name: string]> = [
      ["denmark", "A0:FRO", 1950, "Faroe Islands"],
      ["denmark", "A0:FRO", 2020, "Faroe Islands"],
      ["denmark", "A0:GRL", 1953, "Greenland"],
      ["denmark", "A0:GRL", 2020, "Greenland"],
      ["france", "A0:SPM", 1976, "Saint Pierre and Miquelon"],
      ["netherlands", "A0:SUR", 1954, "Suriname"],
      ["netherlands", "A0:SUR", 1974, "Suriname"],
      ["china", "A0:HKG", 1997, "Hong Kong"],
      ["china", "A0:HKG", 2020, "Hong Kong"],
      ["china", "A0:MAC", 1999, "Macau"],
      ["netherlands", "A0:ABW", 1954, "Netherlands Antilles"],
      ["netherlands", "A0:ABW", 1985, "Netherlands Antilles"],
      ["netherlands", "A0:ABW", 1986, "Aruba"],
      ["netherlands", "A0:CUW", 2009, "Netherlands Antilles"],
      ["netherlands", "A0:CUW", 2010, "Curacao"],
      ["netherlands", "A0:SXM", 2009, "Netherlands Antilles"],
      ["netherlands", "A0:SXM", 2010, "Sint Maarten"],
      ["france", "A0:BLM", 1946, "Guadeloupe"],
      ["france", "A0:BLM", 2006, "Guadeloupe"],
      ["france", "A0:BLM", 2007, "Saint Barthelemy"],
      ["france", "A0:BLM", 2020, "Saint Barthelemy"],
      ["france", "A0:MAF", 1946, "Guadeloupe"],
      ["france", "A0:MAF", 2006, "Guadeloupe"],
      ["france", "A0:MAF", 2007, "Saint Martin"],
      ["france", "A0:MAF", 2020, "Saint Martin"],
    ];
    for (const [polity, atom, year, name] of want) {
      const h = holder(year, atom);
      expect({ atom, year, polity: h?.polity, ruler: h?.ruler ?? null, name: h?.name }).toEqual({ atom, year, polity, ruler: null, name });
    }
  });

  test("the colonial rows before the Charter spell their name in plain letters", () => {
    for (const atom of ["A0:ABW", "A0:CUW", "A0:SXM"]) expect(holder(1953, atom)?.name).toBe("Curacao and Dependencies");
  });

  test("no name in the table has a letter outside plain ASCII", () => {
    expect(realPeriods().filter((p) => /[^\x00-\x7F]/.test(p.name)).map((p) => p.name)).toEqual([]);
  });

  test("an ordinary part of a state keeps the state's name", () => {
    expect(holder(1980, "A0:SVN")?.name).toBe("Yugoslavia");
    expect(holder(1980, "A0:EST")?.name).toBe("Soviet Union");
    expect(holder(1970, "A0:BGD")?.name).toBe("Pakistan");
    expect(holder(1964, "A0:SGP")?.name).toBe("Malaysia");
    expect(holder(1960, "A0:ERI")?.name).toBe("Ethiopia");
  });
});
