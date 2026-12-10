// Country names on the globe, set like a printed globe: the prototype's label code (~/Globeyear/prototype/index.html,
// LABEL to chord), typed, with its rules and numbers unchanged, plus one rule of Peter's (scaledFont) and, after
// review, a light halo (nameColours in palette.ts), a place kept only inside the shape as d3 draws it, a size that
// only rounds up to the floor no longer taken as fitting, and a full name too wide at the rim trying its short form.
// After Peter's report of 4 December 2026 (names vanishing on zooming in, and changing size and moving a lot between
// zooms) names are calmer: they grow with the square root of the zoom, in a few set sizes, keep their place, turn and
// size until a change is clearly worth it, and a name already shown keeps its room against a slightly bigger neighbour.
// After his report of 5 December 2026 (small countries' names too small to read beside a big China) the smallest type
// is bigger, 8 px, and 9 px on a desktop's big globe (floorOf); a small name with no room at that size gives way.
//
// labelsFor works out everything costly once per map: each name's texts and their widths, and up to three places
// inside its land with how much room each has. drawLabels runs every frame and only projects, multiplies and compares:
// near side only, biggest country first, no two names overlapping, a name fading near the rim, never past readable.
import { geoArea, geoContains } from "d3-geo";
import type { Polygon, Position } from "geojson";
import { nameColours } from "../../game/palette";
import type { Palette } from "../../game/palette";
import type { Shape } from "./draw";
import { projectionFor, radiusOf, rimOf, unit, wrap } from "./view";
import type { View } from "./view";

/** How names are set on the globe, in screen pixels unless it says otherwise. The prototype's LABEL, value for value. */
export const LABEL = {
  family: 'Georgia, "Iowan Old Style", "Times New Roman", serif',
  floor: [8, 8.5], // the smallest type, capitals and italic (italic needs a little more to read); every country may have it.
  // It was 7 and 7.5 until Peter's report of 5 December 2026: small countries' names (Nepal, Bhutan, Laos) were hard
  // to read beside a 22 px China, most of all on a desktop's big globe, where most names sat at the floor
  large: [9, 9.5], // the smallest type on a globe bigger than REFERENCE_RADIUS at 1x (a desktop's), with room for it: floorOf
  max: 22, // the biggest type, for the biggest countries
  perArea: 0.25, // type size as a share of the country's size on screen (the square root of its area): big countries get big names
  overflow: 4, // a name that can't fit inside its land may run past the coast or a border, in the smallest type, up to
  // 4 times the land's width: at 2.5 most countries of 20,000 to 100,000 km2 still waited for 3x or 4x
  spacing: 0.12, // letter-spacing of the capitals, in ems, as on a printed globe
  leading: 1.1, // line height of a name set on two lines, in ems
  halo: [0.22, 3], // stroke width of the halo, 0.22 em up to 3 px: at small sizes a full 3 px fills the gaps and reads as a box
  gap: 3, // the least space between two names
  fade: [0.85, 1], // a name fades as its far corner goes from 85% of the disc's radius to the rim, and goes past it
  faint: 0.6, // the faintest a name is drawn: at the rim, still readable. Until Peter's phone test of 9 December 2026 it
  // faded to nothing there, and a name near the rim (PEOPLE'S REPUBLIC OF CHINA) was drawn too faint to read
  tag: 0.8, // a colony's "(Br.)" line is set at 80% of its name's size, never under the italic floor
  rows: 16, // parallels across each shape where places for its name are looked for
  margin: 1.25, // the centroid keeps the name unless another place lets it be 25% bigger
  spread: 15, // a big shape's extra places for its name are at least 15 degrees of arc from each other
  switchAt: 0.15, // the name moves to another place only when that one is 15% of the radius further from the rim
  thin: 0.6, // a shape whose level name reaches under 60% of the size its area wants is tried turned
  long: 2.5, // and is turned only where the land is at least 2.5 times longer than wide: Chile, not the Congo
  turns: [22.5, 45, 67.5, 90, 112.5, 135, 157.5], // directions tried for a turned name, degrees anticlockwise from east
  // Calmer names on zooming (Peter, 4 December 2026):
  sizes: [8, 8.5, 9, 9.5, 10.5, 12, 14, 16, 19, 22], // the only sizes a name is set at, each 5% to 20% above the last
  grow: 0.5, // what a name's area asks for grows with the zoom to this power: twice as big at 4x, not four times
  hold: 1.08, // a name moves up to the next size only once it could be 8% bigger than that size, so it can't flicker
  stay: 1.25, // a name keeps its place and its turn unless another lets it be 25% bigger
  keep: 3, // a name shown last frame keeps its room against any name not shown, unless that country is 3 times bigger
  spares: 32, // a big shape also keeps up to 32 spare places, at least 5 degrees apart (a third of spread), for when
  // zooming in has carried all its usual places off the screen while much of its land is still on it; a spare need
  // only hold the name at a tenth of the first place's size, as the name is set close up
} as const;

/**
 * Peter's decision, 2 December 2026: names follow the globe's size on screen. At this radius or more the sizes are
 * the prototype's own (about 9 to 22 px, never past 22); on a smaller globe, a phone's, a name shrinks in proportion
 * to the radius, but never below SHRINK_FLOOR, so the biggest names crowd the map less. A name that then has no room
 * waits for the player to zoom in, as before.
 *
 * 277 px is the prototype's globe radius in Playwright's "Desktop Chrome" viewport (1280 by 720 CSS pixels), measured
 * in the running prototype on 2 December 2026: its layout gave a 566 px canvas, and its radius is half that less 6 px.
 * For comparison the same layout gives 312 px at 1440 by 790 and 196 px on a Pixel 7 (412 by 839). The site's globe
 * fills its box (view.ts, MARGIN), so on a Pixel 7 its radius is about 196 px too, and names are set at about 71% of
 * the prototype's size; a desktop globe is far bigger than 277 px and sets them at the prototype's own sizes.
 */
export const REFERENCE_RADIUS = 277;

/** The least size the shrink takes a name to, in px. A size the prototype itself sets under this is left as it is. */
export const SHRINK_FLOOR = 9;

/**
 * A name's size on a globe of radius r: the prototype's size, shrunk in proportion below the reference radius. drawLabels
 * passes the globe's radius at 1x, the disc's size on the screen, so zooming in does not undo the shrink: before
 * 4 December 2026 it passed the zoomed radius, and on a phone names then grew with the square of the zoom up to 1.4x.
 */
