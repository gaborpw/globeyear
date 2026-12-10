// Where the globe is seen from, how big it is drawn, and how a drag turns it. Shared by drawing, picking and the
// labels, so all three always agree on one projection.
import { geoOrthographic } from "d3-geo";
import type { GeoProjection } from "d3-geo";
import versor from "versor";

/**
 * The fixed offset, in degrees, added to every rotation of the globe (plan, Global Constraints; design section 17,
 * item 5), so no view is ever centred on a round number: d3 mis-paints a shape whose corner lies exactly on the
 * horizon, filling the whole disc with it. The data's grid is already shifted for the same reason; this is the second
 * guard. The prototype's NUDGE.
 */
export const NUDGE: readonly [number, number] = [0.0137, 0.0071];

/**
 * The zoom runs from the whole globe (1) to eight times closer (8). It stopped at 4 until Peter's phone test of
 * 10 December 2026: the small countries of the former Yugoslavia (Slovenia, Bosnia and Herzegovina, Montenegro, Kosovo,
 * North Macedonia) were too small to see or name at 4x, and + was already greyed out (he chose "Up to 8x"). The map
 * files are simplified with a 4.6 km tolerance (SIMPLIFY_INTERVAL_M in the data build's src/compile.ts): on a phone's
 * globe (a radius of about 200 px at 1x) that is about 1.3 px at 8x, so borders stay sharp; on a big desktop globe it
 * is about 2 px, slightly rough on a close look.
 */
export const ZOOM_EXTENT: readonly [number, number] = [1, 8];

/** The view's latitude stops 2 degrees short of the poles, as in the prototype, so a drag never turns the globe over. */
export const LAT_LIMIT = 88;

/**
 * What the globe shows: the point at the middle of the disc (degrees), the zoom (1 to 8), and the side of the square
 * canvas in CSS pixels.
 */
export type View = { lon: number; lat: number; zoom: number; size: number };

const RAD = Math.PI / 180;

/** Longitude brought into -180 to 180 (180 itself becomes -180). */
export const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * The margin round the whole globe, as a share of the canvas's side, on each side. Peter's decision, 2 December 2026:
 * the globe fills its box, as MapTap's does, so the disc is the box's smaller side less this margin, enough that the
 * rim and its shading are never cut off. (The prototype kept a fixed 10 px: a 4 px margin round the canvas and 6 px
 * inside it.)
 */
export const MARGIN = 0.025;

/** The smallest the canvas is drawn, in CSS pixels (the prototype's), when there is room for it. */
export const MIN_SIZE = 240;

/**
 * The side of the square canvas in a box `width` by `height` CSS pixels whose top `top` pixels the page keeps for
 * itself (--globe-top): the largest square that fits under that line. Never under MIN_SIZE while the room under the
 * line holds it, and never more than that room: the globe is never clipped, so on a very short window it is drawn
 * smaller than MIN_SIZE (the coordinator's decision on CodeRabbit's review of pull request 53). At least 1 px.
 */
export function canvasSide(width: number, height: number, top = 0): number {
  const room = Math.max(1, Math.floor(height - top));
  return Math.max(Math.min(MIN_SIZE, room), Math.floor(Math.min(width, room)));
}

/** The globe's radius in CSS pixels: half the canvas less the margin, times the zoom. At zoom 1 the whole globe shows. */
export function radiusOf(view: View): number {
  return view.size * (0.5 - MARGIN) * view.zoom;
}

/** The radius of the visible disc: the globe's, or 2 px inside the canvas edge once zoomed past it. */
export function rimOf(view: View): number {
  return Math.min(radiusOf(view), view.size / 2 - 2);
}

/**
 * The orthographic projection for a view: the near hemisphere only (clip angle 90), centred on the canvas, rotated
 * so the view's point is in the middle, always with the NUDGE added. Precision 0.3 px, as in the prototype.
 */
