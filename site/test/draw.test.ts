// Drawing the globe (src/components/globe/draw.ts) into a fake canvas that measures what each fill covers.
import { geoArea } from "d3-geo";
import { expect, test } from "vitest";
import { PALETTES, mix } from "../src/game/palette";
import { draw, prepare } from "../src/components/globe/draw";
import { NUDGE, projectionFor } from "../src/components/globe/view";
import type { View } from "../src/components/globe/view";
import { box, playFileOf, recordingContext } from "./globe-fixtures";

/** A cap that is never left out and never taken as wholly in view: everything goes through d3's clipping. */
const all = { x: 0, y: 0, z: 0, near: -Infinity, whole: Infinity };

const ink = PALETTES.light;
const size = 400;
const disc = Math.PI * (size * 0.475) ** 2;

test("the projection always carries the fixed offset, so no view is centred on a round number", () => {
  expect(NUDGE).toEqual([0.0137, 0.0071]);
  for (const [lon, lat] of [[0, 0], [90, 0], [-30, 45], [180, -88]]) {
    const [l, p, g] = projectionFor({ lon, lat, zoom: 1, size }).rotate();
    expect(l).toBeCloseTo(-lon + 0.0137, 10);
    expect(p).toBeCloseTo(-lat + 0.0071, 10);
    expect(g).toBe(0);
  }
});

// A shape with a corner exactly on the horizon of the round view centred at 0, 0 (90 E, 58 S lies on the rim). d3
// paints it over the whole disc when the view sits exactly on 0, 0: found by trying such shapes against d3-geo 3.1.2.
// With the offset the view is never exactly there, and the shape is a sliver at the rim.
const corner = prepare(playFileOf([{ parts: [[[82, -70], [82, -58], [90, -58], [87, -70], [82, -70]]], c: 0 }]));

test("the round-view guard: a shape with a corner on the rim of a round view is not painted over the sea", () => {
  expect(geoArea(corner.features[0])).toBeLessThan(0.1);
  const { ctx, fills } = recordingContext(size);
  draw(ctx, corner, { lon: 0, lat: 0, zoom: 1, size }, ink, null);
  const land = fills.filter((f) => f.style === ink.land[0]);
  expect(land).toHaveLength(1);
  expect(land[0].area / disc).toBeLessThan(0.01);
  // the sea is painted (inside the disc's clip) before the land; a missing sea would be index -1, so it must be found
  const sea = fills.findIndex((f) => f.style === ink.sea);
  expect(sea).toBeGreaterThanOrEqual(0);
  expect(sea).toBeLessThan(fills.findIndex((f) => f.style === ink.land[0]));
});

// The browser tests met a page error, "The radius provided (-1.5) is negative", about 1 run in 3 of headers.spec.ts:
// a globe laid out at a size of a pixel or so before the page settles clipped to half - 2 px.
test("a globe a pixel or two across draws without a negative radius", () => {
  const map = prepare(playFileOf([{ parts: [box(-10, -10, 10, 10)], c: 3 }]));
  for (const tiny of [0, 1, 2, 3, 4]) {
    for (const zoom of [1, 4]) {
      const { ctx } = recordingContext(tiny);
      expect(() => draw(ctx, map, { lon: 0, lat: 0, zoom, size: tiny }, ink, null), `size ${tiny}, zoom ${zoom}`).not.toThrow();
    }
  }
});

test("drawing follows the device pixel ratio: a 2x canvas is drawn at twice the scale", () => {
  const { ctx, transforms, fills } = recordingContext(2 * size);
  const map = prepare(playFileOf([{ parts: [box(-10, -10, 10, 10)], c: 3 }]));
  const view: View = { lon: 0, lat: 0, zoom: 1, size };
  draw(ctx, map, view, ink, null);
  expect(transforms[0]).toEqual([2, 0, 0, 2, 0, 0]);
  const one = recordingContext(size);
  draw(one.ctx, map, view, ink, null);
  const area = (f: typeof fills) => f.find((x) => x.style === ink.land[3])!.area;
  expect(area(fills) / area(one.fills)).toBeCloseTo(4, 3);
});