export function scaledFont(font: number, r: number, reference: number = REFERENCE_RADIUS): number {
  if (font <= SHRINK_FLOOR || r >= reference) return font;
  return Math.max(SHRINK_FLOOR, (font * r) / reference);
}

/**
 * The smallest type a name is set at on a globe whose radius at 1x is `disc`: LABEL.floor, or LABEL.large on a globe
 * bigger than `reference` (a desktop's), where there is room for it (Peter, 5 December 2026). Capitals, or italic for a
 * dependency's name. With `reference` null, the prototype's sizes at any radius, it is always LABEL.floor.
 */
export function floorOf(dependent: boolean, disc: number, reference: number | null = REFERENCE_RADIUS): number {
  const [caps, italic] = reference !== null && disc > reference ? LABEL.large : LABEL.floor;
  return dependent ? italic : caps;
}

/**
 * Printed globes' short forms for a ruler, in the colony's tag; a ruler not listed is printed in full. Occupied land adds
 * "occ." after its occupier's ("Germany (Allied occ.)", "Norway (Ger. occ.)"); the Allied Powers rule only occupied land.
 * The keys are the names the reveal gives a ruler (its name on that day, polityNameAt in the data build's src/names.ts),
 * not polity ids: the ids russian-empire and ussr are named Russia and Soviet Union, and france's rows from 1940 to
 * 1942 name it Vichy France, which a colony's tag may then carry. The second group is the rulers and occupiers of the 1880 to 1944 rows (docs/1880-1944-plan.md,
 * section 7), and the ones those years may still bring; a ruler a later row adds that is not here is printed in full.
 */
export const RULER_TAG: ReadonlyMap<string, string> = new Map([
  ["United Kingdom", "Br."], ["France", "Fr."], ["Portugal", "Port."], ["Spain", "Sp."], ["Netherlands", "Neth."],
  ["Belgium", "Belg."], ["Italy", "It."], ["United States", "U.S."], ["Australia", "Austr."], ["New Zealand", "N.Z."],
  ["Denmark", "Den."], ["South Africa", "S. Afr."], ["Japan", "Jap."], ["Norway", "Nor."], ["Soviet Union", "U.S.S.R."],
  ["Germany", "Ger."], ["Allied Powers", "Allied"],
  // 1880 to 1944
  ["Ottoman Empire", "Ott."], ["Russia", "Russ."], ["Austria-Hungary", "Aus.-Hung."], ["Vichy France", "Fr."],
  ["Nationalist Spain", "Sp."], ["Egypt", "Eg."], ["Bulgaria", "Bulg."], ["Romania", "Rom."], ["Hungary", "Hung."],
  ["Greece", "Gr."], ["Serbia", "Serb."], ["Montenegro", "Mont."], ["Yugoslavia", "Yugo."],
  ["Kingdom of Serbs, Croats and Slovenes", "S.C.S."], ["Finland", "Fin."], ["Turkey", "Turk."],
  ["Union of South Africa", "S. Afr."], ["Republic of China", "Chin."],
]);

/** The only words a long name may be shortened by, and only when the full name can't fit at that zoom. */
export const SHORT: ReadonlyMap<string, string> = new Map([
  ["Democratic", "Dem."], ["Republic", "Rep."], ["Federation", "Fed."], ["Federal", "Fed."], ["Territory", "Terr."],
  ["Islands", "Is."], ["Saint", "St."], ["and", "&"],
]);

/** A map's names, one per shape of its play file and in the same order; null for unclaimed land. `occupied` marks land whose ruler is an occupier. */
export type Names = ReadonlyArray<{ readonly name: string | null; readonly ruler: string | null; readonly occupied?: boolean }>;

/** The width of a text set at 1 px, that is in ems: italic for a territory's name and tag, upright capitals otherwise. */
export type Measure = (text: string, italic: boolean) => number;

type Vec3 = [number, number, number];
/** One line of a name: its text, its width in ems and, for spaced capitals, where each letter starts. */
type Row = { line: string; width: number; offs: number[] | null };
/** A name set on one, two or three lines; w1 and h1 are its width and height in ems. */
export type Layout = { rows: Row[]; w1: number; h1: number };
/** A name as printed (in capitals for a country) and its layouts. */
export type Variant = { text: string; layouts: Layout[] };
/** A place turned along the land: where it is, a point a little further along it (to read the direction from), its room. */
export type Turned = { lonlat: [number, number]; vec: Vec3; ahead: [number, number]; room: number; tall: number };
/** A level place inside the land: room is the width a centred name has there, tall twice the nearer edge above or below, in radians. */
export type Place = { lonlat: [number, number]; vec: Vec3; room: number; tall: number; turn: Turned | null };

/** Everything about one shape's name that does not change while the globe turns, plus what it remembers between frames. */
export type Label = {
  /** The shape's index in the play file and in the names. */
  index: number;
  feature: Shape;
  dependent: boolean;
  /** Occupied land: its tag is tried whenever its name is set, not only when the tag fits inside the land. */
  occupied: boolean;
  /** The square root of the shape's area, in radians: how big the country is. */
  size: number;
  /** The full name, then the short form when it has one. */
  variants: Variant[];
  anchors: Place[];
  /** More places, used only when none of the anchors can show the name clear of the rim. Placed.place counts on from the anchors into these. */
  spares: Place[];
  /** The biggest the name can be inside its land anywhere, per pixel of globe radius. */
  biggest: number;
  /** A colony's "(Br.)" line, or occupied land's "(Allied occ.)", and its width in ems; null for a country. */
  tag: { text: string; w1: number } | null;
  /** The place used last frame, so the name stays put while dragging. */
  last: number;
  /** The angle a turned name read at last frame, so it never flips end over end. */
  angle: number | null;
  /** Whether the name was drawn last frame, and how: its size and whether it was turned. */
  shown: boolean;
  step: number;
  turned: boolean;
};

/** The rectangle a name takes on screen, turned with it (cos and sin of its angle), and the upright box around it. */
type Box = { x: number; y: number; hw: number; hh: number; c: number; n: number; aabb: [number, number, number, number] };

/** A name as drawn this frame: which shape, which text, where, how big, how turned and how faded. */
export type Placed = {
  index: number;
  text: string;
  /** Which of the label's places it sits on: an anchor, or past the anchors, a spare. */
  place: number;
  turned: boolean;
  tagged: boolean;
  x: number;
  y: number;
  /** Degrees, clockwise on screen as canvas rotate() turns. */
  angle: number;
  font: number;
  alpha: number;
  box: Box;
};

