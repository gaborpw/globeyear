// Every round opens on land (Peter's phone test, 5 December 2026: maps 2 and 3 of a day opened facing the Pacific, map
// 5 the Atlantic). A modern map's view was any point from 50 S to 60 N (pickView), and most of that is sea; an older
// era's was near its largest polity (viewNear, src/server/era-view.ts), which can still fall on the sea beside it.
// Now the view is drawn the same way until its middle is on land of the map's own play file: on a modern map any shape
// (land nobody holds counts: it is land), on an older era's map a held one, so the first view shows a recorded state.
//
// The view still gives nothing away: it is drawn from the play file alone, which the browser is sent anyway, at random
// each time, and it is still only a longitude and a latitude (PuzzleView, src/server/rounds.ts).
//
// Where it is used: a random round and a random set's rounds are made with one; a daily's puzzle (one map, or a round
// of a five-map day) takes its schedule row's view when that is on land, and is drawn again here when it is not, as the
// puzzle is made from the row on the day's first request. The schedules themselves are left as they are: their stored
// rows are never changed, and drawing a view there would read every map's play file under the schedule's lock.
import "server-only";
import { geoArea, geoBounds, geoContains } from "d3-geo";
import type { Feature, Geometry } from "geojson";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import type { Era } from "../game/eras";
import { playFile } from "./catalogue";
import { parseJson } from "./catalogue-schema";
import { heldCentre, viewNear } from "./era-view";
import { pickView } from "./schedule";

type Point = { lon: number; lat: number };

/** A shape that counts as land, with its bounding box ([[west, south], [east, north]], d3's geoBounds). */
export type LandShape = { shape: Feature<Geometry, { c?: number } | null>; box: [[number, number], [number, number]] };

/**
 * The most views drawn before giving up. A modern map's land is about a third of the band pickView draws in (3.5
 * draws a view on the real maps), and an older era's polity fills most of the box round its middle, so this is only
 * reached on a map with almost no land, where the first view drawn is kept, as before.
 */
const MAX_DRAWS = 500;

/**
 * The shapes a view may open on: every shape of a modern map, the held ones (colour other than 8) of an older era's.
 * A shape wound the wrong way would hold more than half the sphere, and is passed over. None for something that is
 * not a play file.
 */
export function landShapes(play: unknown, era: Era): LandShape[] {
  const topology = play as Topology<{ w: GeometryCollection<{ c?: number }> }>;
  if (typeof topology !== "object" || topology === null || topology.objects?.w?.type !== "GeometryCollection") return [];
  const shapes = feature(topology, topology.objects.w) as unknown as { features: Array<Feature<Geometry, { c?: number } | null>> };
  const land: LandShape[] = [];
  for (const shape of shapes.features) {
    if (!shape.geometry || (era !== "modern" && shape.properties?.c === 8)) continue;
    const area = geoArea(shape);
    if (area > 2 * Math.PI || !(area > 0)) continue;
    land.push({ shape, box: geoBounds(shape) as [[number, number], [number, number]] });
  }
  return land;
}

/** True when `p` is inside one of `shapes`. The boxes are checked first: most shapes are far from any one point. */
export function onLand(shapes: LandShape[], p: Point): boolean {
  return shapes.some(({ shape, box: [[west, south], [east, north]] }) => {
    if (p.lat < south || p.lat > north) return false;
    // east of the west edge by no more than the box is wide: a box across the 180th meridian has its east edge either
    // past 180 or west of its west edge, and one round the whole globe is 360 degrees wide
    const width = east - west >= 360 ? 360 : (((east - west) % 360) + 360) % 360;
    if ((((p.lon - west) % 360) + 360) % 360 > width) return false;
    return geoContains(shape, [p.lon, p.lat]);
  });
}

/**
 * The starting view of a round on the map `play` of `era`, drawn with `rng`: `planned` (a schedule row's view) when it
 * is given and on land; else, on a modern map, pickView's draw until it is on land; on an older era's, viewNear's round
 * its largest polity until it is on held land. A map with no land to find (or none in MAX_DRAWS) keeps `planned`, or
 * the first view drawn, as every view was before.
 */
export function landView(play: unknown, era: Era, rng: () => number, planned?: Point): Point {
  return viewOn(landOfPlay(play, era), rng, planned);
}

/** A map's land as the views are drawn on: its land shapes and, on an older era's map, its largest polity's middle. */
export type Land = { shapes: LandShape[]; centre: Point | null };

const landOfPlay = (play: unknown, era: Era): Land => ({ shapes: landShapes(play, era), centre: era === "modern" ? null : heldCentre(play) });

/** landView on a map's land, read already. */
function viewOn({ shapes, centre }: Land, rng: () => number, planned?: Point): Point {
  if (planned && onLand(shapes, planned)) return planned;
  const draw = () => (centre ? viewNear(centre, rng) : pickView(rng));
  const first = draw();
  if (shapes.length === 0) return planned ?? first;
  if (onLand(shapes, first)) return first;
  for (let i = 1; i < MAX_DRAWS; i++) {
    const view = draw();
    if (onLand(shapes, view)) return view;
  }
  return planned ?? first;
}

/**
 * How many maps' land is kept. A modern map's shapes take a few megabytes once read, and the older eras hold hundreds
 * of maps, so not every map is kept, as eraCentre keeps every centre: the maps asked for most lately are, which covers
 * a random set's five and a day's rounds. A map read again costs about 25 ms.
 */
export const LAND_CACHE = 12;

/** The land being read or read, by folder, era and map, the one asked for least lately first. */
const lands = new Map<string, Promise<Land | null>>();

/**
 * A map's land (landShapes and heldCentre of its play file), or null when it has no play file. Requests at once for a
 * map not read yet share one read; a read that fails is dropped, so a later request tries again.
 */
export function landOf(mapId: string, era: Era, dir: string): Promise<Land | null> {
  const key = `${dir}\u0000${era}\u0000${mapId}`;
  const known = lands.get(key);
  if (known) {
    // the latest again
    lands.delete(key);
    lands.set(key, known);
    return known;
  }
  const read = (async () => {
    const bytes = await playFile(mapId, dir, era);
    return bytes === null ? null : landOfPlay(parseJson(bytes.toString("utf8"), `the play file of ${mapId}`), era);
  })();
  lands.set(key, read);
  read.catch(() => {
    if (lands.get(key) === read) lands.delete(key);
  });
  while (lands.size > LAND_CACHE) lands.delete(lands.keys().next().value!);
  return read;
}

/** landView for a map by its id, its play file read from the era's folder under `dir` (landOf). */
export async function landViewOf(mapId: string, era: Era, rng: () => number, dir: string, planned?: Point): Promise<Point> {
  return viewOn((await landOf(mapId, era, dir)) ?? { shapes: [], centre: null }, rng, planned);
}
