// Which shape is under a point of the canvas: the prototype's nameAt(), returning the shape's index instead.
import { geoContains } from "d3-geo";
import type { GlobeMap } from "./draw";
import { projectionFor, rimOf } from "./view";
import type { View } from "./view";

/**
 * The index of the shape under the point (x, y), in CSS pixels from the canvas's top left, or null on the sea or off
 * the disc. Indexes are the play file's order, which is also the names' order. Unclaimed land is a shape too: the
 * caller decides what to call it.
 *
 * The disc is checked first: d3's orthographic inverse takes a point beyond the rim to the rim point in its
 * direction, which can lie in a shape that is not under the finger at all.
 */
export function pick(map: GlobeMap, view: View, x: number, y: number): number | null {
  if (!(Math.hypot(x - view.size / 2, y - view.size / 2) <= rimOf(view))) return null;
  const lonlat = projectionFor(view).invert?.([x, y]);
  if (!lonlat || !Number.isFinite(lonlat[0]) || !Number.isFinite(lonlat[1])) return null;
  const i = map.features.findIndex((f) => geoContains(f, lonlat));
  return i === -1 ? null : i;
}