const RAD = Math.PI / 180;
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const haloOf = (font: number) => Math.min(LABEL.halo[1], LABEL.halo[0] * font);
const fontOf = (dependent: boolean, px: number) => (dependent ? "italic " : "") + px + "px " + LABEL.family;

/** Text measured on a canvas in the labels' own typeface, at 100 px for precision. Browser only. */
export function canvasMeasure(): Measure {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) throw new Error("this browser has no canvas 2D context");
  return (text, italic) => {
    ctx.font = fontOf(italic, 100);
    return ctx.measureText(text).width / 100;
  };
}

/**
 * Every named shape's label, worked out once per map: its texts, its places, and how much room each place has.
 * Unclaimed land and shapes with no name get none. Larger countries come first, so they are placed first and win any
 * overlap. A dependency is a shape with a ruler.
 */
export function labelsFor(features: readonly Shape[], names: Names, measure: Measure = canvasMeasure()): Label[] {
  const letters = new Map<string, number>();   // each capital's width, measured once
  const capital = (ch: string) => {
    let w = letters.get(ch);
    if (w === undefined) letters.set(ch, (w = measure(ch, false)));
    return w;
  };
  const labels: Label[] = [];
  features.forEach((f, i) => {
    const n = names[i], g = f.geometry;
    if (!n || !n.name || !g) return;
    const parts = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    let area = 0, largest: Position[][] | null = null, most = -1;
    for (const rings of parts) {
      const a = geoArea({ type: "Polygon", coordinates: rings });
      area += a;
      if (a > most) { most = a; largest = rings; }
    }
    if (!largest) return;
    const dependent = n.ruler != null;
    const short = n.name.split(" ").map((w) => SHORT.get(w) ?? w).join(" ");
    const variants = [variantOf(n.name, dependent, measure, capital)];
    if (short !== n.name) variants.push(variantOf(short, dependent, measure, capital));
    const { anchors, spares } = anchorsFor(largest, variants[0].layouts, LABEL.perArea * Math.sqrt(area));
    if (!anchors.length) return;   // no inside place with any room: the name is never drawn
    const biggest = Math.max(...anchors.flatMap((a) => [a, a.turn].filter((p) => p !== null).flatMap((p) => variants.map((v) => fitOf(p, v.layouts)))));
    const tag = n.ruler != null ? tagFor(n.ruler, n.occupied === true, measure) : null;
    labels.push({ index: i, feature: f, dependent, occupied: n.occupied === true && n.ruler != null, size: Math.sqrt(area), variants, anchors, spares, biggest, tag, last: 0, angle: null, shown: false, step: 0, turned: false });
  });
  return labels.sort((a, b) => b.size - a.size);
}

/** A colony's second line, "(Br.)", or occupied land's, "(Allied occ.)", and its width in ems of tag type. */
function tagFor(ruler: string, occupied: boolean, measure: Measure) {
  const text = "(" + (RULER_TAG.get(ruler) ?? ruler) + (occupied ? " occ." : "") + ")";
  return { text, w1: measure(text, true) };
}

/**
 * A name set on one line, and also on two or three when it is long ("People's Republic of China"), as a printed map
 * stacks them. A country's name is in spaced capitals, measured letter by letter as it is drawn; a territory's is in
 * italic, in its own case.
 */
function variantOf(name: string, dependent: boolean, measure: Measure, capital: (ch: string) => number): Variant {
  const text = dependent ? name : name.toUpperCase(), sp = dependent ? 0 : LABEL.spacing, words = text.split(" ");
  const options = [[text]];
  if (text.length >= 12 && words.length >= 2) options.push(balance(words, 2));
  if (text.length >= 20 && words.length >= 3) options.push(balance(words, 3));
  const layouts = options.map((lines): Layout => {
    const rows = lines.map((line): Row => {
      if (!sp) return { line, width: measure(line, true), offs: null };
      const offs: number[] = [];
      let x = 0;
      for (const ch of line) {
        offs.push(x);
        x += capital(ch) + sp;
      }
      return { line, width: x - sp, offs };
    });
    return { rows, w1: Math.max(...rows.map((row) => row.width)), h1: 0.8 + LABEL.leading * (lines.length - 1) };
  });
  return { text, layouts };
}

/** The most even way to set words on k lines: the one whose longest line is shortest. */
function balance(words: string[], k: number): string[] {
  if (k === 1) return [words.join(" ")];
  let best: string[] | null = null;
  for (let i = 1; i <= words.length - k + 1; i++) {
    const lines = [words.slice(0, i).join(" "), ...balance(words.slice(i), k - 1)];
    if (!best || Math.max(...lines.map((s) => s.length)) < Math.max(...best.map((s) => s.length))) best = lines;
  }
  return best ?? [words.join(" ")];
}

/** How big a name can be at a place, per pixel of globe radius: the best of its line layouts. */
const fitOf = (g: { room: number; tall: number }, layouts: Layout[]) => Math.max(...layouts.map((lay) => Math.min(g.room / lay.w1, g.tall / lay.h1)));

/** A part's edges flattened (see flatten). */
type Flat = { x0: number; y0: number; y1: number; w: number; segs: Float64Array; column: (x: number) => number[] };
/** A place found on the flat map, u being longitude east of the part's western edge, before it becomes a Place. */
type Spot = { u: number; lat: number; vec: Vec3; room: number; tall: number; score: number; turn?: TurnSpot };
type TurnSpot = { u: number; lat: number; theta: number; room: number; tall: number; wide: number };

/**
 * Up to three places for a name. The first is the centroid of the largest part, unless another inside place lets
 * the name be clearly bigger (Britain's centroid sits at its narrow waist). A big shape gets up to two more, well
 * apart, so its name stays on the side facing the player, and up to LABEL.spares spare places closer together, for a
 * close zoom that shows only part of it. want is the size the shape's area asks for, per pixel of globe radius.
 */
