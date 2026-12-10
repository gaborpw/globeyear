// Drawing the globe on a canvas: the prototype's draw(), typed. Sea disc, land by colour, coast and borders (in the
// ink in the light theme, in a dark line of their own in the dark one: palette.ts), the names, and a soft shading that
// makes the disc read as a ball.
import { geoArea, geoCentroid, geoPath } from "d3-geo";
import type { Feature, Geometry, MultiLineString, MultiPolygon, Polygon, Position } from "geojson";
import { feature, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import { colourFor, mix } from "../../game/palette";
import type { Palette } from "../../game/palette";
import { drawLabels } from "./labels";
import type { Label } from "./labels";
import { projectionFor, radiusOf, unit } from "./view";
import type { View } from "./view";

/** A shape's properties in the play file: its colour (0 to 7, 8 for unclaimed land) and whether it is a dependency. */
export type ShapeProperties = { c: number; d: number };

/** A play file as the data build writes it: TopoJSON with one object, `w`, one geometry per shape. */
export type PlayFile = Topology<{ w: GeometryCollection<ShapeProperties> }>;

/** One shape of the map as GeoJSON, in the play file's order (the same order as its names). */
export type Shape = Feature<Polygon | MultiPolygon, ShapeProperties>;

/**
 * A circle of the sphere holding something, as its middle (a unit vector) and two limits on a view's dot product with
 * that middle: below `near` all of it is on the far side; at `whole` or above all of it is on the near side.
 */
export type Cap = { x: number; y: number; z: number; near: number; whole: number };

/**
 * A play file made ready to draw, once per map: its shapes, and its borders and coasts as single lines, each with the
 * cap that holds it, so a frame can leave out what is wholly on the far side.
 */
export type GlobeMap = {
  features: Shape[];
  borders: MultiLineString;
  coast: MultiLineString;
  caps: { features: Cap[]; borders: Cap[]; coast: Cap[] };
};

/** Never left out: for something too big for its cap to tell. */
const ALWAYS: Cap = { x: 0, y: 0, z: 0, near: -Infinity, whole: Infinity };

/**
 * The cap around a geometry: its spherical centroid and the farthest of its points from it, plus a degree to spare.
 * Edges are great-circle arcs between the points, so they stay inside a cap under a hemisphere; past 89 degrees
 * nothing is left out.
 */
function capOf(geometry: Geometry, points: Position[]): Cap {
  const c = geoCentroid(geometry);
  if (!points.length || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) return ALWAYS;
  const [x, y, z] = unit([c[0], c[1]]);
  let least = 1;
  for (const p of points) {
    const [px, py, pz] = unit([p[0], p[1]]);
    least = Math.min(least, x * px + y * py + z * pz);
  }
  const reach = Math.acos(Math.max(-1, Math.min(1, least))) + Math.PI / 180;
  return reach >= (89 * Math.PI) / 180 ? ALWAYS : { x, y, z, near: -Math.sin(reach), whole: Math.sin(reach) };
}

/** Turns a play file into what draw() and pick() use. Costly (it reads every arc), so it is done once per map. */
export function prepare(play: PlayFile): GlobeMap {
  const object = play.objects.w;
  if (!object || object.type !== "GeometryCollection") throw new Error("the play file has no shapes");
  const features = feature(play, object).features as Shape[];
  // an arc two shapes share is a border, an arc only one shape uses is a coast (the prototype's two meshes)
  const borders = mesh(play, object, (a, b) => a !== b);
  const coast = mesh(play, object, (a, b) => a === b);
  const lineCaps = (m: MultiLineString) => m.coordinates.map((line) => capOf({ type: "LineString", coordinates: line }, line));
  return {
    features,
    borders,
    coast,
    caps: {
      // a shape bigger than a hemisphere (a ring the wrong way round) is never left out: its inside is not in its cap
      features: features.map((f) => (geoArea(f) > 2 * Math.PI ? ALWAYS : capOf(f.geometry, f.geometry.type === "Polygon" ? f.geometry.coordinates.flat() : f.geometry.coordinates.flat(2)))),
      borders: lineCaps(borders),
      coast: lineCaps(coast),
    },
  };
}

/**
 * Draws one frame of the globe. The canvas's own pixel size against the view's CSS size gives the device pixel
 * ratio, so the drawing is sharp on any screen. Labels are drawn when given (null draws the map without names).
 * Returns how many names were drawn.
 */
export function draw(ctx: CanvasRenderingContext2D, map: GlobeMap, view: View, palette: Palette, labels: Label[] | null): number {
  const s = view.size, half = s / 2, r = radiusOf(view);
  const ratio = ctx.canvas.width / s;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const projection = projectionFor(view);
  const clipped = geoPath(projection, ctx);
  // Speed, with the same picture: what is wholly on the far side is left out before d3 projects and clips it away,
  // and what is wholly on the near side skips d3's clipping stage, which would pass it through unchanged. Only what
  // crosses the rim is clipped. (d3 rotates, clips, then resamples and projects: the same points come out.)
  const unclipped = geoPath(projectionFor(view).preclip((stream) => stream), ctx);
  const [fx, fy, fz] = unit([view.lon, view.lat]);
  const facing = (cap: Cap) => cap.x * fx + cap.y * fy + cap.z * fz;
  const pathFor = (cap: Cap) => {
    const d = facing(cap);
    return d < cap.near ? null : d >= cap.whole ? unclipped : clipped;
  };
  const lines = (m: MultiLineString, caps: Cap[]) => {
    const whole: Position[][] = [], part: Position[][] = [];
    m.coordinates.forEach((line, i) => { const p = pathFor(caps[i]); if (p === unclipped) whole.push(line); else if (p) part.push(line); });
    unclipped({ type: "MultiLineString", coordinates: whole });
    clipped({ type: "MultiLineString", coordinates: part });
  };
  ctx.clearRect(0, 0, s, s);
  ctx.save();
  // everything inside the disc, or inside the canvas less 2 px once zoomed past it; never a negative radius, which a
  // canvas refuses, for a globe laid out a few pixels across before the page settles
  ctx.beginPath();
  ctx.arc(half, half, Math.max(0, Math.min(r, half - 2)), 0, 2 * Math.PI);
  ctx.clip();
  ctx.fillStyle = palette.sea;
  ctx.fillRect(0, 0, s, s);
  map.features.forEach((f, i) => {
    const path = pathFor(map.caps.features[i]);
    if (!path) return;
    ctx.beginPath();
    path(f);
    ctx.fillStyle = colourFor(palette, f.properties.c, f.properties.d);
    ctx.fill();
  });
  ctx.beginPath();
  lines(map.coast, map.caps.coast);
  ctx.strokeStyle = mix(palette.border, palette.sea, 0.5);
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.beginPath();
  lines(map.borders, map.caps.borders);
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 0.8;
  ctx.stroke();
  let names = 0;
  if (labels) {
    // under the shading, so the names look printed on the ball
    ctx.save();
    names = drawLabels(ctx, labels, view, palette).length;
    ctx.restore();
  }
  if (view.zoom === 1) {
    // a soft light from the upper left and a shadow at the rim, so the disc reads as a ball
    const g = ctx.createRadialGradient(s * 0.38, s * 0.34, r * 0.2, half, half, r);
    g.addColorStop(0, palette.shine);
    g.addColorStop(0.7, "rgba(0,0,0,0)");
    g.addColorStop(1, palette.shadow);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  }
  ctx.restore();
  if (view.zoom === 1) {
    ctx.beginPath();
    ctx.arc(half, half, r, 0, 2 * Math.PI);
    ctx.strokeStyle = mix(palette.ink, palette.paper, 0.4);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  return names;
}
