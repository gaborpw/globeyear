// Which shape is under a point of the canvas: the prototype's nameAt(), returning the shape's index instead. And, since
// Peter's report of 5 December 2026 (a tapped name stayed on screen after he turned the globe away from the country),
// whether a tapped shape is still under the spot it was tapped at, so its name goes when it no longer is.
import { geoContains } from "d3-geo";
import type { GlobeMap } from "./draw";
import { projectionFor, rimOf } from "./view";
import type { View } from "./view";

/**
 * The point of the globe under (x, y), in CSS pixels from the canvas's top left, as [lon, lat]; null off the disc.
 *
 * The disc is checked first: d3's orthographic inverse takes a point beyond the rim to the rim point in its
 * direction, which can lie in a shape that is not under the finger at all.
 */
function pointAt(view: View, x: number, y: number): [number, number] | null {
  if (!(Math.hypot(x - view.size / 2, y - view.size / 2) <= rimOf(view))) return null;
  const lonlat = projectionFor(view).invert?.([x, y]);
  if (!lonlat || !Number.isFinite(lonlat[0]) || !Number.isFinite(lonlat[1])) return null;
  return lonlat;
}

/**
 * The index of the shape under the point (x, y), in CSS pixels from the canvas's top left, or null on the sea or off
 * the disc. Indexes are the play file's order, which is also the names' order. Unclaimed land is a shape too: the
 * caller decides what to call it.
 */
export function pick(map: GlobeMap, view: View, x: number, y: number): number | null {
  const lonlat = pointAt(view, x, y);
  if (!lonlat) return null;
  const i = map.features.findIndex((f) => geoContains(f, lonlat));
  return i === -1 ? null : i;
}

/**
 * Whether shape `index` is under the point (x, y). It tests that one shape only, so it is cheap enough to ask at every
 * frame of a drag; the play file's shapes never overlap, so it agrees with pick.
 */
export function under(map: GlobeMap, view: View, x: number, y: number, index: number): boolean {
  const shape = map.features[index];
  const lonlat = shape ? pointAt(view, x, y) : null;
  return lonlat !== null && geoContains(shape, lonlat);
}

/** A tapped shape whose name is showing, and the spot on the canvas (CSS pixels) it was tapped or pointed at. */
export type Hold = { index: number; x: number; y: number };

/** A tap at (x, y): the shape there, held at that spot, or null on the sea or off the disc. */
export function holdAt(map: GlobeMap, view: View, x: number, y: number): Hold | null {
  const index = pick(map, view, x, y);
  return index === null ? null : { index, x, y };
}

/**
 * The hold's spot on a canvas resized from `from` to `to` CSS pixels a side: the globe grows or shrinks about the
 * canvas's middle, so the spot is scaled with it. Whether its shape is still under it is for keep to say: zoomed in,
 * the visible disc ends 2 px inside the canvas whatever its size, so a spot at its rim can fall off a smaller one.
 */
export function resized(hold: Hold, from: number, to: number): Hold {
  const k = to / from;
  return { index: hold.index, x: hold.x * k, y: hold.y * k };
}

/**
 * The hold after the view changed (a drag, a pinch, the wheel, the zoom buttons or keys) or, with (x, y) given, after a
 * mouse moved with no button down: kept, at the new spot, while its shape is under that spot; null once another shape
 * or the sea is (Peter, 5 December 2026). The name never follows the shape across the screen: the spot stays where it
 * was tapped, and only a mouse pointing moves it.
 */
export function keep(map: GlobeMap, view: View, hold: Hold, x: number = hold.x, y: number = hold.y): Hold | null {
  if (!under(map, view, x, y, hold.index)) return null;
  return x === hold.x && y === hold.y ? hold : { index: hold.index, x, y };
}
