// The zoom buttons' and keys' steps (src/components/globe/zoom.ts).
import { expect, test } from "vitest";
import { ZOOM_STEP, stepZoom, zoomKey, zoomRoom } from "../src/components/globe/zoom";
import { ZOOM_EXTENT } from "../src/components/globe/view";

/** The zooms that `presses` steps in one direction reach from `start`. */
function steps(start: number, direction: 1 | -1, presses: number): number[] {
  const seen: number[] = [];
  let zoom = start;
  for (let i = 0; i < presses; i++) seen.push((zoom = stepZoom(zoom, direction)));
  return seen;
}

test("a step is the square root of 2, so four presses go from 1x to exactly 4x, and a fifth stays there", () => {
  expect(ZOOM_STEP).toBe(Math.SQRT2);
  expect(ZOOM_EXTENT).toEqual([1, 4]);
  expect(steps(1, 1, 5)).toEqual([Math.SQRT2, 2, 2 ** 1.5, 4, 4]);
  expect(2 ** 1.5).toBeCloseTo(2 * Math.SQRT2, 12);
});

test("four presses back go from 4x to exactly 1x through exactly the same zooms, and a fifth stays there", () => {
  expect(steps(4, -1, 5)).toEqual([2 ** 1.5, 2, Math.SQRT2, 1, 1]);
});

test("a zoom a hair off a step, as repeated multiplying leaves it, steps onto the next one exactly", () => {
  // these are what multiplying by the square root of 2 gives: 1 * r * r = 2.0000000000000004, and so on
  expect(stepZoom(2.0000000000000004, 1)).toBe(2 ** 1.5);
  expect(stepZoom(1.4142135623730954, -1)).toBe(1);
  expect(stepZoom(1.0000000000000002, 1)).toBe(Math.SQRT2);
  expect(stepZoom(3.9999999999999996, -1)).toBe(2 ** 1.5);
  // in any order, presses come back to exactly 1x
  let zoom = 1;
  for (const direction of [1, 1, -1, 1, 1, 1, -1, -1, -1, -1, 1, -1] as const) zoom = stepZoom(zoom, direction);
  expect(zoom).toBe(1);
});

test("from a zoom a pinch left between the steps, a press goes one step further and stops at the limits", () => {
  expect(stepZoom(2.5, 1)).toBeCloseTo(2.5 * Math.SQRT2, 12);
  expect(stepZoom(2.5, -1)).toBeCloseTo(2.5 / Math.SQRT2, 12);
  expect(stepZoom(3.5, 1)).toBe(4);
  expect(stepZoom(1.2, -1)).toBe(1);
  // a zoom outside the range (never given by d3-zoom, which clamps) is brought back into it
  expect(stepZoom(9, 1)).toBe(4);
  expect(stepZoom(0.5, -1)).toBe(1);
});

test("the buttons have room to zoom in below 4x and out above 1x", () => {
  expect(zoomRoom(1)).toEqual({ zoomIn: true, zoomOut: false });
  expect(zoomRoom(Math.SQRT2)).toEqual({ zoomIn: true, zoomOut: true });
  expect(zoomRoom(3.99)).toEqual({ zoomIn: true, zoomOut: true });
  expect(zoomRoom(4)).toEqual({ zoomIn: false, zoomOut: true });
});

test("+ and = zoom in, - and the minus sign zoom out, and no other key does", () => {
  expect(zoomKey("+")).toBe(1);
  expect(zoomKey("=")).toBe(1);
  expect(zoomKey("-")).toBe(-1);
  expect(zoomKey("\u2212")).toBe(-1);
  for (const key of ["_", "0", "a", "Enter", " ", "Add", "Subtract", "ArrowUp", "\u2013"]) expect(zoomKey(key)).toBeNull();
});
