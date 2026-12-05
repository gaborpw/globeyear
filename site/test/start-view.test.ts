// Every round opens on land (src/server/start-view.ts; Peter's phone test, 5 December 2026: maps 2 and 3 of a day
// opened facing the Pacific, map 5 the Atlantic). A modern map's view is drawn as before (pickView) until its middle is
// on a shape of the play file; an older era's stays near its largest polity (viewNear) and is drawn until its middle is
// on held land. The view comes from the play file alone, which the browser is sent anyway, and is still only a
// longitude and a latitude.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { geoContains, geoDistance } from "d3-geo";
import { feature } from "topojson-client";
import { describe, expect, test } from "vitest";
import { ERA_VIEW_OFFSET, heldCentre } from "../src/server/era-view";
import { pickView } from "../src/server/schedule";
import { landShapes, landView, landViewOf, onLand } from "../src/server/start-view";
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
