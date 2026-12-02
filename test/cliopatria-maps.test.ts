// Real-data checks for the older-eras study (docs/older-eras-proposal.md), run when sources/ holds the pinned Cliopatria zip (and failed in CI
// without it): how many distinct maps each era has, that composites and relations add no land of their own (so dropping them loses nothing),
// and that three sample years compile under the play-file limit, on the lattice, with every ring simple and nothing painting wrongly at the horizon.
// Everything is read and built in beforeAll, because Vitest runs the body of a skipped describe.
import { geoArea } from "d3-geo";
import type { Feature } from "geojson";
import { feature } from "topojson-client";
import { beforeAll, describe, expect, test } from "vitest";
import { buildSnapshot } from "../src/compile-snapshots.ts";
import type { BuiltSnapshot } from "../src/compile-snapshots.ts";
import { MAX_PLAY_BYTES } from "../src/compile.ts";
import { toSnapshot, withLandBase } from "../src/cliopatria.ts";
import type { ClioRow } from "../src/cliopatria.ts";
import { Painter, clioSpans } from "../src/cliopatria-spans.ts";
import { LAT_STEP, LON_STEP } from "../src/lattice.ts";
import { CELL_KM2, GRID_H, GRID_W } from "../src/raster.ts";
import { hasCliopatria, hasSources, realCliopatria, realCollections, sourcesRequired } from "../src/real.ts";
import { MIN_VISIBLE_KM2 } from "../src/spans.ts";
import { axisParts, checkPlay, flashesAtHorizon, suspectParts, wrongPainters } from "./horizon.ts";

const SAMPLE_YEARS = [-200, 1000, 1700];
const real = (hasCliopatria() && hasSources()) || sourcesRequired();

describe.skipIf(!real)("Cliopatria's older eras", () => {
  let rows: ClioRow[];
  let painter: Painter;
  const built = new Map<number, BuiltSnapshot>();
  beforeAll(async () => {
    rows = realCliopatria();
    painter = new Painter(rows);
    const { admin0 } = realCollections();
    for (const year of SAMPLE_YEARS) built.set(year, await buildSnapshot(withLandBase(toSnapshot(rows, year), admin0)));
  }, 900_000);

  test("distinct maps per era at MIN_VISIBLE_KM2, as docs/older-eras-proposal.md reports them", () => {
    const count = (from: number, to: number) => clioSpans(rows, from, to, MIN_VISIBLE_KM2, painter).length;
    expect(count(-3000, 499)).toBe(172);
    expect(count(-2500, 499)).toBe(170);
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

  test("each sample play file is under the limit, keeps every group of 3000 km2 or more, and has only c and d", () => {
    for (const [year, b] of built) {
      const text = JSON.stringify(b.play);
      expect(Buffer.byteLength(text), `${year}`).toBeLessThan(MAX_PLAY_BYTES);
      expect(b.shapes, `${year}`).toBeGreaterThan(30);
      for (const g of b.leftOutGroups) expect(g.km2, `${year} ${g.name}`).toBeLessThan(MIN_VISIBLE_KM2);
      expect(b.reveal.names).toHaveLength(b.play.objects.w.geometries!.length);
      for (const g of b.play.objects.w.geometries!) expect(Object.keys(g.properties as object).sort()).toEqual(["c", "d"]);
      expect(text).not.toMatch(/Empire|Kingdom|Dynasty|year|name/i);
      for (const g of b.play.objects.w.geometries!) {
        const a = geoArea(feature(b.play, g) as Feature);
        expect(a, `${year}`).toBeGreaterThan(0);
        expect(a, `${year}`).toBeLessThan(2 * Math.PI);
      }
    }
  });

  test("the sample arcs are the lattice's integers and every ring is simple", () => {
    for (const [year, b] of built) {
      expect(b.play.transform, `${year}`).toEqual({ scale: [LON_STEP, LAT_STEP], translate: [-179.982, -89.991] });
      for (const arc of b.play.arcs) for (const p of arc) expect(p.every(Number.isInteger)).toBe(true);
      const found = checkPlay(b.play);
      expect(found.rings, `${year}`).toBeGreaterThan(0);
      expect(found.faulty.slice(0, 5), `${year}: ${found.faulty.length} rings with a fault`).toEqual([]);
    }
  });

  test("no sample part that is small, thin, touches itself or lies near an axis paints wrongly at the horizon", () => {
    let tested = 0;
    const bad: string[] = [];
    for (const [year, b] of built) {
      for (const part of [...suspectParts(b.play), ...checkPlay(b.play).repeatedParts]) {
        tested++;
        if (flashesAtHorizon(part)) bad.push(`${year} flashes ${JSON.stringify(part[0].slice(0, 2))}`);
      }
      const parts = axisParts(b.play);
      tested += parts.length;
      bad.push(...wrongPainters(parts, false).map(w => `${year} ${w}`));
    }
    expect(tested).toBeGreaterThan(0);
    expect(bad.slice(0, 8), `${bad.length} of ${tested}`).toEqual([]);
  }, 900_000);
});
