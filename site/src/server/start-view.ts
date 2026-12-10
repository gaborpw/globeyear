// Every round opens on land (Peter's phone test, 5 December 2026: maps 2 and 3 of a day opened facing the Pacific, map
// 5 the Atlantic). A modern map's view was any point from 50 S to 60 N (pickView), and most of that is sea; an older
// era's was near its largest polity (viewNear, src/server/era-view.ts), which can still fall on the sea beside it.
// Now the view is drawn the same way until its middle is on land of the map's own play file: on a modern map any shape
// (land nobody holds counts: it is land), on an older era's map a held one, so the first view shows a recorded state.
//
// A middle on land was not enough (Peter's phone test, 9 December 2026: a map opened on the open Pacific, its middle on
// a speck of island). The draw also goes on until there is land round the middle: at least MIDDLE.share of what the
// player sees within half the disc's radius of its middle is land (landShare). An island in an ocean, a coast facing
// one, and New Zealand fail; the continents, and the middle of Australia, pass. Measured on the 2025 map on
// 9 December 2026: views centred on Hawaii, Kiribati, Fiji and New Zealand have 0 to 10% land there, the middle of
// Australia 27%, Brazil 50%, Mongolia 90%. On ten maps from 1880 to 2025, 10 of 400 views drawn the old way had under
// a quarter there, and none drawn this way; on the older eras' maps none either.
//
// The view still gives nothing away: it is drawn from the play file alone, which the browser is sent anyway, at random
// each time, and it is still only a longitude and a latitude (PuzzleView, src/server/rounds.ts).
//
// Where it is used: a random round and a random set's rounds are made with one; a daily's puzzle (one map, or a round
// of a five-map day) takes its schedule row's view when that has land in and round its middle, and is drawn again here
// when it has not, as the puzzle is made from the row on the day's first request. The schedules themselves are left as
// they are: their stored rows are never changed, and drawing a view there would read every map's play file under the
// schedule's lock. A puzzle made already keeps the view it was made with.
import "server-only";
import { geoArea, geoBounds, geoContains, geoOrthographic } from "d3-geo";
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

/**
 * What counts as land round a view's middle: `share` of `points` spread evenly over the disc of `radius` times the
 * globe's radius round the middle, as the player sees it at 1x (30 degrees of arc from the middle at the disc's edge).
 * A quarter is a low bar on purpose: the middle of Australia, with the sea round it, only just passes it.
 */
export const MIDDLE = { radius: 0.5, points: 60, share: 0.25 } as const;

/**
 * The most views whose land round the middle is measured before the best one so far is kept. On the real maps a view
 * with land in its middle nearly always passes, and a passing one is found in about 5 ms on a modern map and 15 ms on
 * an older era's (64 ms at worst; measured 9 December 2026), so this is only reached on a map with little land, such
 * as the test fixtures' or an older era's whose largest polity lies far out at sea.
 */
const MAX_LOOKS = 24;

/**
 * MIDDLE's points on a globe of radius 1 seen from straight above its middle, as Vogel's sunflower spreads them: each
 * holds the same share of the disc's area, so the share of them on land is the share of the disc that shows land.
 */
const MIDDLE_POINTS: ReadonlyArray<readonly [number, number]> = Array.from({ length: MIDDLE.points }, (_, i) => {
  const r = MIDDLE.radius * Math.sqrt((i + 0.5) / MIDDLE.points), a = i * Math.PI * (3 - Math.sqrt(5));
  return [r * Math.cos(a), r * Math.sin(a)] as const;
});

/**
 * The share of what the player sees round the middle of `view` that is land of `shapes` (MIDDLE): 0 on open sea, 1 in
 * the middle of a continent. Seen as the globe draws it (an orthographic projection, src/components/globe/view.ts).
 */
export function landShare(shapes: LandShape[], view: Point): number {
  return landPoints(shapes, view) / MIDDLE_POINTS.length;
}

/** How many points needed to pass: MIDDLE.share of them. */
const NEEDED = Math.ceil(MIDDLE.share * MIDDLE.points);

/**
 * How many of MIDDLE's points round the middle of `view` are on land of `shapes`, counting no further than `upTo`:
 * once a view is known to pass the rest need not be looked at, which matters on an older era's map, whose land nobody
 * holds is a few vast shapes, slow to look inside.
 */
function landPoints(shapes: LandShape[], view: Point, upTo: number = MIDDLE_POINTS.length): number {
  const projection = geoOrthographic().scale(1).translate([0, 0]).rotate([-view.lon, -view.lat]);
  let land = 0;
  for (const point of MIDDLE_POINTS) {
    const at = projection.invert?.([point[0], point[1]]);
    if (at && onLand(shapes, { lon: at[0], lat: at[1] }) && ++land >= upTo) break;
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
 * is given, on land, and has land round its middle (landShare, at least MIDDLE.share); else, on a modern map, pickView's
 * draw until it is so; on an older era's, viewNear's round its largest polity until its middle is on held land with
 * land round it (any land: land nobody holds is drawn as land too). When none is in MAX_LOOKS views with land in the
 * middle, the one of those with the most land round its middle is kept, `planned` among them, so a map with little
 * land still opens on land. A map with no land to find (or none in MAX_DRAWS) keeps `planned`, or the first view drawn,
 * as every view was before.
 */
export function landView(play: unknown, era: Era, rng: () => number, planned?: Point): Point {
  return viewOn(landOfPlay(play, era), rng, planned);
}

/**
 * A map's land as the views are drawn on: the shapes a view's middle may be on (landShapes), all its land, held or not
 * (for landShare), and, on an older era's map, its largest polity's middle.
 */
export type Land = { shapes: LandShape[]; all: LandShape[]; centre: Point | null };

function landOfPlay(play: unknown, era: Era): Land {
  // a modern map's shapes are all its land; an older era's held ones are those not coloured 8, as landShapes keeps them
  const all = landShapes(play, "modern");
  const shapes = era === "modern" ? all : all.filter(({ shape }) => shape.properties?.c !== 8);
  return { shapes, all, centre: era === "modern" ? null : heldCentre(play) };
}

/** landView on a map's land, read already. */
function viewOn({ shapes, all, centre }: Land, rng: () => number, planned?: Point): Point {
  let best: { view: Point; land: number } | null = null;
  /**
   * True when `view`, whose middle is on land, has land round its middle; the one with the most so far is kept
   * meanwhile (a view that passes is counted only up to NEEDED, but one that passes is returned at once).
   */
  const passes = (view: Point) => {
    const land = landPoints(all, view, NEEDED);
    if (!best || land > best.land) best = { view, land };
    return land >= NEEDED;
  };
  if (planned && onLand(shapes, planned) && passes(planned)) return planned;
  const draw = () => (centre ? viewNear(centre, rng) : pickView(rng));
  const first = draw();
  if (shapes.length === 0) return planned ?? first;
  let looks = 0;
  for (let i = 0, view = first; i < MAX_DRAWS && looks < MAX_LOOKS; i++, view = draw()) {
    if (!onLand(shapes, view)) continue;
    looks++;
    if (passes(view)) return view;
  }
  // TypeScript cannot see that passes() may have set best
  const kept = best as { view: Point } | null;
  return kept?.view ?? planned ?? first;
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
  return viewOn((await landOf(mapId, era, dir)) ?? { shapes: [], all: [], centre: null }, rng, planned);
}
