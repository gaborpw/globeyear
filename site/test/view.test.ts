// The view and how a drag turns it (src/components/globe/view.ts).
import { expect, test } from "vitest";
import { MARGIN, MIN_SIZE, canvasSide, projectionFor, radiusOf, rimOf, startTurn, turnTo } from "../src/components/globe/view";
import type { View } from "../src/components/globe/view";

const size = 400;
const centre: [number, number] = [size / 2, size / 2];
const RAD = Math.PI / 180;

test("the globe fills the canvas less a 2.5% margin a side, times the zoom; zoomed past the canvas, the disc is clipped 2 px in", () => {
  expect(MARGIN).toBe(0.025);
  expect(radiusOf({ lon: 0, lat: 0, zoom: 1, size })).toBeCloseTo(190, 9);
  expect(radiusOf({ lon: 0, lat: 0, zoom: 2.5, size })).toBeCloseTo(475, 9);
  expect(radiusOf({ lon: 0, lat: 0, zoom: 1, size: 1080 })).toBeCloseTo(513, 9);
  expect(rimOf({ lon: 0, lat: 0, zoom: 1, size })).toBeCloseTo(190, 9);
  expect(rimOf({ lon: 0, lat: 0, zoom: 3, size })).toBe(198);
});

/** Drags from `from` to `to` in `steps` even moves, as pointer events come, and returns the view reached. */
function drag(view: View, from: [number, number], to: [number, number], steps: number) {
  const turn = startTurn(view, from);
  let next = { lon: view.lon, lat: view.lat };
  for (let i = 1; i <= steps; i++) next = turnTo(turn, [from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps]);
  return { ...view, ...next };
}

test("on the equator, dragging from the middle of the disc keeps the land under the finger, and north stays up", () => {
  const view: View = { lon: 20, lat: 0, zoom: 1, size };
  const to: [number, number] = [size / 2 + 60, size / 2];
  const next = drag(view, centre, to, 1);
  const moved = projectionFor(next)([20, 0])!;
  expect(moved[0]).toBeCloseTo(to[0], 0);
  expect(moved[1]).toBeCloseTo(to[1], 0);
  // the view moved west by the arc that 60 px covers at this radius
  expect(next.lon).toBeCloseTo(20 - Math.asin(60 / radiusOf(view)) / RAD, 1);
  expect(next.lat).toBeCloseTo(0, 2);   // within the 0.0071 degree offset's effect
  expect(projectionFor(next).rotate()[2]).toBe(0);
});

test("a sideways drag in small steps keeps the latitude, as in the prototype, and the land stays near the finger", () => {
  const view: View = { lon: 20, lat: 40, zoom: 1, size };
  const to: [number, number] = [size / 2 + 60, size / 2];
  const next = drag(view, centre, to, 60);
  expect(next.lat).toBeCloseTo(40, 1);
  expect(next.lon).toBeLessThan(20);
  // measured: the gripped point ends 8.3 px from the finger (north kept up, the parallel curves away from a straight drag)
  const moved = projectionFor(next)([20, 40])!;
  expect(Math.hypot(moved[0] - to[0], moved[1] - to[1])).toBeLessThan(9);
});

test("a drag down moves the view north, and stops at 88 degrees as the prototype does; a drag up, south", () => {
  const north = drag({ lon: 0, lat: 70, zoom: 1, size }, centre, [size / 2, size / 2 + 30], 10);
  expect(north.lat).toBeGreaterThan(70);
  const over = drag({ lon: 0, lat: 70, zoom: 1, size }, centre, [size / 2, size / 2 + 190], 40);
  expect(over.lat).toBe(88);
  expect(Math.abs(over.lon)).toBeLessThan(1);   // still facing the same way: not flipped over the pole
  const south = drag({ lon: 0, lat: -70, zoom: 1, size }, centre, [size / 2, size / 2 - 190], 40);
  expect(south.lat).toBe(-88);
  // one big jump over the pole stops there too
  expect(drag({ lon: 0, lat: 70, zoom: 1, size }, centre, [size / 2, size / 2 + 190], 1).lat).toBe(88);
});

test("a drag that starts off the disc turns the globe at the prototype's rate, a pixel for a pixel of arc", () => {
  const view: View = { lon: 0, lat: 0, zoom: 1, size };
  const turn = startTurn(view, [2, 2]);
  const next = turnTo(turn, [52, 2]);
  expect(next.lon).toBeCloseTo(-50 * (180 / (Math.PI * radiusOf(view))), 6);
  expect(next.lat).toBeCloseTo(0, 6);
});

test("a zoom during a drag turns the rest of the drag at the new radius", () => {
  // the wheel can zoom while the mouse button is still down; the next step must use the view as it is now
  const view: View = { lon: 0, lat: 0, zoom: 1, size };
  const turn = startTurn(view, [2, 2]);
  const zoomed: View = { ...view, zoom: 4 };
  const next = turnTo(turn, [52, 2], zoomed);
  expect(next.lon).toBeCloseTo(-50 * (180 / (Math.PI * radiusOf(zoomed))), 6);
  // on the disc too: dragging from the middle keeps the gripped point under the finger at the new radius
  const onDisc = startTurn(view, centre);
  const to: [number, number] = [size / 2 + 60, size / 2];
  const moved = projectionFor({ ...zoomed, ...turnTo(onDisc, to, zoomed) })([0, 0])!;
  expect(moved[0]).toBeCloseTo(to[0], 0);
});

test("longitude stays between -180 and 180 however far the globe is turned", () => {
  let view: View = { lon: 170, lat: 0, zoom: 1, size };
  for (let i = 0; i < 20; i++) {
    const turn = startTurn(view, [2, 2]);
    view = { ...view, ...turnTo(turn, [-40, 2]) };
    expect(view.lon).toBeGreaterThanOrEqual(-180);
    expect(view.lon).toBeLessThan(180);
  }
});

// CodeRabbit's review of pull request 53: in a 320 by 360 window the room under the band was 93 px, the canvas 240 px,
// and the box cut off its bottom. The globe is never clipped: the 240 px floor gives way to the room.
test("canvasSide: the largest square under the page's line, at least 240 px while the room holds it, never more than the room", () => {
  expect(MIN_SIZE).toBe(240);
  expect(canvasSide(375, 569)).toBe(375);               // a phone: as wide as the screen
  expect(canvasSide(1920, 980)).toBe(980);              // a desktop: as tall as the box
  expect(canvasSide(320, 455, 154)).toBe(301);          // a short phone: the room under the band
  expect(canvasSide(200, 800)).toBe(240);               // narrower than 240 with room below: 240, as before
  expect(canvasSide(320, 247, 154)).toBe(93);           // 320 by 360: the room under the band, under 240
  expect(canvasSide(320, 100, 154)).toBe(1);            // no room at all: a pixel, never a negative size
});
