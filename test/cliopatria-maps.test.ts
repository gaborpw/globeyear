// Real-data checks for the older-eras study (docs/older-eras-proposal.md), run when sources/ holds the pinned Cliopatria zip (and failed in CI
// without it): how many distinct maps each era has, and that composites and relations add no land of their own (so dropping them loses nothing).
// The built maps themselves are checked in test/eras.test.ts. Everything is read in beforeAll, because Vitest runs the body of a skipped describe.
import { beforeAll, describe, expect, test } from "vitest";
import type { ClioRow } from "../src/cliopatria.ts";
import { Painter, clioSpans } from "../src/cliopatria-spans.ts";
import { CELL_KM2, GRID_H, GRID_W } from "../src/raster.ts";
import { hasCliopatria, realCliopatria, realRealms, sourcesRequired } from "../src/real.ts";
import { MIN_VISIBLE_KM2 } from "../src/spans.ts";

const SAMPLE_YEARS = [-200, 1000, 1700];
const real = hasCliopatria() || sourcesRequired();

describe.skipIf(!real)("Cliopatria's older eras", () => {
  let rows: ClioRow[];
  let painter: Painter;
  beforeAll(() => {
    rows = realCliopatria();
    painter = new Painter(rows, realRealms());
  });

  test("distinct maps per era at MIN_VISIBLE_KM2, with the empires table, as docs/older-eras-proposal.md reports them", () => {
    const count = (from: number, to: number) => clioSpans(rows, from, to, MIN_VISIBLE_KM2, painter).length;
    expect(count(-1000, 499)).toBe(151);
    expect(count(500, 1491)).toBe(151);
    expect(count(1492, 1879)).toBe(116);
  }, 600_000);

  test("composites and relations cover no land that the plain polities leave blank, in each sample year", () => {
    for (const year of SAMPLE_YEARS) {
      const held = painter.world(year).grid;
      let extra = 0;
      for (const r of rows) {
        if (!(r.from <= year && year <= r.to) || !(r.composite || r.type === "RELATION")) continue;
        const runs = painter.runsOf(r);
        for (let k = 0; k < runs.length; k += 3) {
          for (let c = runs[k] * GRID_W + runs[k + 1], end = runs[k] * GRID_W + runs[k + 2]; c < end; c++) if (held[c] === 0) extra += CELL_KM2[Math.floor(c / GRID_W)];
        }
      }
      expect(extra, `${year}`).toBeLessThan(1000);
      expect(GRID_H).toBe(1800);
    }
  });
});
