// Every round opens on land (src/server/start-view.ts; Peter's phone test, 5 December 2026: maps 2 and 3 of a day
// opened facing the Pacific, map 5 the Atlantic). A modern map's view is drawn as before (pickView) until its middle is
// on a shape of the play file; an older era's stays near its largest polity (viewNear) and is drawn until its middle is
// on held land. Since Peter's phone test of 9 December 2026 (a map opened on the open Pacific, its middle on a speck of
// island) it is also drawn until there is land round its middle (landShare, MIDDLE). The view comes from the play file
// alone, which the browser is sent anyway, and is still only a longitude and a latitude.
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { geoContains, geoDistance } from "d3-geo";
import { feature } from "topojson-client";
import { describe, expect, test } from "vitest";
import { ERA_VIEW_OFFSET, heldCentre } from "../src/server/era-view";
import { pickView } from "../src/server/schedule";
import { LAND_CACHE, MIDDLE, landOf, landShapes, landShare, landView, landViewOf, onLand } from "../src/server/start-view";
import { seeded } from "./seeded";

const FIXTURE = fileURLToPath(new URL("./fixtures/data", import.meta.url));

/** A square from (lon, lat) to (lon + size, lat + size), wound as d3-geo wants a shape's outer ring. */
const square = (lon: number, lat: number, size: number) => [[lon, lat], [lon, lat + size], [lon + size, lat + size], [lon + size, lat], [lon, lat]];

/** A play file of squares: each [lon, lat, size, c] is one shape with colour c (8 is land nobody holds). */
function playOf(shapes: Array<[number, number, number, number]>) {
  return {
    type: "Topology",
    arcs: shapes.map(([lon, lat, size]) => square(lon, lat, size)),
    objects: { w: { type: "GeometryCollection", geometries: shapes.map(([, , , c], i) => ({ type: "Polygon", arcs: [[i]], properties: { c, d: 0 } })) } },
  };
}

/** True when (lon, lat) is inside one of the play file's shapes whose colour passes `keep`. */
function inside(play: unknown, p: { lon: number; lat: number }, keep: (c: number) => boolean = () => true): boolean {
  const topo = play as Parameters<typeof feature>[0] & { objects: { w: Parameters<typeof feature>[1] } };
  const shapes = (feature(topo, topo.objects.w) as unknown as { features: Array<{ properties: { c: number } }> }).features;
  return shapes.some((s) => keep(s.properties.c) && geoContains(s as never, [p.lon, p.lat]));
}

const read = (path: string) => JSON.parse(readFileSync(`${FIXTURE}/${path}`, "utf8"));
const degrees = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) => (geoDistance([a.lon, a.lat], [b.lon, b.lat]) * 180) / Math.PI;

describe("onLand", () => {
  test("is true inside a shape and false on the sea, across the 180th meridian too", () => {
    const shapes = landShapes(playOf([[10, 10, 20, 1], [170, -10, 20, 2]]), "modern");
    expect(onLand(shapes, { lon: 20, lat: 20 })).toBe(true);
    expect(onLand(shapes, { lon: 50, lat: 20 })).toBe(false);
    expect(onLand(shapes, { lon: -175, lat: 0 })).toBe(true);
    expect(onLand(shapes, { lon: 175, lat: 0 })).toBe(true);
    expect(onLand(shapes, { lon: -150, lat: 0 })).toBe(false);
  });

  test("counts land nobody holds on a modern map, and only held land on an older era's", () => {
    const play = playOf([[10, 10, 20, 8], [40, 10, 20, 3]]);
    expect(onLand(landShapes(play, "modern"), { lon: 20, lat: 20 })).toBe(true);
    expect(onLand(landShapes(play, "medieval"), { lon: 20, lat: 20 })).toBe(false);
    expect(onLand(landShapes(play, "medieval"), { lon: 50, lat: 20 })).toBe(true);
  });

  test("passes over a shape wound the wrong way, which would hold almost the whole sphere", () => {
    const wrong = { ...playOf([]), arcs: [[...square(10, 10, 5)].reverse()] };
    wrong.objects.w.geometries = [{ type: "Polygon", arcs: [[0]], properties: { c: 1, d: 0 } }];
    expect(onLand(landShapes(wrong, "modern"), { lon: -100, lat: -30 })).toBe(false);
  });

  test("is no land at all for something that is not a play file", () => {
    expect(landShapes({ type: "Topology" }, "modern")).toEqual([]);
    expect(landShapes(null, "modern")).toEqual([]);
  });
});