function anchorsFor(rings: Position[][], layouts: Layout[], want: number): { anchors: Place[]; spares: Place[] } {
  const none = { anchors: [], spares: [] };
  const flat = flatten(rings);
  if (!flat) return none;
  // The scan treats each edge as straight in longitude and latitude, but d3 draws it as a great circle, which bows
  // towards the pole: on a long edge far from the equator the two part ways (a box from 15 W to 15 E along 60 N is
  // drawn through 60.86 N at 0 E). So a place is kept only where the part, as drawn, really holds it. The test is
  // costly, so it is made only for a place about to be chosen (and remembered), not for every place found.
  const part: Polygon = { type: "Polygon", coordinates: rings };
  const inside = (u: number, lat: number) => geoContains(part, [wrap(flat.x0 + u), lat]);
  const checked = new Map<Spot, boolean>();
  const holds = (s: Spot) => {
    let ok = checked.get(s);
    if (ok === undefined) checked.set(s, (ok = inside(s.u, s.lat)));
    return ok;
  };
  const spots = spotsIn(flat), c = centroidOf(flat);
  const found = c && centred(flat, c[0], c[1]);   // null when the centroid is not on the land (a crescent)
  const home = found && holds(found) ? found : null;
  if (home) spots.push(home);
  if (!spots.length) return none;
  for (const s of spots) s.score = fitOf(s, layouts);
  // a thin shape (or a long name) is also tried turned along the land, kept only where turning clearly helps
  if (Math.max(...spots.map((s) => s.score)) < LABEL.thin * want) {
    const step = Math.ceil(spots.length / 8);
    spots.forEach((s, k) => {
      if (k % step !== 0 && s !== home) return;
      const t = turnAt(flat, s, layouts), turned = t ? fitOf(t, layouts) : 0;
      if (t && turned > 1.3 * s.score && t.room >= LABEL.long * t.wide && inside(t.u, t.lat)) { s.turn = t; s.score = turned; }
    });
  }
  spots.sort((a, b) => b.score - a.score);
  const top = spots.find(holds);   // the best place that the part as drawn holds
  if (!top) return none;
  const chosen = [home && top.score <= LABEL.margin * home.score ? home : top], far = Math.cos(LABEL.spread * RAD);
  // another place must hold the name at about a third of the size of the first, or of what the area asks for, whichever
  // is less: it is only used when the first is near the rim or out of view, where a smaller name beats none
  const pool = spots.filter((s) => s.score >= 0.35 * Math.min(chosen[0].score, want));
  const near = (s: Spot) => Math.max(...chosen.map((o) => dot(o.vec, s.vec)));
  // each extra place is the one farthest from those already chosen, so they reach the ends; then the spares, the same
  // way but allowed closer together
  const pick = (pool: Spot[], most: number, apart: number) => {
    while (chosen.length < most) {
      let next: Spot | null = null, closest = apart;
      for (const s of pool) { if (checked.get(s) === false) continue; const d = near(s); if (d <= closest) { closest = d; next = s; } }
      if (!next) break;
      if (!holds(next)) continue;   // not on the part as drawn: look again without it
      chosen.push(next);
    }
  };
  pick(pool, 3, far);
  const main = chosen.length;
  // a name set turned along a thin shape keeps to turned places
  const spare = spots.filter((s) => s.score >= 0.1 * Math.min(chosen[0].score, want) && (!chosen[0].turn || s.turn));
  pick(spare, main + LABEL.spares, Math.cos((LABEL.spread / 3) * RAD));
  const at = (u: number, lat: number): [number, number] => [wrap(flat.x0 + u), lat];
  const placeOf = (s: Spot): Place => {
    const t = s.turn;
    return {
      lonlat: at(s.u, s.lat), vec: s.vec, room: s.room, tall: s.tall,
      turn: t ? {
        lonlat: at(t.u, t.lat), vec: unit(at(t.u, t.lat)),
        ahead: at(t.u + (0.5 * Math.cos(t.theta * RAD)) / Math.cos(t.lat * RAD), t.lat + 0.5 * Math.sin(t.theta * RAD)),
        room: t.room, tall: t.tall,
      } : null,
    };
  };
  return { anchors: chosen.slice(0, main).map(placeOf), spares: chosen.slice(main).map(placeOf) };
}

/**
 * A part's edges as flat [u, lat, u, lat] runs in degrees, u being longitude east of the part's western edge, so a
 * part across the date line is one piece. null for a part around a pole, which has no western edge.
 */
function flatten(rings: Position[][]): Flat | null {
  // walk the outer ring with each step's longitude change kept under 180 degrees: its span is then the part's span
  const outer = rings[0];
  if (!outer || outer.length < 2) return null;
  let lon = outer[0][0], x0 = lon, x1 = lon, y0 = outer[0][1], y1 = y0;
  for (let k = 1; k < outer.length; k++) {
    lon += wrap(outer[k][0] - outer[k - 1][0]);
    x0 = Math.min(x0, lon); x1 = Math.max(x1, lon); y0 = Math.min(y0, outer[k][1]); y1 = Math.max(y1, outer[k][1]);
  }
  if (Math.abs(lon - outer[0][0]) > 180) return null;   // the ring went once round the globe: it holds a pole
  const w = x1 - x0;
  const u = (l: number) => { const d = (((l - x0) % 360) + 360) % 360; return d > w + 1e-6 ? d - 360 : d; };   // a hair west of x0 stays just below 0
  const segs = new Float64Array(4 * rings.reduce((n, ring) => n + ring.length - 1, 0));
  let i = 0;
  for (const ring of rings) {
    let pu = u(ring[0][0]);
    for (let k = 1; k < ring.length; k++, i += 4) {
      const nu = u(ring[k][0]);
      segs[i] = pu; segs[i + 1] = ring[k - 1][1]; segs[i + 2] = nu; segs[i + 3] = ring[k][1];
      pu = nu;
    }
  }
  // edges sorted into narrow columns of longitude, so a straight-up look only reads the edges in its column
  const n = Math.max(1, Math.min(512, Math.ceil(segs.length / 32))), bw = w / n || 1;
  const cols = Array.from({ length: n }, (): number[] => []);
  const colOf = (x: number) => Math.min(n - 1, Math.max(0, Math.floor(x / bw)));
  for (let k = 0; k < segs.length; k += 4) {
    for (let b = colOf(Math.min(segs[k], segs[k + 2])); b <= colOf(Math.max(segs[k], segs[k + 2])); b++) cols[b].push(k);
  }
  return { x0: wrap(x0), y0, y1, w, segs, column: (x) => cols[colOf(x)] };
}

