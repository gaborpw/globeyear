// Fact tests for the corrections table (data/cliopatria-corrections.json, Peter's decision of 15 December 2026): who holds a city's land under Alexander and just
// after him. Cliopatria v0.2.2 names his conquests "Ptolemaic Kingdom" from 331 BC and Seleucus's satrapy of Babylonia "Seleucid Empire" from 318 BC, before
// either kingdom existed; the dates are in the table's notes and sources.
import { beforeAll, describe, expect, test } from "vitest";
import { holdingsIn } from "../../src/cliopatria.ts";
import type { ClioRow, Realm } from "../../src/cliopatria.ts";
import { hasCliopatria, realCliopatria, realRealms, sourcesRequired } from "../../src/real.ts";
import { cliopatriaHolder } from "./helpers.ts";

const real = hasCliopatria() || sourcesRequired();
const PELLA: [number, number] = [22.52, 40.76];
const SARDIS: [number, number] = [28.04, 38.49];
const MEMPHIS: [number, number] = [31.25, 29.85];
const BABYLON: [number, number] = [44.42, 32.54];
const PERSEPOLIS: [number, number] = [52.89, 29.93];
const BACTRA: [number, number] = [66.9, 36.76];

describe.skipIf(!real)("Alexander's empire and his successors, 331 to 301 BC", () => {
  let rows: ClioRow[];
  let realms: Realm[];
  beforeAll(() => {
    rows = realCliopatria();
    realms = realRealms();
  });
  const name = (year: number, city: [number, number]) => cliopatriaHolder(rows, realms, year, city)?.[0];

  test("in 331 BC Egypt and Anatolia are Macedonian, as Pella is, and Persia is still Achaemenid", () => {
    for (const city of [PELLA, SARDIS, MEMPHIS]) expect(name(-331, city), `${city}`).toBe("Macedonian Empire");
    for (const city of [PERSEPOLIS, BACTRA]) expect(name(-331, city), `${city}`).toBe("Achaemenid Empire");
  });

  test("in 326 BC, as in 323 BC, the empire from Pella to Bactra is Macedonian", () => {
    for (const city of [PELLA, SARDIS, MEMPHIS, BABYLON, PERSEPOLIS, BACTRA]) expect(name(-326, city), `${city}`).toBe("Macedonian Empire");
    for (const city of [PELLA, SARDIS, MEMPHIS, PERSEPOLIS, BACTRA]) expect(name(-323, city), `${city}`).toBe("Macedonian Empire");
  });

  test("in 318 BC Babylon is Seleucus's, named for him as the source names Perdiccas's before it", () => {
    expect(name(-323, BABYLON)).toBe("Perdiccas");
    expect(name(-318, BABYLON)).toBe("Seleucus");
  });

  test("the Ptolemaic Kingdom and the Seleucid Empire are first drawn in 307 BC, and stay as the source has them from then on", () => {
    for (const kingdom of ["Ptolemaic Kingdom", "Seleucid Empire"]) {
      expect(Math.min(...rows.filter(r => r.name === kingdom).map(r => r.from)), kingdom).toBe(-307);
      expect(holdingsIn(rows, -301).some(h => h.name === kingdom), kingdom).toBe(true);
    }
    expect(name(-307, MEMPHIS)).toBe("Ptolemaic Kingdom");
    expect(name(-307, BABYLON)).toBe("Seleucid Empire");
  });
});
