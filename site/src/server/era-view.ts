// An older era's starting view. A random view (pickView in schedule.ts) suits the modern maps, where every land is
// held, but an older era's land is mostly blank (1.2% held in 1000 BC), so a random view often shows no state at all.
// An older era's puzzle opens facing the largest polity on its map instead, moved by a small offset drawn for each
// puzzle and stored with it, so the view is not the same every time the map comes back. The centre comes from the play
// file alone, which the browser is sent anyway, so the view gives away nothing it does not already have; the offset
// keeps the exact middle of the largest polity from being a tell either. Since 5 December 2026 every puzzle's view is
// also drawn until its middle is on land (src/server/start-view.ts): here, held land near the largest polity.
import "server-only";
import { geoArea, geoCentroid } from "d3-geo";
import type { Feature, Geometry } from "geojson";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import type { OlderEra } from "../game/eras";
import { parseJson } from "./catalogue-schema";
import { dataDir, playFile } from "./catalogue";

/**
 * The most a view is moved from the centre, in degrees: well inside the 90 degrees a globe shows of its middle. The
 * latitude cap below comes first: a centre past 60 N or 50 S gives a view at the cap, which can be more than the offset
 * away (Russia's middle, near 66 N in 1492, gives at most 60) and is still well inside the near side.
 */
export const ERA_VIEW_OFFSET = { lon: 20, lat: 10 };
/** The latitudes every starting view keeps to, as pickView's: never deep in the polar seas. */
const LAT_MIN = -50;
const LAT_MAX = 60;

type Point = { lon: number; lat: number };

/**
 * The middle (spherical centroid) of the largest held shape of a play file: the largest by area of those whose colour
 * is not 8, the land nobody holds. Null when nothing is held or the file is not a play file. A shape wound the wrong
 * way would measure more than half the sphere, and is passed over.
 */
export function heldCentre(play: unknown): Point | null {
  const topology = play as Topology<{ w: GeometryCollection<{ c?: number }> }>;
  if (typeof topology !== "object" || topology === null || topology.objects?.w?.type !== "GeometryCollection") return null;
  const shapes = feature(topology, topology.objects.w) as unknown as { features: Array<Feature<Geometry, { c?: number } | null>> };
  let best: { area: number; shape: Feature<Geometry, { c?: number } | null> } | null = null;
  for (const shape of shapes.features) {
    if (shape.properties?.c === 8 || !shape.geometry) continue;
    const area = geoArea(shape);
    if (area > 2 * Math.PI || !(area > 0)) continue;
    if (!best || area > best.area) best = { area, shape };
  }
  if (!best) return null;
  const [lon, lat] = geoCentroid(best.shape);
  return Number.isFinite(lon) && Number.isFinite(lat) ? { lon, lat } : null;
}

/** A number in [-1, 1) from `rng`, which must give numbers in [0, 1). */
function signed(rng: () => number): number {
  const r = rng();
  if (!(r >= 0 && r < 1)) throw new Error("the random number generator must give numbers in [0, 1)");
  return 2 * r - 1;
}

/**
 * A starting view near `centre`: up to ERA_VIEW_OFFSET away in each direction, drawn with `rng`, in whole hundredths of
 * a degree (as pickView's, so the database's `real` keeps it exactly). The longitude wraps to -180 up to 180, and the
 * latitude keeps to -50 to 60, which comes before the offset (ERA_VIEW_OFFSET).
 */
export function viewNear(centre: Point, rng: () => number): Point {
  const lon = Math.round((centre.lon + signed(rng) * ERA_VIEW_OFFSET.lon) * 100) / 100;
  const lat = Math.round((centre.lat + signed(rng) * ERA_VIEW_OFFSET.lat) * 100) / 100;
  const wrapped = ((((lon + 180) % 360) + 360) % 360) - 180;
  return { lon: Math.round(wrapped * 100) / 100, lat: Math.min(LAT_MAX, Math.max(LAT_MIN, lat)) };
}

/**
 * The centres worked out or being worked out, by folder, era and map: each play file is read once per process, and
 * requests at once for a map not read yet share one read. A read that fails is dropped, so a later request tries again.
 */
const centres = new Map<string, Promise<Point | null>>();

/** The centre of an older era's map (heldCentre of its play file), or null when it has no play file or no held land. */
export function eraCentre(mapId: string, era: OlderEra, dir: string = dataDir()): Promise<Point | null> {
  const key = `${dir}\u0000${era}\u0000${mapId}`;
  const known = centres.get(key);
  if (known) return known;
  const read = (async () => {
    const bytes = await playFile(mapId, dir, era);
    return bytes === null ? null : heldCentre(parseJson(bytes.toString("utf8"), `the play file of ${mapId}`));
  })();
  centres.set(key, read);
  read.catch(() => centres.delete(key));
  return read;
}
