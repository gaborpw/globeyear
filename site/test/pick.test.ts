// Which shape is under a point of the canvas (src/components/globe/pick.ts).
import { geoArea } from "d3-geo";
import { expect, test } from "vitest";
import { prepare } from "../src/components/globe/draw";
import { pick } from "../src/components/globe/pick";
import { projectionFor, radiusOf } from "../src/components/globe/view";
import type { View } from "../src/components/globe/view";
import { box, playFileOf } from "./globe-fixtures";

// Two squares side by side, 10 degrees each, around 45 N 85 W: A (shape 0) to the west, B (shape 1) to the east.
// Seen from the view centred at 0, 0, A straddles the rim at the top left: the rim point at 45 degrees from the top
// left corner of the canvas is 90 W 45 N, inside A.
const map = prepare(playFileOf([{ parts: [box(-95, 40, -85, 50)], c: 0 }, { parts: [box(-85, 40, -75, 50)], c: 1 }]));
const size = 400;
const over: View = { lon: -85, lat: 45, zoom: 1, size };

test("the fixture's squares are small, so their rings go the right way round", () => {
  expect(map.features).toHaveLength(2);   // so the loop below cannot pass on an empty list
  for (const f of map.features) expect(geoArea(f)).toBeLessThan(0.1);
});

test("a point in each square picks that square, and a point on the sea picks nothing", () => {
  const at = (lon: number, lat: number) => projectionFor(over)([lon, lat])!;
  expect(pick(map, over, ...at(-90, 45))).toBe(0);
  expect(pick(map, over, ...at(-80, 45))).toBe(1);
  expect(pick(map, over, ...at(-85, 20))).toBeNull();
});

test("a square on the far side of the globe is not picked through it", () => {
  // From the opposite side of the globe the squares are hidden. Where d3 would put A's centre if the globe were glass
  // (a point inside the disc) is the sea on the near side.
  const behind: View = { lon: 95, lat: -45, zoom: 1, size };
  const ghost = projectionFor(behind)([-90, 45])!;
  expect(Math.hypot(ghost[0] - size / 2, ghost[1] - size / 2)).toBeLessThan(radiusOf(behind));
  expect(pick(map, behind, ...ghost)).toBeNull();
  expect(pick(map, behind, size / 2, size / 2)).toBeNull();
});

test("a point off the disc picks nothing, even where the shape on the rim lies in its direction", () => {
  const front: View = { lon: 0, lat: 0, zoom: 1, size };
  // The canvas corner is off the disc; d3 maps it to the rim point in its direction, which is inside A.
  expect(pick(map, front, 1, 1)).toBeNull();
  // Just inside the rim in the same direction the land is there (B, by a few degrees: 78.3 W, 44.4 N).
  const r = radiusOf(front), inside = (r - 2) / Math.SQRT2;
  expect(pick(map, front, size / 2 - inside, size / 2 - inside)).toBe(1);
});

test("zoomed in, the same screen point is a smaller piece of the globe", () => {
  const zoomed: View = { ...over, zoom: 4 };
  const at = projectionFor(zoomed)([-87, 45])!;
  expect(pick(map, zoomed, ...at)).toBe(0);
  // 1 degree east of the shared edge, 4 times bigger on screen than at 1x
  const east = projectionFor(zoomed)([-84, 45])!;
  expect(pick(map, zoomed, ...east)).toBe(1);
});