/**
 * The part's centroid by area, as [u, lat]: worked out on an equal-area (sinusoidal) map centred on the part. It is
 * far cheaper than d3's spherical centroid and lands within half a degree of it for all but the biggest shapes
 * (Russia: 6 degrees).
 */
function centroidOf(flat: Flat): [number, number] | null {
  const { segs } = flat, mid = flat.w / 2;
  let a = 0, cx = 0, cy = 0;
  for (let k = 0; k < segs.length; k += 4) {
    const x1 = (segs[k] - mid) * Math.cos(segs[k + 1] * RAD), y1 = segs[k + 1];
    const x2 = (segs[k + 2] - mid) * Math.cos(segs[k + 3] * RAD), y2 = segs[k + 3];
    const cross = x1 * y2 - x2 * y1;
    a += cross; cx += (x1 + x2) * cross; cy += (y1 + y2) * cross;
  }
  if (!a) return null;
  const lat = cy / (3 * a);
  return [mid + cx / (3 * a) / Math.cos(lat * RAD), lat];
}

/**
 * Places across the shape: on each of LABEL.rows parallels, the middle of every stretch of land, and on a stretch
 * wider than LABEL.spread evenly spaced points along it too, so a big shape has places near both ends.
 */
function spotsIn(flat: Flat): Spot[] {
  const out: Spot[] = [];
  for (let j = 0; j < LABEL.rows; j++) {
    const lat = flat.y0 + ((j + 0.5) / LABEL.rows) * (flat.y1 - flat.y0), xs = crossings(flat.segs, lat), c = Math.cos(lat * RAD);
    for (let k = 0; k + 1 < xs.length; k += 2) {   // in, out, in, out: every pair is one stretch of land
      const ua = xs[k], ub = xs[k + 1], arc = (ub - ua) * c, at = [0.5];
      if (arc > LABEL.spread) {
        const m = Math.ceil(arc / LABEL.spread) + 1;
        for (let i = 0; i < m; i++) if (2 * i + 1 !== m) at.push((i + 0.5) / m);
      }
      for (const f of at) {
        const s = spotIn(flat, ua + f * (ub - ua), lat, ua, ub);
        if (s) out.push(s);
      }
    }
  }
  return out;
}

/** The middle of the stretch of land through a point, or null when the point is not on the land. */
function centred(flat: Flat, u: number, lat: number): Spot | null {
  const xs = crossings(flat.segs, lat);
  for (let k = 0; k + 1 < xs.length; k += 2) if (xs[k] <= u && u <= xs[k + 1]) return spotIn(flat, (xs[k] + xs[k + 1]) / 2, lat, xs[k], xs[k + 1]);
  return null;
}

/**
 * A level place at u on the stretch from ua to ub: room is the width a centred name has there, tall twice the nearer
 * edge above or below; both in radians.
 */
function spotIn(flat: Flat, u: number, lat: number, ua: number, ub: number): Spot | null {
  const { segs } = flat;
  let below = -Infinity, above = Infinity;   // the nearest edges straight down and up, in degrees of latitude
  for (const k of flat.column(u)) {
    const au = segs[k], bu = segs[k + 2];
    if (au > u === bu > u) continue;
    const y = segs[k + 1] + ((u - au) / (bu - au)) * (segs[k + 3] - segs[k + 1]) - lat;
    if (y < 0) below = Math.max(below, y);
    else above = Math.min(above, y);
  }
  if (below === -Infinity || above === Infinity) return null;
  return {
    u, lat, vec: unit([wrap(flat.x0 + u), lat]), score: 0,
    room: 2 * Math.min(u - ua, ub - u) * Math.cos(lat * RAD) * RAD,
    tall: 2 * Math.min(-below, above) * RAD,
  };
}

/**
 * The best turned place through a level one: for each direction, the land's length along it (the name is moved to
 * the middle of that line), the room across it for a centred name (tall), and the land's whole width across it (wide).
 */
function turnAt(flat: Flat, s: Spot, layouts: Layout[]): TurnSpot | null {
  let best: TurnSpot | null = null;
  for (const theta of LABEL.turns) {
    const along = chord(flat.segs, s.u, s.lat, theta);
    if (!along) continue;
    const m = (along[0] + along[1]) / 2;
    const u = s.u + (m * Math.cos(theta * RAD)) / Math.cos(s.lat * RAD), lat = s.lat + m * Math.sin(theta * RAD);
    const across = chord(flat.segs, u, lat, theta + 90);
    if (!across) continue;
    const t = { u, lat, theta, room: (along[1] - along[0]) * RAD, tall: 2 * Math.min(-across[0], across[1]) * RAD, wide: (across[1] - across[0]) * RAD };
    if (!best || fitOf(t, layouts) > fitOf(best, layouts)) best = t;
  }
  return best;
}

/** Where the part's edges cross a parallel, west to east. */
function crossings(segs: Float64Array, lat: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < segs.length; k += 4) {
    const ay = segs[k + 1], by = segs[k + 3];
    if (ay > lat !== by > lat) out.push(segs[k] + ((lat - ay) / (by - ay)) * (segs[k + 2] - segs[k]));
  }
  return out.sort((a, b) => a - b);
}

/**
 * The nearest edge behind and ahead of a point along a direction (degrees anticlockwise from east), as distances in
 * degrees of arc on a flat map local to the point. null when no edge lies on one side, which only happens to a point
 * outside the shape.
 */
function chord(segs: Float64Array, u0: number, lat0: number, theta: number): [number, number] | null {
  const c = Math.cos(lat0 * RAD), dx = Math.cos(theta * RAD), dy = Math.sin(theta * RAD);
  let lo = -Infinity, hi = Infinity;
  for (let k = 0; k < segs.length; k += 4) {
    const ax = (segs[k] - u0) * c, ay = segs[k + 1] - lat0, bx = (segs[k + 2] - u0) * c, by = segs[k + 3] - lat0;
    const sa = dx * ay - dy * ax, sb = dx * by - dy * bx;   // which side of the line each end of the edge is on
    if (sa > 0 === sb > 0) continue;
    const t = (ax * by - ay * bx) / (sb - sa);   // how far along the line it crosses this edge
    if (t < 0) lo = Math.max(lo, t);
    else hi = Math.min(hi, t);
  }
  return lo > -Infinity && hi < Infinity ? [lo, hi] : null;
}