describe("landShare", () => {
  test("is the share of the view's middle that is land: all of it inside a continent, none on the open sea", () => {
    // 80 degrees square round the equator: what is seen within 30 degrees of its middle is all inside it
    const shapes = landShapes(playOf([[-40, -40, 80, 1]]), "modern");
    expect(landShare(shapes, { lon: 0, lat: 0 })).toBe(1);
    expect(landShare(shapes, { lon: -140, lat: 0 })).toBe(0);
    // on the continent's west coast about half of what is seen round the middle is sea
    const coast = landShare(shapes, { lon: -39, lat: 0 });
    expect(coast).toBeGreaterThan(0.35);
    expect(coast).toBeLessThan(0.65);
  });

  test("an island in an ocean has its middle on land and almost no land round it", () => {
    const shapes = landShapes(playOf([[0, 0, 60, 1], [-150, 10, 3, 2]]), "modern");
    expect(onLand(shapes, { lon: -148.5, lat: 11.5 })).toBe(true);
    expect(landShare(shapes, { lon: -148.5, lat: 11.5 })).toBeLessThan(MIDDLE.share);
  });
});

describe("landView, a modern map", () => {
  // one continent-sized square and the rest sea
  const play = playOf([[0, 0, 40, 1], [-90, 30, 3, 8]]);

  test("opens on land, drawn as pickView draws, for any seed", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const view = landView(play, "modern", seeded(seed));
      expect(inside(play, view), `seed ${seed}: ${JSON.stringify(view)}`).toBe(true);
      // whole hundredths, inside pickView's ranges, so the database keeps it as picked
      expect(Math.abs(Math.round(view.lon * 100) - view.lon * 100)).toBeLessThan(1e-6);
      expect(view.lon).toBeGreaterThanOrEqual(-180);
      expect(view.lon).toBeLessThan(180);
      expect(view.lat).toBeGreaterThanOrEqual(-50);
      expect(view.lat).toBeLessThanOrEqual(60);
    }
  });

  test("keeps a planned view that is already on land, and moves one on the sea", () => {
    expect(landView(play, "modern", seeded(1), { lon: 12.5, lat: 7.25 })).toEqual({ lon: 12.5, lat: 7.25 });
    const moved = landView(play, "modern", seeded(1), { lon: -150, lat: -20 });
    expect(inside(play, moved)).toBe(true);
  });

  // Peter's phone test, 9 December 2026: a map opened on the open Pacific, its middle on a speck of island. Here a
  // continent and twelve islands, 3 degrees square, out in the ocean: about one view in sixteen drawn on land fell on an
  // island before, and none does now.
  test("opens with land round its middle, never on an island out in the ocean, for any seed", () => {
    const islands: Array<[number, number, number, number]> = [-170, -140, -110, -80, 80, 110, 140, 170].flatMap((lon, i) => (i % 2 ? [[lon, -30, 3, 2]] : [[lon, 20, 3, 3], [lon, -40, 3, 4]]));
    const ocean = playOf([[0, 0, 40, 1], ...islands]);
    const shapes = landShapes(ocean, "modern");
    for (let seed = 1; seed <= 200; seed++) {
      const view = landView(ocean, "modern", seeded(seed));
      expect(inside(ocean, view, (c) => c === 1), `seed ${seed}: ${JSON.stringify(view)}`).toBe(true);
      expect(landShare(shapes, view)).toBeGreaterThanOrEqual(MIDDLE.share);
    }
  });

  test("keeps a planned view only with land round its middle: one on an island moves to the continent", () => {
    const play = playOf([[0, 0, 40, 1], [-150, 10, 3, 2]]);
    expect(landView(play, "modern", seeded(1), { lon: 20.5, lat: 20.25 })).toEqual({ lon: 20.5, lat: 20.25 });
    const moved = landView(play, "modern", seeded(1), { lon: -148.5, lat: 11.5 });
    expect(inside(play, moved, (c) => c === 1), JSON.stringify(moved)).toBe(true);
  });

  test("on a map with only islands too small to pass, still opens on land, the view with the most land round it of those tried", () => {
    // four islands 18 degrees square, none with a quarter of a view's middle, and one 2 degrees square
    const play = playOf([[0, 0, 18, 1], [90, 0, 18, 1], [-90, 0, 18, 1], [-170, 20, 18, 1], [50, -30, 2, 2]]);
    const shapes = landShapes(play, "modern");
    for (let seed = 1; seed <= 20; seed++) {
      const view = landView(play, "modern", seeded(seed));
      expect(landShare(shapes, view)).toBeLessThan(MIDDLE.share);
      expect(inside(play, view, (c) => c === 1), `seed ${seed}: ${JSON.stringify(view)}`).toBe(true);
    }
    // a planned view on the small island gives way to a view with more land round it
    expect(inside(play, landView(play, "modern", seeded(1), { lon: 51, lat: -29 }), (c) => c === 1)).toBe(true);
  });

  test("is not the same view every time the map comes back", () => {
    const views = new Set(Array.from({ length: 30 }, (_, i) => JSON.stringify(landView(play, "modern", seeded(i + 1)))));
    expect(views.size).toBeGreaterThan(25);
  });

  test("is repeatable for a seed", () => {
    expect(landView(play, "modern", seeded(7))).toEqual(landView(play, "modern", seeded(7)));
  });

  test("with no land to find, keeps the planned view, or draws one as before", () => {
    expect(landView(playOf([]), "modern", seeded(3), { lon: 1, lat: 2 })).toEqual({ lon: 1, lat: 2 });
    expect(landView(playOf([]), "modern", seeded(3))).toEqual(pickView(seeded(3)));
    expect(landView(null, "modern", seeded(3))).toEqual(pickView(seeded(3)));
  });

  test("on a real play file every view is on land", () => {
    const real = read("maps/m0f3a5c7e9b1d.play.json");
    for (let seed = 1; seed <= 40; seed++) expect(inside(real, landView(real, "modern", seeded(seed)))).toBe(true);
  });
});

