// The zoom buttons' and keys' steps (Peter's request, 2 December 2026). Globe.tsx hands each step to d3-zoom, so the
// buttons, the keys, the wheel and a pinch all move one zoom, kept within ZOOM_EXTENT.
import { ZOOM_EXTENT } from "./view";

/**
 * One press zooms by this much: the square root of 2, so 1x to 8x takes six presses, and six presses back go
 * through the same zooms (1, 1.41, 2, 2.83, 4, 5.66, 8).
 */
export const ZOOM_STEP = Math.SQRT2;

/**
 * The zoom one step in (1) or out (-1) from `zoom`, kept within ZOOM_EXTENT. It is worked out in steps (half
 * doublings) and a zoom within a hair of a whole step counts as on it, so a step lands exactly on 1, 1.41, 2, 2.83, 4,
 * 5.66 or 8 however that zoom was reached. Multiplying by the square root of 2 again and again drifts (two steps in and two
 * out can end at 1.0000000000000002), and the drawing shades the ball and draws its rim only at exactly 1x.
 */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  const steps = 2 * Math.log2(zoom) + direction;
  const whole = Math.round(steps);
  const next = 2 ** ((Math.abs(steps - whole) < 1e-9 ? whole : steps) / 2);
  return Math.min(ZOOM_EXTENT[1], Math.max(ZOOM_EXTENT[0], next));
}

/** Whether there is room to zoom in and out from `zoom`: the + button is disabled at 8x, the − button at 1x. */
export function zoomRoom(zoom: number): { zoomIn: boolean; zoomOut: boolean } {
  return { zoomIn: zoom < ZOOM_EXTENT[1], zoomOut: zoom > ZOOM_EXTENT[0] };
}

/**
 * The way a key zooms: + and = in (= is the + key without Shift on many keyboards), - and the minus sign (U+2212)
 * out, or null for any other key.
 */
export function zoomKey(key: string): 1 | -1 | null {
  if (key === "+" || key === "=") return 1;
  if (key === "-" || key === "\u2212") return -1;
  return null;
}
