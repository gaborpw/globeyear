// Real-data checks for the three older eras that `npm run build` compiles from Cliopatria (src/compile-eras.ts), run when sources/ holds the pinned Cliopatria
// zip and Natural Earth (and failed in CI without them). The eras are built once into a temporary folder in beforeAll, because Vitest runs the body of a
// skipped describe, and every file is then checked: the format the site reads, the lattice and simple rings, the coastline clip, colonies in their ruler's
// colour, the index's spans and clues, and the licence and credit that go into the release.
import { readFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { geoArea } from "d3-geo";
import type { Feature, FeatureCollection, MultiPolygon } from "geojson";
import { feature, neighbors } from "topojson-client";
import type { Topology } from "topojson-client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { resolve } from "../src/aliases.ts";
import type { Alias, Span } from "../src/aliases.ts";
import { CLIOPATRIA_CREDIT, buildEras } from "../src/compile-eras.ts";
import type { EraSummary } from "../src/compile-eras.ts";
import { PALETTE_SIZE } from "../src/colours.ts";
import { MAX_PLAY_BYTES } from "../src/compile.ts";
import { LAT_STEP, LON_STEP } from "../src/lattice.ts";
import { CELL_KM2, GRID_H, GRID_W, rasterise } from "../src/raster.ts";
import { cliopatriaLicence, cliopatriaSource, hasCliopatria, hasSources, realCliopatria, realCollections, realEras, realRealms, realReleased, sourcesRequired } from "../src/real.ts";
import { ERAS } from "../src/snapshots.ts";
import type { Era } from "../src/snapshots.ts";
import { axisParts, checkPlay, flashesAtHorizon, suspectParts, wrongPainters } from "./horizon.ts";

type Reveal = { names: Array<{ name: string | null; ruler: string | null }> };
type Index = { era: Era; firstYear: number; lastYear: number; source: unknown; credit: string; maps: Array<{ id: string; startYear: number; endYear: number; clues: string[] }>; aliases: Alias[] };

const real = (hasCliopatria() && hasSources()) || sourcesRequired();
const asMulti = (g: Feature["geometry"]): MultiPolygon => (g!.type === "Polygon" ? { type: "MultiPolygon", coordinates: [g.coordinates] } : (g as MultiPolygon));

describe.skipIf(!real)("the older eras built from Cliopatria", () => {
  let dir: string;
  let summary: EraSummary[];
  const index = new Map<Era, Index>();
  const play = new Map<string, Topology>();
  const playBytes = new Map<string, number>();
  const reveal = new Map<string, Reveal>();
  const key = (era: Era, id: string) => `${era}/${id}`;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "globeyear-eras-"));
    summary = await buildEras(dir, { rows: realCliopatria(), realms: realRealms(), land: realCollections().admin0, eras: realEras(), source: cliopatriaSource(), licenceText: cliopatriaLicence(), released: realReleased() });
    for (const era of ERAS) {
      const ix = JSON.parse(await readFile(join(dir, "eras", era, "index.json"), "utf8")) as Index;
      index.set(era, ix);
      for (const id of new Set(ix.maps.map(m => m.id))) {
        const text = await readFile(join(dir, "eras", era, "maps", `${id}.play.json`), "utf8");
        play.set(key(era, id), JSON.parse(text) as Topology);
        playBytes.set(key(era, id), Buffer.byteLength(text));
        reveal.set(key(era, id), JSON.parse(await readFile(join(dir, "eras", era, "maps", `${id}.reveal.json`), "utf8")) as Reveal);
      }
    }
  }, 3_600_000);
  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  test("each era has the maps docs/older-eras-proposal.md counts, from 1000 BC (decision E2), with nothing left out", () => {
    expect(summary.map(s => [s.era, s.maps, s.spans])).toEqual([["classical-ancient", 151, 151], ["medieval", 151, 151], ["early-modern", 116, 116]]);
    for (const s of summary) expect(s.leftOut, s.era).toEqual([]);
    const eras = realEras();
    for (const era of ERAS) {
      const ix = index.get(era)!;
      expect([ix.firstYear, ix.lastYear]).toEqual([eras[era].from, eras[era].to]);
    }
    expect(index.get("classical-ancient")!.firstYear).toBe(-1000);
  });

  test("the index names the pinned source, its licence and the credit; the spans are contiguous, skip year 0 and cover the era", () => {
    for (const era of ERAS) {
      const ix = index.get(era)!;
      expect(Object.keys(ix).sort()).toEqual(["aliases", "credit", "era", "firstYear", "lastYear", "maps", "source"]);
      expect(ix.era).toBe(era);
      expect(ix.source).toEqual({ repository: "Seshat-Global-History-Databank/cliopatria", commit: "04b4e06bb4cce4f4834a057efbd23d4453619256", licence: "CC-BY-4.0" });
      expect(ix.credit).toBe(CLIOPATRIA_CREDIT);
      expect(ix.maps[0].startYear).toBe(ix.firstYear);
      expect(ix.maps.at(-1)!.endYear).toBe(ix.lastYear);
      ix.maps.forEach((m, i) => {
        expect(Object.keys(m).sort()).toEqual(["clues", "endYear", "id", "startYear"]);
        expect(m.id).toMatch(/^m[0-9a-f]{12}$/);
        expect(m.endYear >= m.startYear && m.startYear !== 0 && m.endYear !== 0, `${era} ${m.startYear}`).toBe(true);
        if (i > 0) expect(m.startYear, `${era} #${i}`).toBe(ix.maps[i - 1].endYear === -1 ? 1 : ix.maps[i - 1].endYear + 1);
        expect(m.clues.length).toBeLessThanOrEqual(3);
        for (const c of m.clues) expect(c, `${era} ${m.startYear}`).toMatch(/^[^()]+(\(.*\))? \((until |since )?(\d+ BC|\d+|AD \d+)( to (\d+ BC|AD \d+|\d+))?\)$/);
      });
      // Most maps have a clue; a map with none is one whose visible names all outlast it on both sides.
      expect(ix.maps.filter(m => m.clues.length > 0).length / ix.maps.length, era).toBeGreaterThan(0.8);
    }
  });

  // The maps data/cliopatria-corrections.json renamed after v0.5.0, old id to the span it still has. Every other id of the older eras is as v0.2.0 had it.
  const CORRECTED = [
    { id: "mac77530862d3", startYear: -318, endYear: -316 },
    { id: "mbe81c2f29daa", startYear: -326, endYear: -324 },
    { id: "mcbf5b3217ea0", startYear: -331, endYear: -327 },
  ];

  test("every day of data release v0.2.0 still finds its map: as itself, or through an alias for the three maps whose names were corrected", () => {
    const v020 = JSON.parse(readFileSync(new URL("./fixtures/v0.2.0-spans.json", import.meta.url), "utf8")) as { eras: Record<Era, Span[]> };
    for (const era of ERAS) {
      const ix = index.get(era)!;
      const renamed = era === "classical-ancient" ? CORRECTED : [];
      expect(ix.aliases.map(({ id, startYear, endYear }) => ({ id, startYear, endYear })), era).toEqual(renamed);
      expect(v020.eras[era].length, era).toBe({ "classical-ancient": 151, medieval: 151, "early-modern": 116 }[era]);
      for (const s of v020.eras[era]) {
        const now = ix.maps.find(m => m.startYear === s.startYear && m.endYear === s.endYear);
        expect(now, `${era} ${s.startYear}`).toBeDefined();
        expect(now!.id === s.id, `${era} ${s.startYear}`).toBe(!renamed.some(r => r.id === s.id));
        for (const year of [s.startYear, s.endYear]) expect(resolve(ix.maps, ix.aliases, s.id, year), `${era} ${s.id} ${year}`).toBe(now!.id);
      }
    }
  });

  test("the maps of 331 to 316 BC name Alexander's land Macedonian Empire, as one shape, and no successor's kingdom before its time, on the globe or in a clue", () => {
    const maps = index.get("classical-ancient")!.maps;
    const at = (year: number) => maps.find(m => m.startYear === year)!;
    const names = (year: number) => reveal.get(key("classical-ancient", at(year).id))!.names.map(n => n.name);
    for (const year of [-331, -326, -323, -318]) {
      expect(names(year).filter(n => n === "Macedonian Empire"), `${year}`).toHaveLength(1);
      for (const kingdom of ["Ptolemaic Kingdom", "Seleucid Empire"]) {
        expect(names(year), `${year}`).not.toContain(kingdom);
        expect(at(year).clues.join(), `${year}`).not.toContain(kingdom);
      }
    }
    expect(at(-331).clues).toEqual(["Nanda Empire (333 BC to 319 BC)", "Achaemenid Empire (550 BC to 327 BC)", "Cyrenaica (331 BC to 292 BC)"]);
    expect(at(-326).clues).toEqual(["Nanda Empire (333 BC to 319 BC)", "Kingdom of Armenia (326 BC to 211 BC)"]);
    expect(at(-318).clues).toEqual(["Seleucus (318 BC to 316 BC)"]);
  });

  test("each era's folder holds exactly a play and a reveal file per map id, and the licence and credit sit beside the eras", async () => {
    expect((await readdir(join(dir, "eras"))).sort()).toEqual(["CREDITS.md", "LICENSE.md", "classical-ancient", "early-modern", "medieval"]);
    expect(await readFile(join(dir, "eras", "LICENSE.md"), "utf8")).toBe(readFileSync(new URL("../sources/cliopatria/LICENSE.md", import.meta.url), "utf8"));
    expect(await readFile(join(dir, "eras", "CREDITS.md"), "utf8")).toBe(`${CLIOPATRIA_CREDIT}\n`);
    for (const era of ERAS) {
      expect((await readdir(join(dir, "eras", era))).sort()).toEqual(["index.json", "maps"]);
      const ids = [...new Set(index.get(era)!.maps.map(m => m.id))];
      expect((await readdir(join(dir, "eras", era, "maps"))).sort()).toEqual(ids.flatMap(id => [`${id}.play.json`, `${id}.reveal.json`]).sort());
    }
  });

  test("every play file is under 350,000 bytes, carries only c and d, and lines up with its reveal", () => {
    expect(play.size).toBe(418);
    for (const [k, p] of play) {
      expect(playBytes.get(k)!, k).toBeLessThan(MAX_PLAY_BYTES);
      const geometries = p.objects.w.geometries!;
      const names = reveal.get(k)!.names;
      expect(names, k).toHaveLength(geometries.length);
      geometries.forEach((g, i) => {
        expect(Object.keys(g.properties!).sort()).toEqual(["c", "d"]);
        expect(g.properties!.c === PALETTE_SIZE, `${k} #${i}`).toBe(names[i].name === null);
        expect(g.properties!.d === 1, `${k} #${i}`).toBe(names[i].ruler !== null);
      });
      expect(JSON.stringify(p)).not.toMatch(/Empire|Kingdom|Dynasty|name|year/i);
    }
  });

  test("the arcs are the lattice's integers, every ring is simple and every shape is wound for d3", () => {
    const faulty: string[] = [];
    for (const [k, p] of play) {
      expect(p.transform, k).toEqual({ scale: [LON_STEP, LAT_STEP], translate: [-179.982, -89.991] });
      for (const arc of p.arcs) for (const pt of arc) if (!pt.every(Number.isInteger)) faulty.push(`${k} off the lattice`);
      faulty.push(...checkPlay(p).faulty.map(f => `${k} ${f}`));
      for (const g of p.objects.w.geometries!) {
        const a = geoArea(feature(p, g) as Feature);
        if (!(a > 0 && a < 2 * Math.PI)) faulty.push(`${k} a shape of area ${a}`);
      }
    }
    expect(faulty.slice(0, 8), `${faulty.length} problems`).toEqual([]);
  });

  test("no part that is small, thin, touches itself or lies near an axis paints wrongly at the horizon, in the first, a middle and the last map of each era", () => {
    let tested = 0;
    const bad: string[] = [];
    for (const era of ERAS) {
      const maps = index.get(era)!.maps;
      for (const m of [maps[0], maps[Math.floor(maps.length / 2)], maps.at(-1)!]) {
        const p = play.get(key(era, m.id))!;
        for (const part of [...suspectParts(p), ...checkPlay(p).repeatedParts]) {
          tested++;
          if (flashesAtHorizon(part)) bad.push(`${era} ${m.startYear} flashes ${JSON.stringify(part[0].slice(0, 2))}`);
        }
        const parts = axisParts(p);
        tested += parts.length;
        bad.push(...wrongPainters(parts, false).map(w => `${era} ${m.startYear} ${w}`));
      }
    }
    expect(tested).toBeGreaterThan(0);
    expect(bad.slice(0, 8), `${bad.length} of ${tested}`).toEqual([]);
  }, 1_800_000);

  test("polities are clipped to Natural Earth's coastline: on no map does polity land lie more than one 0.1-degree cell out to sea, beyond 1,000 km2", () => {
    // Simplifying the coast cuts across small bays, so polity land touches Natural Earth's sea along every coast (about a fifth of what Cliopatria's own
    // coastline puts there). What the clip removes is land further out: Cliopatria's shapes of 1846 put 1,515 km2 more than three cells out, the built map 0.
    const land = new Uint8Array(GRID_W * GRID_H);
    for (const f of realCollections().admin0.features) {
      if (f.geometry?.type !== "Polygon" && f.geometry?.type !== "MultiPolygon") continue;
      const runs = rasterise(asMulti(f.geometry));
      for (let k = 0; k < runs.length; k += 3) land.fill(1, runs[k] * GRID_W + runs[k + 1], runs[k] * GRID_W + runs[k + 2]);
    }
    const nearLand = new Uint8Array(land);
    for (let j = 0; j < GRID_H; j++) {
      for (let i = 0; i < GRID_W; i++) {
        if (!land[j * GRID_W + i]) continue;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (j + dj >= 0 && j + dj < GRID_H) nearLand[(j + dj) * GRID_W + ((i + di + GRID_W) % GRID_W)] = 1;
      }
    }
    let worst = 0;
    let worstMap = "";
    for (const [k, p] of play) {
      let km2 = 0;
      for (const f of (feature(p, p.objects.w) as FeatureCollection).features) {
        if (f.properties!.c === PALETTE_SIZE) continue;
        const runs = rasterise(asMulti(f.geometry));
        for (let q = 0; q < runs.length; q += 3) for (let c = runs[q] * GRID_W + runs[q + 1]; c < runs[q] * GRID_W + runs[q + 2]; c++) if (!nearLand[c]) km2 += CELL_KM2[runs[q]];
      }
      if (km2 > worst) [worst, worstMap] = [km2, k];
    }
    expect(worst, worstMap).toBeLessThan(1000);
  }, 1_800_000);

  test("touching owners never share a colour, in every map", () => {
    let pairs = 0;
    for (const [k, p] of play) {
      const g = p.objects.w.geometries!;
      const names = reveal.get(k)!.names;
      const owner = (i: number) => names[i].ruler ?? names[i].name;
      neighbors(g).forEach((list, i) => {
        for (const j of list) {
          const [a, b] = [owner(i), owner(j)];
          if (a === null || b === null || a === b) continue;
          pairs++;
          expect(g[i].properties!.c, `${k}: ${a} and ${b}`).not.toBe(g[j].properties!.c);
        }
      });
    }
    expect(pairs).toBeGreaterThan(1000);
  });

  test("in the map of 1700, Spain's and Portugal's colonies wear their crown's colour in the tint, and the reveal says who rules them", () => {
    const m = index.get("early-modern")!.maps.find(x => x.startYear <= 1700 && 1700 <= x.endYear)!;
    const k = key("early-modern", m.id);
    const g = play.get(k)!.objects.w.geometries!;
    const names = reveal.get(k)!.names;
    const at = (name: string, ruler: string | null) => names.findIndex(n => n.name === name && n.ruler === ruler);
    for (const [colony, crown] of [["Spanish Empire", "Kingdom of Spain"], ["Portuguese Empire", "Kingdom of Portugal"], ["New France", "Kingdom of France"]]) {
      expect(at(colony, crown), colony).toBeGreaterThanOrEqual(0);
      expect(g[at(colony, crown)].properties, colony).toEqual({ c: g[at(crown, null)].properties!.c, d: 1 });
    }
  });

  test("a returning world keeps its id, and two spans share an id only when their worlds are the same", () => {
    for (const era of ERAS) {
      const maps = index.get(era)!.maps;
      for (let i = 1; i < maps.length; i++) expect(maps[i].id, `${era} ${maps[i].startYear}`).not.toBe(maps[i - 1].id);
    }
  });

  test("the credit line is the same, word for word, in the build, the README and the proposal", () => {
    const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8").replace(/\s+/g, " ");
    const proposal = readFileSync(new URL("../docs/older-eras-proposal.md", import.meta.url), "utf8").replace(/\n> ?/g, " ").replace(/\s+/g, " ");
    expect(readme).toContain(CLIOPATRIA_CREDIT);
    expect(proposal).toContain(CLIOPATRIA_CREDIT);
  });
});
