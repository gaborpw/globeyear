// Fact tests for the empires table (data/cliopatria-realms.json, Peter's decision D1): who holds a city's land on the Cliopatria map of 1700 and of 1800,
// and who rules it. Each city is read on the 0.1-degree grid of src/raster.ts, the smaller polity keeping land two shapes share, as the compiler does.
// The rulers are the ones the table's sources give (Britannica pages in the table's `source` and `note`); the names are Cliopatria's own.
import { beforeAll, describe, expect, test } from "vitest";
import { holdingsIn } from "../../src/cliopatria.ts";
import type { ClioRow, Realm } from "../../src/cliopatria.ts";
import { CELLS_PER_DEGREE, rasterise } from "../../src/raster.ts";
import { hasCliopatria, realCliopatria, realRealms, sourcesRequired } from "../../src/real.ts";

const real = hasCliopatria() || sourcesRequired();

describe.skipIf(!real)("colonies wear their empire's ruler, 1700 and 1800", () => {
  let rows: ClioRow[];
  let realms: Realm[];
  beforeAll(() => {
    rows = realCliopatria();
    realms = realRealms();
  });

  /** Name and ruler of the polity holding the grid cell of [lon, lat] in `year`: the smallest holding that covers it. */
  const at = (year: number, [lon, lat]: [number, number]): [string, string | null] | undefined => {
    const j = Math.floor((lat + 90) * CELLS_PER_DEGREE), i = Math.floor((lon + 180) * CELLS_PER_DEGREE);
    const covering = holdingsIn(rows, year, realms).filter(h => {
      const runs = rasterise(h.geometry);
      for (let k = 0; k < runs.length; k += 3) if (runs[k] === j && runs[k + 1] <= i && i < runs[k + 2]) return true;
      return false;
    });
    const h = covering.at(-1);
    return h && [h.name, h.ruler];
  };

  test("Spain: Madrid is the homeland; Mexico City and Lima are colonies ruled by the Kingdom of Spain", () => {
    for (const year of [1700, 1800]) {
      expect(at(year, [-3.7, 40.42]), `${year}`).toEqual(["Kingdom of Spain", null]);
      expect(at(year, [-99.13, 19.43]), `${year}`).toEqual(["Spanish Empire", "Kingdom of Spain"]);
      expect(at(year, [-77.04, -12.05]), `${year}`).toEqual(["Spanish Empire", "Kingdom of Spain"]);
    }
  });

  test("Portugal: Lisbon is the homeland; Rio de Janeiro and Luanda are colonies ruled by the Kingdom of Portugal", () => {
    for (const year of [1700, 1800]) {
      expect(at(year, [-9.14, 38.72]), `${year}`).toEqual(["Kingdom of Portugal", null]);
      expect(at(year, [-43.2, -22.9]), `${year}`).toEqual(["Portuguese Empire", "Kingdom of Portugal"]);
      expect(at(year, [13.23, -8.84]), `${year}`).toEqual(["Portuguese Empire", "Kingdom of Portugal"]);
    }
  });

  test("Britain: England rules Boston and Bombay in 1700; Great Britain rules Quebec, Bombay and Cape Town in 1800", () => {
    expect(at(1700, [-0.13, 51.5])).toEqual(["Kingdom of England", null]);
    expect(at(1700, [-71.06, 42.36])).toEqual(["English Colonial Empire", "Kingdom of England"]);
    expect(at(1700, [72.88, 19.08])).toEqual(["English Colonial Empire", "Kingdom of England"]);
    expect(at(1800, [-0.13, 51.5])).toEqual(["Kingdom of Great Britain", null]);
    expect(at(1800, [-71.21, 46.81])).toEqual(["British Colonial Empire", "Kingdom of Great Britain"]);
    expect(at(1800, [72.88, 19.08])).toEqual(["British East India Company", "Kingdom of Great Britain"]);
    expect(at(1800, [18.42, -33.92])).toEqual(["British Cape Colony", "Kingdom of Great Britain"]);
    // Boston is in the United States by 1800, which nobody rules.
    expect(at(1800, [-71.06, 42.36])).toEqual(["United States of America", null]);
  });

  test("France: the Kingdom of France rules Quebec in 1700; the Consulate rules Guadeloupe in 1800, and Martinique is British-held then", () => {
    expect(at(1700, [2.35, 48.86])).toEqual(["Kingdom of France", null]);
    expect(at(1700, [-71.21, 46.81])).toEqual(["New France", "Kingdom of France"]);
    expect(at(1800, [2.35, 48.86])).toEqual(["French Consulate", null]);
    // Cliopatria names France's Caribbean and Louisiana land of 1800 to 1804 'French Louisiana'.
    expect(at(1800, [-61.7, 16.0])).toEqual(["French Louisiana", "French Consulate"]);
    expect(at(1800, [-61.0, 14.65])).toEqual(["British Colonial Empire", "Kingdom of Great Britain"]);
  });

  test("the table covers every composite of the eras, and 17 of them are empires with rulers", () => {
    expect(realms).toHaveLength(39);
    expect(realms.filter(r => r.rulers.length > 0).map(r => r.composite).sort()).toEqual([
      "(Bahrain)", "(Batavian Republic)", "(Bourbon Kingdom of France)", "(British Empire)", "(Dutch Republic)", "(First French Empire)", "(French Consulate)",
      "(French Directory)", "(French First Republic)", "(French Second Republic)", "(French Third Republic)", "(Kingdom of England)", "(Kingdom of France)",
      "(Netherlands)", "(Portuguese Empire)", "(Second French Empire)", "(Spanish Empire)",
    ]);
  });
});