describe("landView, an older era's map", () => {
  test("stays near the largest polity and opens on held land", () => {
    // the largest polity (its middle near 40, 42), two small ones and land nobody holds, with sea between them: much of
    // the box its view is drawn in is not held land
    const play = playOf([[30, 20, 8, 1], [42, 20, 8, 1], [30, 32, 20, 1], [10, 20, 18, 8]]);
    const centre = heldCentre(play)!;
    for (let seed = 1; seed <= 100; seed++) {
      const view = landView(play, "medieval", seeded(seed));
      expect(inside(play, view, (c) => c !== 8), `seed ${seed}: ${JSON.stringify(view)}`).toBe(true);
      expect(Math.abs(((view.lon - centre.lon + 540) % 360) - 180)).toBeLessThanOrEqual(ERA_VIEW_OFFSET.lon + 0.01);
      expect(Math.abs(view.lat - centre.lat)).toBeLessThanOrEqual(ERA_VIEW_OFFSET.lat + 0.01);
    }
  });

  test("a planned view on land nobody holds moves to held land", () => {
    const play = playOf([[35, 25, 10, 1], [10, 20, 20, 8]]);
    expect(inside(play, landView(play, "medieval", seeded(2), { lon: 20, lat: 30 }), (c) => c !== 8)).toBe(true);
  });

  test("with no held land, opens anywhere, as before", () => {
    expect(landView(playOf([[0, 0, 10, 8]]), "medieval", seeded(5))).toEqual(pickView(seeded(5)));
  });

  test("on a real play file every view is on held land, near its largest polity", () => {
    const real = read("eras/medieval/maps/mb00000000001.play.json");
    const centre = heldCentre(real)!;
    for (let seed = 1; seed <= 40; seed++) {
      const view = landView(real, "medieval", seeded(seed));
      expect(inside(real, view, (c) => c !== 8)).toBe(true);
      expect(degrees(view, centre)).toBeLessThan(25);
    }
  });
});