/** One way a place could carry the name at this zoom. */
type Option = { g: Place | Turned; vi: number; lay: Layout; font: number; spill: number; rank: number; turned: boolean };
/** An option set at a size on screen: where, how turned, whether its tag fits, its box, and how far it reaches. */
type Setting = Option & { i: number; x: number; y: number; angle: number; tagged: boolean; box: Box; far: number };

/** The biggest of the set sizes (LABEL.sizes) not over px; 0 when px is under the smallest. */
export function sizeAt(px: number): number {
  let out = 0;
  for (const size of LABEL.sizes) if (size <= px + 1e-9) out = size;
  return out;
}

/**
 * The set size for a name that could be px, when it was shown at `was` last frame (0 when it wasn't): sizeAt, except
 * that it moves up from `was` only once px is clearly past the next size (LABEL.hold), so a zoom wavering at a
 * threshold can't make the name flicker between two sizes. It never goes over px, so the name still fits.
 */
export function heldSize(px: number, was: number): number {
  const size = sizeAt(px);
  if (was > 0 && was < size) {
    const next = LABEL.sizes.find((v) => v > was) ?? was;
    if (px < next * LABEL.hold) return was;
  }
  return size;
}

/**
 * Names on the near side, biggest country first, each frame. A small country's name is small and may run past its
 * coast or a border, as on a printed globe; a name is skipped only when it would run into one already set, or be
 * absurdly bigger than its land. Everything slow was worked out in labelsFor, so a frame only projects, multiplies and
 * compares. Each label remembers whether it was drawn, where, how turned and at what size, so the next frame keeps them.
 *
 * Zooming in only spreads names apart (every point moves away from the disc's middle by the zoom's factor, and names
 * grow more slowly than that), so a name drawn last frame comes first and keeps its room: a neighbour that only now
 * has room, because the zoom freed it, gives way to it unless that neighbour's country is LABEL.keep times bigger.
 * Without that, the neighbour took the name's room and the name vanished on zooming in (Peter, 4 December 2026).
 *
 * `reference` is the radius at which names are set at the prototype's own sizes (scaledFont); null sets them at the
 * prototype's sizes at any radius, as the prototype did.
 */
