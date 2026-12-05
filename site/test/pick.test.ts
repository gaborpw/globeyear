// Which shape is under a point of the canvas (src/components/globe/pick.ts).
import { geoArea } from "d3-geo";
import { describe, expect, test } from "vitest";
import { prepare } from "../src/components/globe/draw";
import { holdAt, keep, pick, resized, under } from "../src/components/globe/pick";
import { projectionFor, radiusOf, rimOf } from "../src/components/globe/view";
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

// Peter's report, 5 December 2026: a tapped name stayed on screen after he turned the globe away from the country.
// A tapped name is held only while its shape is still under the spot that was tapped (or, with a mouse, pointed at):
// after a turn or a zoom, or a mouse move, the spot is looked at again, and another shape or the sea there lets go.
describe("a tapped name is held while its shape is under the spot", () => {
  const at = (v: View, lon: number, lat: number) => projectionFor(v)([lon, lat])!;

  test("a tap on land holds that shape at the spot; a tap on the sea holds nothing", () => {
    const [x, y] = at(over, -90, 45);
    expect(holdAt(map, over, x, y)).toEqual({ index: 0, x, y });
    expect(holdAt(map, over, ...at(over, -85, 20))).toBeNull();
    expect(holdAt(map, over, 1, 1)).toBeNull();
  });

  test("under: whether a given shape is under a point, the far side and off the disc counting as not", () => {
    expect(under(map, over, ...at(over, -90, 45), 0)).toBe(true);
    expect(under(map, over, ...at(over, -90, 45), 1)).toBe(false);
    expect(under(map, over, ...at(over, -85, 20), 0)).toBe(false);
    expect(under(map, over, 1, 1, 0)).toBe(false);
    expect(under(map, over, size / 2, size / 2, 5)).toBe(false);   // no such shape
    const behind: View = { lon: 95, lat: -45, zoom: 1, size };
    expect(under(map, behind, ...projectionFor(behind)([-90, 45])!, 0)).toBe(false);
  });

  test("turned a little, the same shape is still under the spot and the name stays", () => {
    const hold = holdAt(map, over, ...at(over, -92, 45))!;
    expect(keep(map, { ...over, lon: over.lon - 1 }, hold)).toEqual(hold);
  });

  test("turned until the other shape is under the spot, the name goes; so it does when the sea is", () => {
    const hold = holdAt(map, over, ...at(over, -88, 45))!;
    expect(hold.index).toBe(0);
    // the globe turned to look 6 degrees further east: B, east of 85 W, is now under the spot that showed A at 88 W
    const turned: View = { ...over, lon: over.lon + 6 };
    expect(pick(map, turned, hold.x, hold.y)).toBe(1);
    expect(keep(map, turned, hold)).toBeNull();
    // turned 20 degrees south: the spot is over the sea north of both
    const sea: View = { ...over, lat: over.lat - 20 };
    expect(pick(map, sea, hold.x, hold.y)).toBeNull();
    expect(keep(map, sea, hold)).toBeNull();
  });

  test("zoomed in about the disc's middle, a spot near the shape's edge facing the middle shows the next shape and the name goes; one deeper in stays", () => {
    // Seen from over B (80 W), A (95 W to 85 W) is west of the middle. Zooming in about the middle carries every point
    // of the globe outwards, so a fixed spot comes to show land nearer the middle: about halfway in, at 2x.
    const onB: View = { ...over, lon: -80 };
    const nearEdge = holdAt(map, onB, ...at(onB, -86, 45))!;
    const deeper = holdAt(map, onB, ...at(onB, -94, 45))!;
    expect([nearEdge.index, deeper.index]).toEqual([0, 0]);
    const zoomed: View = { ...onB, zoom: 2 };
    expect(pick(map, zoomed, nearEdge.x, nearEdge.y)).toBe(1);
    expect(keep(map, zoomed, nearEdge)).toBeNull();
    expect(keep(map, zoomed, deeper)).toEqual(deeper);
  });

  test("a mouse moved within the shape carries the spot with it; moved onto the other shape or the sea, the name goes", () => {
    const hold = holdAt(map, over, ...at(over, -92, 45))!;
    const [mx, my] = at(over, -89, 47);
    expect(keep(map, over, hold, mx, my)).toEqual({ index: 0, x: mx, y: my });
    expect(keep(map, over, hold, ...at(over, -80, 45))).toBeNull();
    expect(keep(map, over, hold, ...at(over, -90, 30))).toBeNull();
  });
});

// CodeRabbit's review of pull request 53: on a resize the spot is scaled with the canvas, and must be looked at again,
// since zoomed in the disc's rim is 2 px inside the canvas whatever its size, not in proportion.
describe("a resize scales the held spot, and the name goes if the scaled spot is off the smaller disc", () => {
  // one big square, 80 degrees a side, round the view's middle
  const big = prepare(playFileOf([{ parts: [box(-40, -40, 40, 40)], c: 0 }]));
  const zoomed: View = { lon: 0, lat: 0, zoom: 2, size: 400 };

  test("the big square's ring goes the right way round", () => {
    expect(geoArea(big.features[0])).toBeLessThan(2 * Math.PI);
  });

  test("a spot at the rim of a zoomed-in globe falls off it when the canvas shrinks; one further in stays, scaled", () => {
    const rimX = size / 2 + rimOf(zoomed) - 0.5;
    const atRim = holdAt(big, zoomed, rimX, size / 2)!;
    const inside = holdAt(big, zoomed, size / 2 + 100, size / 2)!;
    expect([atRim.index, inside.index]).toEqual([0, 0]);
    const smaller: View = { ...zoomed, size: 300 };
    const rimSpot = resized(atRim, 400, 300);
    expect(rimSpot.x).toBeCloseTo(rimX * 0.75, 9);
    expect(Math.hypot(rimSpot.x - 150, rimSpot.y - 150)).toBeGreaterThan(rimOf(smaller));
    expect(keep(big, smaller, rimSpot)).toBeNull();
    expect(keep(big, smaller, resized(inside, 400, 300))).toEqual({ index: 0, x: (size / 2 + 100) * 0.75, y: (size / 2) * 0.75 });
  });

  test("at 1x the globe scales in proportion, so a resized spot keeps its shape", () => {
    const one: View = { ...zoomed, zoom: 1 };
    const hold = holdAt(big, one, size / 2 + 60, size / 2 + 30)!;
    expect(keep(big, { ...one, size: 300 }, resized(hold, 400, 300))).not.toBeNull();
  });
});