describe("landViewOf", () => {
  test("reads the map's play file from its era's folder", async () => {
    const real = read("maps/m0f3a5c7e9b1d.play.json");
    const view = await landViewOf("m0f3a5c7e9b1d", "modern", seeded(4), FIXTURE);
    expect(inside(real, view)).toBe(true);
    const old = read("eras/medieval/maps/mb00000000002.play.json");
    expect(inside(old, await landViewOf("mb00000000002", "medieval", seeded(4), FIXTURE), (c) => c !== 8)).toBe(true);
  });

  test("keeps the planned view, or draws one as before, for a map with no play file", async () => {
    expect(await landViewOf("m000000000000", "modern", seeded(9), FIXTURE, { lon: 5, lat: 6 })).toEqual({ lon: 5, lat: 6 });
    expect(await landViewOf("m000000000000", "modern", seeded(9), FIXTURE)).toEqual(pickView(seeded(9)));
  });
});

describe("landOf, the cache of a map's land", () => {
  test("two requests at once for a map not read yet share one read, and a later one reuses it", async () => {
    const [a, b] = await Promise.all([landOf("m6d2b8e4a1c3f", "modern", FIXTURE), landOf("m6d2b8e4a1c3f", "modern", FIXTURE)]);
    expect(a).not.toBeNull();
    expect(b).toBe(a);
    expect(await landOf("m6d2b8e4a1c3f", "modern", FIXTURE)).toBe(a);
    expect(await landOf("m000000000000", "modern", FIXTURE)).toBeNull();
  });

  test("a read that fails is not kept, and only the LAND_CACHE maps read most lately are kept", async () => {
    const dir = await mkdtemp(join(tmpdir(), "globeyear-start-view-"));
    try {
      await mkdir(join(dir, "maps"), { recursive: true });
      const id = (i: number) => `m${String(i).padStart(12, "0")}`;
      await writeFile(join(dir, "maps", `${id(0)}.play.json`), "not json");
      await expect(landOf(id(0), "modern", dir)).rejects.toThrow(/not valid JSON/);
      for (let i = 0; i <= LAND_CACHE; i++) await writeFile(join(dir, "maps", `${id(i)}.play.json`), JSON.stringify(playOf([[i, 0, 10, 1]])));
      const kept = [];
      for (let i = 0; i < LAND_CACHE; i++) kept.push(await landOf(id(i), "modern", dir));
      expect(kept[0]!.shapes).toHaveLength(1);
      // a map asked for again is the latest; the one asked for least lately goes first: here map 3
      for (const i of [0, 1, 2]) expect(await landOf(id(i), "modern", dir)).toBe(kept[i]);
      await landOf(id(LAND_CACHE), "modern", dir);
      for (const i of [0, 1, 2, 4]) expect(await landOf(id(i), "modern", dir)).toBe(kept[i]);
      const again = await landOf(id(3), "modern", dir);
      expect(again).not.toBe(kept[3]);
      expect(again).toEqual(kept[3]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