export function projectionFor(view: View): GeoProjection {
  return geoOrthographic()
    .clipAngle(90)
    .precision(0.3)
    .translate([view.size / 2, view.size / 2])
    .scale(radiusOf(view))
    .rotate([-view.lon + NUDGE[0], -view.lat + NUDGE[1]]);
}

/** The view's point as d3's rotation angles, and back. */
const toRotation = (lon: number, lat: number): [number, number, number] => [-lon + NUDGE[0], -lat + NUDGE[1], 0];
const fromRotation = (lambda: number, phi: number) => ({ lon: wrap(-(lambda - NUDGE[0])), lat: clamp(-(phi - NUDGE[1]), -LAT_LIMIT, LAT_LIMIT) });

/** A drag in progress: the view it has reached and where the pointer was at the last step. Each step moves both on. */
export type Turn = { view: View; last: [number, number] };

/** Starts a drag at a point of the canvas (CSS pixels). */
export function startTurn(view: View, point: readonly [number, number]): Turn {
  return { view: { ...view }, last: [point[0], point[1]] };
}

const onDisc = (view: View, p: readonly [number, number]) => Math.hypot(p[0] - view.size / 2, p[1] - view.size / 2) < rimOf(view);

/**
 * Moves the drag on to `point` and returns the view's new middle.
 *
 * Each step on the disc is versor dragging: the rotation that carries the point of the globe under the pointer's last
 * position to the one under its new position, so the land follows the finger. Then, as in the prototype, north stays
 * up (the rotation's roll is dropped) and the latitude stops at 88 degrees. Steps are as small as the pointer's
 * moves, and taking the roll out at every step makes a sideways drag follow the parallels as the prototype does; with
 * north kept up no drag can keep the gripped point exactly under the finger (a parallel is a curve on the disc), so
 * the land under the finger drifts a little at high latitudes, as it did in the prototype.
 *
 * A step that starts or ends off the disc, in a corner of the canvas, has no land to grip; it turns the globe at the
 * prototype's rate instead: a pixel of drag for a pixel of arc at the globe's middle.
 *
 * `now` is the view as it is at this step, when the caller has it: the wheel can zoom the globe while the button is
 * still down, and the step must then use the new radius, not the one the drag started with.
 */
export function turnTo(turn: Turn, point: readonly [number, number], now: View = turn.view): { lon: number; lat: number } {
  const view = now, { last } = turn;
  let next: { lon: number; lat: number } | null = null;
  if (onDisc(view, last) && onDisc(view, point)) {
    const projection = projectionFor(view);
    const from = projection.invert?.([last[0], last[1]]), to = projection.invert?.([point[0], point[1]]);
    if (from && to && [...from, ...to].every(Number.isFinite)) {
      const q0 = versor(toRotation(view.lon, view.lat));
      const q1 = versor.multiply(q0, versor.delta(versor.cartesian([from[0], from[1]]), versor.cartesian([to[0], to[1]])));
      const [lambda, phi, gamma] = versor.rotation(q1);
      next = fromRotation(lambda, phi);
      // A roll of more than a quarter turn means the step carried the globe over a pole: the same rotation then reads
      // as the far side's longitude with the globe upside down. North stays up instead and the view stops at that
      // pole's 88 degrees.
      if (Math.abs(gamma) > 90) next = { lon: wrap(next.lon + 180), lat: Math.sign(next.lat) * LAT_LIMIT };
    }
  }
  if (!next) {
    const k = 180 / (Math.PI * radiusOf(view));
    next = { lon: wrap(view.lon - (point[0] - last[0]) * k), lat: clamp(view.lat + (point[1] - last[1]) * k, -LAT_LIMIT, LAT_LIMIT) };
  }
  turn.view = { ...view, ...next };
  turn.last = [point[0], point[1]];
  return next;
}

/** The point of the sphere as a unit vector, for the near-side tests the labels make. */
export const unit = ([lon, lat]: readonly [number, number]): [number, number, number] => [
  Math.cos(lat * RAD) * Math.cos(lon * RAD),
  Math.cos(lat * RAD) * Math.sin(lon * RAD),
  Math.sin(lat * RAD),
];