export function drawLabels(ctx: CanvasRenderingContext2D, labels: Label[], view: View, palette: Palette, reference: number | null = REFERENCE_RADIUS): Placed[] {
  const projection = projectionFor(view), r = radiusOf(view), half = view.size / 2, rim = rimOf(view);
  const middle = projection.invert?.([half, half]);
  if (!middle) return [];
  const facing = unit(middle);
  // the globe's radius at 1x, the disc's size on the screen, which the shrink follows; and the radius a name's area is
  // measured at, which grows with the square root of the zoom (LABEL.grow), more slowly than the land does
  const disc = r / view.zoom, grown = disc * view.zoom ** LABEL.grow;
  // the cosine of the angle from the view's middle to the edge of what is seen: a spare place beyond it is not tried
  const edge = Math.cos(Math.asin(Math.min(1, rim / r)));
  const placed: Box[] = [], out: Placed[] = [];
  const reach = ({ aabb: b }: Box) => Math.hypot(Math.max(Math.abs(b[0] - half), Math.abs(b[2] - half)), Math.max(Math.abs(b[1] - half), Math.abs(b[3] - half))) / rim;
  // how far a name is from the rim: 1 clear of the fade, falling to 0 at the rim; one at 0 or less is not drawn
  const fade = (b: Box) => Math.min(1, (LABEL.fade[1] - reach(b)) / (LABEL.fade[1] - LABEL.fade[0]));
  // how opaque a name is drawn: in full clear of the fade, down to LABEL.faint at the rim, never fainter
  const opacity = (b: Box) => LABEL.faint + (1 - LABEL.faint) * fade(b);
  const free = (box: Box) => !placed.some((b) => overlaps(box, b));
  const sized = (font: number) => (reference === null ? font : scaledFont(font, disc, reference));
  // the names drawn last frame first, by size, a shown name counting LABEL.keep times its size; the rest by size after
  const order = labels.map((l) => ({ l, weight: l.size * (l.shown ? LABEL.keep : 1) })).sort((p, q) => q.weight - p.weight);
  // first every name's ways to be set this frame, best first; then they are placed in order
  const plans: Array<{ l: Label; tries: Array<Setting | null>; reserve: Setting | null; was: number }> = [];
  for (const { l } of order) {
    const was = l.shown ? l.step : 0, wasTurned = l.turned;
    l.shown = false;
    const floor = floorOf(l.dependent, disc, reference);
    if (LABEL.overflow * l.biggest * r < floor) continue;   // too small on screen for any name at this zoom
    const want = Math.min(LABEL.max, Math.max(floor, LABEL.perArea * l.size * grown));   // what its area asks for, never under the floor
    // one way of setting the name at place i, at its own size or the one given: where it lands on screen, its turn,
    // whether its colony tag fits, and its box; null when it would lie wholly past the rim
    const at = (o: Option, i: number, font?: number): Setting | null => {
      const p = projection(o.g.lonlat);
      const ahead = o.turned ? projection((o.g as Turned).ahead) : null;
      if (!p || (o.turned && !ahead)) return null;
      const [x, y] = p;
      const size = font ?? o.font;
      const angle = ahead ? upright(l, x, y, ahead) : 0;
      // a colony's tag only at the name's own size, where it fits inside the land at a readable size; occupied land's
      // at any size (shrunk near the rim too), at least at the italic floor, running past the land's edge if it must,
      // as an overflowing name does: an occupation can't be read off the map any other way (Peter, 3 December 2026).
      // Either gives way when it runs into another name.
      // A colony's tag needs its name at SHRINK_FLOOR or more: names grow more slowly than they did, so the tag is set
      // at the italic floor under a 9 px name rather than waiting for a 9.5 px one (Peter, 4 December 2026)
      const k = tagScale(size);
      const tagged = l.tag != null && (l.occupied || (font == null && size >= SHRINK_FLOOR
        && size <= r * o.spill * Math.min(o.g.room / Math.max(o.lay.w1, k * l.tag.w1), o.g.tall / (o.lay.h1 + LABEL.leading * k))));
      const s: Setting = { g: o.g, vi: o.vi, lay: o.lay, spill: o.spill, rank: o.rank, turned: o.turned, i, font: size, x, y, angle, tagged, box: null as unknown as Box, far: 0 };
      s.box = boxOf(l, s, false);
      s.far = reach(s.box);
      return fade(s.box) > 0 ? s : null;
    };
    const ways: Setting[] = [], spare: Setting[] = [];
    const consider = (a: Place, i: number) => {
      const options = optionsAt(l, a, want, r, facing, floor, sized, was), first = options[0];
      if (!first) return;
      // the place's best option that shows, set the way the first is (level or turned): inside the land before running
      // over it, the full form before the short one. A full name that lies wholly past the rim even at the floor size
      // gives way to its short form, which is narrower, and the place is given up only when no form shows. The other
      // way (turned for a level name, level for a turned one) is kept as a spare, for when this one runs into a name
      const shown = (turned: boolean) => {
        for (const o of options) {
          if (o.turned !== turned) continue;
          // near the rim a big name shrinks smoothly, a set size at a time, rather than running off the edge (a big
          // country seen close up); only at the smallest size does it fade
          let s = at(o, i);
          if ((!s || s.far > LABEL.fade[0]) && o.font > floor) {   // the biggest set size that stays clear of the fade
            let best = at(o, i, floor);
            for (let k = LABEL.sizes.length - 1; k >= 0; k--) {
              const size = LABEL.sizes[k];
              if (size >= o.font || size <= floor) continue;
              const t = at(o, i, size);
              if (t && t.far <= LABEL.fade[0]) { best = t; break; }
            }
            s = best || s;
          }
          if (s) return s;
        }
        return null;
      };
      const main = shown(first.turned);
      if (!main) return;
      ways.push(main);
      const other = shown(!first.turned);
      if (other) spare.push(other);
    };
    l.anchors.forEach(consider);
    // the spare places only when zoomed in past the canvas's edge and no usual place shows the name clear of the rim
    // (part of a big country in view), or to keep the name where it was. At 1x the whole near side is in view and the
    // usual places serve; spares there would only make a name hop along the rim while the globe turns
    const n = l.anchors.length, partial = rim < r && !ways.some((s) => s.far <= LABEL.fade[0]);
    if (partial) l.spares.forEach((a, k) => { if (dot(a.vec, facing) > edge) consider(a, n + k); });
    else if (was && l.last >= n && l.spares[l.last - n]) consider(l.spares[l.last - n], l.last);
    if (!ways.length) continue;
    // a place that takes the name inside its land, level and in full, beats one that needs it to run over, turned or
    // shortened, unless it is in the fade; among equals, the place farthest from the rim. But the place used last frame keeps the name unless
    // another is clearly better, so a small drag or a zoom never makes it jump. One that wasn't drawn keeps its place
    // against another of the same rank unless that one is clearly further from the rim (LABEL.switchAt). One that was
    // drawn keeps its place and its turn unless another place or turn lets it be clearly bigger (LABEL.stay: near the
    // rim a name shrinks, so this is also how it moves away from the rim), or lets a name that ran over its land's
    // edge lie inside it at no smaller size, or it has reached the fade and another place is clearly further in. Zooming
    // in carries every place outwards, so with the first rule alone a name hopped to a place nearer the middle at
    // every few steps (Peter, 4 December 2026).
    const fading = (s: Setting) => (s.far > LABEL.fade[0] ? 1 : 0);   // a name clear of the rim beats a fading one
    // on a part of a country, the place nearest the middle of the view comes first, whatever its rank: zooming in
    // carries it outwards least, so the name stays there longest
    ways.sort((p, q) => fading(p) - fading(q) || (partial ? p.far - q.far : p.rank - q.rank || p.far - q.far));
    const best = ways[0];
    const kept = was ? [...ways, ...spare].find((s) => s.i === l.last && s.turned === wasTurned) : ways.find((s) => s.i === l.last && s.rank === best.rank);
    const inward = (k: Setting) => k.far >= best.far + LABEL.switchAt;
    const better = (k: Setting) => best.font >= LABEL.stay * k.font || (k.spill > 1 && best.spill === 1 && best.font >= k.font) || (k.far > LABEL.fade[0] && inward(k));
    if (kept && (was ? !better(kept) : !inward(kept))) ways.unshift(kept);
    ways.push(...spare);
    // a name that was drawn holds its room: where it was, at the size it was, wherever this zoom carries it. Growing or
    // moving it may not take room another drawn name holds, so a bigger neighbour that grows doesn't push a name out
    const reserve = was && kept ? (kept.font > was ? at(kept, kept.i, was) : kept) : null;
    // if that collides, the smaller name doesn't give up at once: it tries the floor size, then its other places, then
    // the spares, each at its own size and then the floor
    const tries: Array<Setting | null> = [];
    for (const s of ways) {
      tries.push(s);
      if (s === ways[0] && reserve && reserve !== s) tries.push(reserve);
      if (s.font > floor) tries.push(at(s, s.i, floor));
    }
    plans.push({ l, tries, reserve, was });
  }
  const held = new Map<Label, Box>();   // the room of each drawn name not placed yet
  for (const { l, reserve } of plans) if (reserve) held.set(l, reserve.box);
  for (const { l, tries, reserve, was } of plans) {
    held.delete(l);
    const taken = (box: Box) => { for (const b of held.values()) if (overlaps(box, b)) return true; return false; };
    for (const s of tries) {   // one place only: the first that is free wins
      if (!s) continue;
      const ok = (box: Box) => free(box) && (!was || s === reserve || !taken(box));
      const tagBox = s.tagged ? boxOf(l, s, true) : null;
      const box = tagBox && fade(tagBox) > 0 && ok(tagBox) ? tagBox : ok(s.box) ? s.box : null;   // the name wins over its tag
      if (!box) continue;
      placed.push(box);
      l.last = s.i;
      l.shown = true;
      l.step = s.font;
      l.turned = s.turned;
      if (s.angle) l.angle = s.angle;
      const alpha = opacity(box), tagged = box === tagBox;
      setName(ctx, l, s, tagged, alpha, palette);
      out.push({ index: l.index, text: l.variants[s.vi].text, place: s.i, turned: s.turned, tagged, x: s.x, y: s.y, angle: s.angle, font: s.font, alpha, box });
      break;
    }
  }
  return out;
}

/**
 * Every way one place could carry the name at this zoom, best first: inside its land (level, turned, then the short
 * form level and turned), at the biggest size allowed; then the same four running over the coast or a border, in the
 * smallest type only, since running over is what a small country's small name does. The size inside the land is
 * chosen as the prototype chooses it, then shrunk for a small globe (sized, Peter's rule), then taken down to a set size.
 */
