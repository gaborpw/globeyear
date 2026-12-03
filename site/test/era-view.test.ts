// An older era's starting view (src/server/era-view.ts): the globe opens facing the largest polity on the map, give or
// take a small offset drawn per puzzle, so the first view always shows a recorded state. Its centre comes from the play
// file alone, which the browser is sent anyway. The modern era keeps its random views (pickView).
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { geoDistance } from "d3-geo";
import { describe, expect, test } from "vitest";
import { ERA_VIEW_OFFSET, eraCentre, heldCentre, viewNear } from "../src/server/era-view";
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

const degrees = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) => (geoDistance([a.lon, a.lat], [b.lon, b.lat]) * 180) / Math.PI;

describe("heldCentre", () => {
  test("is the middle of the largest held shape, not of land nobody holds", () => {
    // a huge unheld square, a small polity and a larger one centred on (40, 30)
    const centre = heldCentre(playOf([[-100, -40, 60, 8], [100, 0, 4, 2], [35, 25, 10, 1]]))!;
    expect(degrees(centre, { lon: 40, lat: 30 })).toBeLessThan(0.5);
  });

  test("is null when no land is held", () => {
    expect(heldCentre(playOf([[0, 0, 10, 8]]))).toBeNull();
    expect(heldCentre(playOf([]))).toBeNull();
  });

  test("reads a real play file", () => {
    const play = JSON.parse(readFileSync(`${FIXTURE}/eras/medieval/maps/mb00000000001.play.json`, "utf8"));
    const centre = heldCentre(play)!;
    expect(centre.lon).toBeGreaterThanOrEqual(-180);
    expect(centre.lon).toBeLessThan(180);
  });
});

describe("viewNear", () => {
  const centre = { lon: 40, lat: 30 };

  test("stays within the offset of the centre, in hundredths of a degree, and the same rng gives the same view", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const view = viewNear(centre, seeded(seed));
      expect(Math.abs(view.lon - centre.lon)).toBeLessThanOrEqual(ERA_VIEW_OFFSET.lon);
      expect(Math.abs(view.lat - centre.lat)).toBeLessThanOrEqual(ERA_VIEW_OFFSET.lat);
      expect(Math.round(view.lon * 100) / 100).toBe(view.lon);
      expect(Math.round(view.lat * 100) / 100).toBe(view.lat);
      expect(viewNear(centre, seeded(seed))).toEqual(view);
    }
  });

  test("differs from puzzle to puzzle", () => {
    const views = new Set(Array.from({ length: 50 }, (_, i) => JSON.stringify(viewNear(centre, seeded(i + 1)))));
    expect(views.size).toBe(50);
  });

  test("wraps the longitude and keeps the latitude in the range every view keeps", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const east = viewNear({ lon: 175, lat: 70 }, seeded(seed));
      expect(east.lon).toBeGreaterThanOrEqual(-180);
      expect(east.lon).toBeLessThan(180);
      expect(east.lat).toBeLessThanOrEqual(60);
      expect(viewNear({ lon: 0, lat: -80 }, seeded(seed)).lat).toBeGreaterThanOrEqual(-50);
    }
  });

  test("within the latitudes every view keeps, a centre with no offset is the view itself", () => {
    expect(viewNear({ lon: 40, lat: 55 }, () => 0.5)).toEqual({ lon: 40, lat: 55 });
  });

  test("the latitude cap comes first: a centre past 60 N or 50 S gives a view at the cap, which may be more than the offset away", () => {
    // Russia's middle is near 66 N in 1492: the view stops at 60, 6 degrees short, still well inside the near side
    expect(viewNear({ lon: 92, lat: 75 }, () => 0.5)).toEqual({ lon: 92, lat: 60 });
    expect(viewNear({ lon: 0, lat: -70 }, () => 0.5)).toEqual({ lon: 0, lat: -50 });
  });

  test("refuses a generator that gives a number outside [0, 1)", () => {
    expect(() => viewNear(centre, () => 1)).toThrow();
  });
});

describe("eraCentre", () => {
  test("two requests at once for a map not read yet share one read", async () => {
    const [a, b] = await Promise.all([eraCentre("mb00000000002", "medieval", FIXTURE), eraCentre("mb00000000002", "medieval", FIXTURE)]);
    expect(a).not.toBeNull();
    expect(b).toBe(a);
  });

  test("a read that fails is not kept: the next request reads again", async () => {
    const dir = await mkdtemp(join(tmpdir(), "globeyear-era-view-"));
    try {
      const maps = join(dir, "eras", "medieval", "maps");
      await mkdir(maps, { recursive: true });
      const file = join(maps, "mb00000000009.play.json");
      await writeFile(file, "not json");
      await expect(eraCentre("mb00000000009", "medieval", dir)).rejects.toThrow(/not valid JSON/);
      await writeFile(file, JSON.stringify(playOf([[35, 25, 10, 1]])));
      expect(degrees((await eraCentre("mb00000000009", "medieval", dir))!, { lon: 40, lat: 30 })).toBeLessThan(0.5);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("reads the map's play file from its era's folder once, and is null for a map with none", async () => {
    const first = await eraCentre("mb00000000001", "medieval", FIXTURE);
    expect(first).not.toBeNull();
    expect(await eraCentre("mb00000000001", "medieval", FIXTURE)).toBe(first);
    expect(await eraCentre("mb0000000000f", "medieval", FIXTURE)).toBeNull();
  });
});