test("each shape is filled with its own colour, a dependency washed, unclaimed land neutral", () => {
  const map = prepare(playFileOf([
    { parts: [box(-30, 0, -20, 10)], c: 5 },
    { parts: [box(-10, 0, 0, 10)], c: 5, d: 1 },
    { parts: [box(10, 0, 20, 10)], c: 8 },
  ]));
  const { ctx, fills } = recordingContext(size);
  draw(ctx, map, { lon: 0, lat: 0, zoom: 1, size }, ink, null);
  const styles = fills.map((f) => f.style);
  expect(styles).toContain(ink.land[5]);
  expect(styles).toContain(ink.neutral);
  expect(styles.filter((s) => typeof s === "string" && s !== ink.land[5] && s !== ink.neutral && s !== ink.sea)).toHaveLength(1);
});

// The light theme draws as the prototype did (borders in the ink, the coast half way to the sea); the dark one has its
// own border colour, as its ink is the light colour of its names (Peter, 10 December 2026).
test.each(["light", "dark"] as const)("the %s globe: sea, land, coast, borders, rim and shading in its palette's colours", (theme) => {
  const p = PALETTES[theme];
  const map = prepare(playFileOf([{ parts: [box(-30, 0, -20, 10)], c: 1 }, { parts: [box(-20, 0, -10, 10)], c: 2, d: 1 }]));
  const { ctx, fills, strokes, gradients } = recordingContext(size);
  draw(ctx, map, { lon: -20, lat: 5, zoom: 1, size }, p, null);
  expect(fills.map((f) => f.style).slice(0, 3)).toEqual([p.sea, p.land[1], mix(p.land[2], p.wash, 0.55)]);
  expect(strokes.map((s) => s.style)).toEqual([mix(p.border, p.sea, 0.5), p.border, mix(p.ink, p.paper, 0.4)]);
  expect(gradients.map((g) => g.stops)).toEqual([[[0, p.shine], [0.7, "rgba(0,0,0,0)"], [1, p.shadow]]]);
  if (theme === "light") expect([p.border, p.wash]).toEqual([p.ink, p.paper]);
});

test("leaving out what is wholly on the far side, and not clipping what is wholly on the near side, changes nothing that is drawn", () => {
  // squares all round the globe, every 20 degrees, sharing no edges (so every edge is coast), and one strip that
  // reaches from the near side round to the far side
  const shapes = [];
  for (let lon = -180; lon < 180; lon += 20) for (let lat = -70; lat <= 70; lat += 20) shapes.push({ parts: [box(lon + 2, lat - 5, lon + 12, lat + 5)], c: shapes.length % 8 });
  shapes.push({ parts: [box(-170, -1, 170, 1)], c: 2 });
  const map = prepare(playFileOf(shapes));
  const everything = { ...map, caps: { features: map.caps.features.map(() => all), borders: map.caps.borders.map(() => all), coast: map.caps.coast.map(() => all) } };
  let left = 0;
  for (const [lon, lat, zoom] of [[0, 0, 1], [97, 33, 1], [-150, -60, 2], [10, 88, 1], [180, 0, 4]]) {
    const view: View = { lon, lat, zoom, size };
    const culled = recordingContext(size), whole = recordingContext(size);
    draw(culled.ctx, map, view, ink, null);
    draw(whole.ctx, everything, view, ink, null);
    // (a gradient is a new object each frame, so it is compared by kind)
    const seen = (fills: Array<{ style: unknown; area: number }>) => fills.filter((f) => f.area > 1e-6).map((f) => [typeof f.style === "string" ? f.style : "gradient", f.area.toFixed(6)]);
    expect(seen(culled.fills)).toEqual(seen(whole.fills));
    expect(culled.strokes.map((s) => s.length.toFixed(6))).toEqual(whole.strokes.map((s) => s.length.toFixed(6)));
    // every point drawn: the same lines and rings point for point (a stroke's lines may come in another order, which
    // one stroke() draws the same)
    const subpaths = (points: string[]) => {
      const out: string[][] = [];
      for (const p of points) if (p.startsWith("M")) out.push([p.slice(1)]); else out[out.length - 1].push(p);
      return out.map((sub) => sub.join(" ")).sort();
    };
    expect(subpaths(culled.points)).toEqual(subpaths(whole.points));
    left += whole.fills.length - culled.fills.length;
  }
  expect(left).toBeGreaterThan(100);   // and it did leave things out
});