function optionsAt(l: Label, a: Place, want: number, r: number, facing: Vec3, floor: number, sized: (font: number) => number, was: number): Option[] {
  const out: Option[] = [];
  let rank = 0;
  for (const spill of [1, LABEL.overflow]) {
    for (let vi = 0; vi < l.variants.length; vi++) {
      for (const g of [a, a.turn]) {
        rank++;
        if (!g || dot(g.vec, facing) <= 0) continue;   // on the far side of the globe
        let lay: Layout | null = null, font = 0;
        if (spill > 1) {   // running over: the narrowest layout that is allowed, so a long name stacks rather than sprawls
          for (const option of l.variants[vi].layouts) {
            if (r * spill * Math.min(g.room / option.w1, g.tall / option.h1) >= floor && (!lay || option.w1 < lay.w1)) { lay = option; font = floor; }
          }
        } else {   // fewest lines, unless more lines let the name be clearly bigger
          for (const option of l.variants[vi].layouts) {
            const f = Math.min(want, r * Math.min(g.room / option.w1, g.tall / option.h1));
            if (f > font + 0.5) { lay = option; font = f; }
          }
          // set at one of the set sizes, the one it was at while that still fits (heldSize); a name whose own fit is
          // under the floor does not fit inside its land: it is left to the running-over options, as there
          const fit = sized(font);
          font = heldSize(fit, was);
          if (fit < floor) lay = null;
        }
        if (lay && font >= floor) out.push({ g, vi, lay, font, spill, rank, turned: g !== a });
      }
    }
  }
  return out;
}

/**
 * The screen angle of a turned name, in degrees: never upside down, so its letters' feet point down or to the right
 * (-135 to 45). Near that cut it keeps the way it read last frame, so a small drag can't flip it end over end.
 */
function upright(l: Label, x: number, y: number, ahead: [number, number]): number {
  let a = Math.atan2(ahead[1] - y, ahead[0] - x) / RAD;
  a = ((((a + 135) % 360) + 360) % 360) - 135;
  if (a > 45) a -= 180;
  const other = a > -45 ? a - 180 : a + 180;
  if (l.angle != null && other > -155 && other <= 65 && Math.abs(other - l.angle) < Math.abs(a - l.angle)) a = other;
  return a;
}

/** The tag's size as a share of its name's: LABEL.tag, raised so the tag is never under the italic floor. */
const tagScale = (font: number) => Math.max(LABEL.tag, LABEL.floor[1] / font);

/**
 * The rectangle a name takes on screen, turned with it, with its halo and half the gap kept between names; aabb is
 * the upright box around it, for the fade and a quick first overlap test.
 */
function boxOf(l: Label, s: Setting, tagged: boolean): Box {
  const k = tagScale(s.font);
  const w = (tagged && l.tag ? Math.max(s.lay.w1, k * l.tag.w1) : s.lay.w1) * s.font;
  const h = (s.lay.h1 + (tagged ? LABEL.leading * k : 0)) * s.font;
  const halo = haloOf(s.font), hw = (w + halo + LABEL.gap) / 2, hh = (h + halo + LABEL.gap) / 2;
  const c = Math.cos(s.angle * RAD), n = Math.sin(s.angle * RAD);
  const ex = hw * Math.abs(c) + hh * Math.abs(n), ey = hw * Math.abs(n) + hh * Math.abs(c);
  return { x: s.x, y: s.y, hw, hh, c, n, aabb: [s.x - ex, s.y - ey, s.x + ex, s.y + ey] };
}

/**
 * Whether two names' rectangles overlap. Turned ones are tested as turned rectangles (separating axes), since the
 * upright box round a slanted name is far bigger than the name and would hide its neighbours (Norway beside Sweden).
 */
function overlaps(p: Box, q: Box): boolean {
  const a = p.aabb, b = q.aabb;
  if (a[0] >= b[2] || b[0] >= a[2] || a[1] >= b[3] || b[1] >= a[3]) return false;
  if (!p.n && !q.n) return true;   // both level: their boxes are their rectangles
  const dx = q.x - p.x, dy = q.y - p.y;
  for (const [c, n] of [[p.c, p.n], [-p.n, p.c], [q.c, q.n], [-q.n, q.c]]) {   // each rectangle's two sides
    const half = (o: Box) => o.hw * Math.abs(o.c * c + o.n * n) + o.hh * Math.abs(o.c * n - o.n * c);
    if (Math.abs(dx * c + dy * n) >= half(p) + half(q)) return false;
  }
  return true;
}

/**
 * One name, centred on its place: ink letters inside a thin halo, a pale tint of the land underneath (nameColours), and
 * a colony's ruler under it.
 */
function setName(ctx: CanvasRenderingContext2D, l: Label, s: Setting, tagged: boolean, alpha: number, palette: Palette): void {
  const colours = nameColours(palette, l.feature.properties.c, l.feature.properties.d, l.dependent), { lay, font } = s;
  const n = lay.rows.length, t = font * tagScale(font);
  const lift = tagged ? LABEL.leading * t * 0.6 : 0;   // the name moves up so name and tag together sit centred
  const last = -lift + font * (0.35 + (LABEL.leading * (n - 1)) / 2);
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(s.angle * RAD);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colours.ink;   // a territory's name a touch lighter than a country's
  ctx.strokeStyle = colours.halo;
  ctx.lineWidth = haloOf(font);
  ctx.lineJoin = "round";
  // all the halos first, then all the letters, so no halo covers a letter next to it
  for (const pass of ["strokeText", "fillText"] as const) {
    ctx.font = fontOf(l.dependent, font);
    lay.rows.forEach((row, i) => {
      const base = -lift + font * (0.35 + LABEL.leading * (i - (n - 1) / 2));   // 0.35 em: half a capital's height, so the line sits centred
      if (!row.offs) {
        ctx.textAlign = "center";
        ctx[pass](row.line, 0, base);
        return;
      }
      // letter by letter, so the spacing doesn't depend on the browser supporting canvas letter-spacing
      ctx.textAlign = "left";
      const offs = row.offs;
      [...row.line].forEach((ch, k) => { if (ch !== " ") ctx[pass](ch, (offs[k] - row.width / 2) * font, base); });
    });
    if (tagged && l.tag) {
      ctx.font = fontOf(true, t);
      ctx.textAlign = "center";
      ctx[pass](l.tag.text, 0, last + LABEL.leading * t);
    }
  }
  ctx.restore();
}
