// Whole-table checks on the real data/periods.csv: every atom named is real and claimable, every ruler has rows, and no polity claims one atom twice at once (skipped when sources/ is absent).
import { describe, expect, test } from "vitest";
import { hasSources, realAtoms, realPeriods, unclaimedIds } from "../../src/real.ts";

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

  test("every ruler is the polity of some row", () => {
    const polities = new Set(periods.map((p) => p.polity));
    const orphans = [...new Set(periods.flatMap((p) => (p.ruler !== null && !polities.has(p.ruler) ? [p.ruler] : [])))].sort();
    expect(orphans).toEqual([]);
  });

  test("a note mentions the floor only as its leading floor; marker, and floor rows start on 1945-01-01", () => {
    const misplaced = periods.filter((p) => /\bfloor\b/.test(p.note) !== p.note.startsWith("floor;")).map((p) => `${p.polity} ${p.start}`);
    expect(misplaced).toEqual([]);
    const lateFloors = periods.filter((p) => p.note.startsWith("floor;") && p.start !== "1945-01-01").map((p) => `${p.polity} ${p.start}`);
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
});
