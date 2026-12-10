// Small maps and a fake canvas for the globe's tests (palette, draw, pick, labels), and colour measures.
//
// Rings are written as d3-geo wants a shape's outer ring: clockwise on a map with north up, so the shape is the small
// side of the ring. Each test checks that its shapes come out small, so a ring written the wrong way round fails
// loudly instead of turning into the whole sphere minus a square.
import type { Feature, MultiPolygon, Position } from "geojson";
import type { Measure } from "../src/components/globe/labels";
import type { PlayFile, Shape } from "../src/components/globe/draw";

/** The outer ring of the box from (x0, y0) to (x1, y1), in degrees, clockwise. */
export function box(x0: number, y0: number, x1: number, y1: number): Position[] {
  return [
    [x0, y0],
    [x0, y1],
    [x1, y1],
    [x1, y0],
    [x0, y0],
  ];
}

/** A shape as the play file's features are: one or more parts, a colour c and the dependency flag d. */
export function shape(parts: Position[][], c: number, d: 0 | 1 = 0): Shape {
  const geometry: MultiPolygon = { type: "MultiPolygon", coordinates: parts.map((ring) => [ring]) };
  return { type: "Feature", properties: { c, d }, geometry } as Feature<MultiPolygon, { c: number; d: number }>;
}

/**
 * A play file holding these shapes: TopoJSON with one object, `w`, and no quantisation, so the arcs are plain
 * degrees. Each ring is its own arc, so no two shapes share a border (every edge is coast).
 */
export function playFileOf(shapes: Array<{ parts: Position[][]; c: number; d?: 0 | 1 }>): PlayFile {
  const arcs: Position[][] = [];
  const geometries = shapes.map((s) => ({
    type: "MultiPolygon" as const,
    arcs: s.parts.map((ring) => {
      arcs.push(ring);
      return [[arcs.length - 1]];
    }),
    properties: { c: s.c, d: s.d ?? 0 },
  }));
  return { type: "Topology", objects: { w: { type: "GeometryCollection", geometries } }, arcs } as PlayFile;
}

/**
 * Text measured by a fixed rule, so label tests do not depend on fonts: every character of the spaced capitals is
 * 0.7 of the type size wide, every italic character 0.5.
 */
export const fixedMeasure: Measure = (text, italic) => [...text].length * (italic ? 0.5 : 0.7);

/** One fillText call as the fake canvas saw it, in canvas pixels. */
export type TextCall = {
  text: string;
  /** Where the text's own origin landed on the canvas. */
  x: number;
  y: number;
  /** The translation in force: where the name it belongs to is centred. */
  originX: number;
  originY: number;
  /** The rotation in force, in degrees, clockwise on screen as canvas rotate() is. */
  angle: number;
  font: string;
  alpha: number;
  /** The fill style the letters were drawn in. */
  style: unknown;
};

/** One strokeText call, a name's halo: its text, the stroke style and its width. */
export type HaloCall = { text: string; style: unknown; width: number };

/** One fill() or fillRect() call: the style it filled with and the area it covered, in canvas pixels. */
export type FillCall = { style: unknown; area: number };
/** One stroke() call: the style and the length of the lines it stroked, in canvas pixels. */
export type StrokeCall = { style: unknown; length: number };

type Matrix = [number, number, number, number, number, number];
type Styles = { fillStyle: unknown; strokeStyle: unknown; globalAlpha: number; font: string; lineWidth: number; textAlign: string; lineJoin: string };

/**
 * A stand-in for a canvas 2D context that draws nothing and records what it was asked to draw: every fillText with its
 * place, turn, font, alpha and fill style, every strokeText (a name's halo) with its style, every fill with the area
 * of its path, and every setTransform. It keeps the transform (translate, rotate, scale, setTransform) and the styles
 * through save() and restore() as a real context does.
 */
export function recordingContext(width: number, height = width) {
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  let styles: Styles = { fillStyle: "#000", strokeStyle: "#000", globalAlpha: 1, font: "10px serif", lineWidth: 1, textAlign: "start", lineJoin: "miter" };
  const stack: Array<{ m: Matrix; styles: Styles }> = [];
  let rings: Array<Array<[number, number]>> = [];
  const texts: TextCall[] = [];
  const halos: HaloCall[] = [];
  const fills: FillCall[] = [];
  const strokes: StrokeCall[] = [];
  const transforms: Matrix[] = [];
  /** Every gradient made, with its colour stops as [offset, colour]. */
  const gradients: Array<{ stops: Array<[number, string]> }> = [];
  /** Every point of every path, as "x,y" to 6 places, in the order drawn. */
  const points: string[] = [];
  const apply = (x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const multiply = (a: number, b: number, c: number, d: number, e: number, f: number) => {
    m = [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]];
  };
  const shoelace = (ring: Array<[number, number]>) => {
    let a = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x1, y1] = ring[i];
      const [x2, y2] = ring[(i + 1) % ring.length];
      a += x1 * y2 - x2 * y1;
    }
    return a / 2;
  };
  const ctx = {
    canvas: { width, height },
    get fillStyle() { return styles.fillStyle; },
    set fillStyle(v: unknown) { styles.fillStyle = v; },
    get strokeStyle() { return styles.strokeStyle; },
    set strokeStyle(v: unknown) { styles.strokeStyle = v; },
    get globalAlpha() { return styles.globalAlpha; },
    set globalAlpha(v: number) { styles.globalAlpha = v; },
    get font() { return styles.font; },
    set font(v: string) { styles.font = v; },
    get lineWidth() { return styles.lineWidth; },
    set lineWidth(v: number) { styles.lineWidth = v; },
    get textAlign() { return styles.textAlign; },
    set textAlign(v: string) { styles.textAlign = v; },
    get lineJoin() { return styles.lineJoin; },
    set lineJoin(v: string) { styles.lineJoin = v; },
    save() { stack.push({ m: [...m] as Matrix, styles: { ...styles } }); },
    restore() { const top = stack.pop(); if (top) ({ m, styles } = top); },
    setTransform(a: number, b: number, c: number, d: number, e: number, f: number) { m = [a, b, c, d, e, f]; transforms.push([...m] as Matrix); },
    translate(x: number, y: number) { multiply(1, 0, 0, 1, x, y); },
    rotate(r: number) { multiply(Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0); },
    scale(x: number, y: number) { multiply(x, 0, 0, y, 0, 0); },
    clearRect() {},
    beginPath() { rings = []; },
    moveTo(x: number, y: number) { rings.push([apply(x, y)]); points.push(`M${x.toFixed(6)},${y.toFixed(6)}`); },
    lineTo(x: number, y: number) { if (!rings.length) rings.push([]); rings[rings.length - 1].push(apply(x, y)); points.push(`${x.toFixed(6)},${y.toFixed(6)}`); },
    closePath() {},
    arc(x: number, y: number, r: number) {
      // as a browser's canvas does
      if (r < 0) throw new Error(`Failed to execute 'arc' on 'CanvasRenderingContext2D': The radius provided (${r}) is negative.`);
      const ring: Array<[number, number]> = [];
      for (let i = 0; i < 64; i++) ring.push(apply(x + r * Math.cos((i / 64) * 2 * Math.PI), y + r * Math.sin((i / 64) * 2 * Math.PI)));
      rings.push(ring);
    },
    clip() {},
    fill() { fills.push({ style: styles.fillStyle, area: Math.abs(rings.reduce((sum, ring) => sum + shoelace(ring), 0)) }); },
    fillRect(_x: number, _y: number, w: number, h: number) { fills.push({ style: styles.fillStyle, area: Math.abs(w * h * (m[0] * m[3] - m[1] * m[2])) }); },
    stroke() {
      let length = 0;
      for (const ring of rings) for (let i = 1; i < ring.length; i++) length += Math.hypot(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]);
      strokes.push({ style: styles.strokeStyle, length });
    },
    strokeText(text: string) { halos.push({ text, style: styles.strokeStyle, width: styles.lineWidth }); },
    fillText(text: string, x: number, y: number) {
      const [px, py] = apply(x, y);
      texts.push({ text, x: px, y: py, originX: m[4], originY: m[5], angle: (Math.atan2(m[1], m[0]) * 180) / Math.PI, font: styles.font, alpha: styles.globalAlpha, style: styles.fillStyle });
    },
    measureText(text: string) { return { width: text.length * 7 }; },
    createRadialGradient() {
      const gradient = { stops: [] as Array<[number, string]>, addColorStop(offset: number, colour: string) { gradient.stops.push([offset, colour]); } };
      gradients.push(gradient);
      return gradient;
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, halos, fills, strokes, transforms, points, gradients };
}

/** The names drawn, one per place a name was centred on: its texts joined in the order they were drawn. */
export function drawnNames(texts: TextCall[]): Array<{ text: string; x: number; y: number; angle: number; alpha: number; calls: TextCall[] }> {
  const groups = new Map<string, TextCall[]>();
  for (const t of texts) {
    const key = `${t.originX.toFixed(3)},${t.originY.toFixed(3)}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  return [...groups.values()].map((calls) => ({ text: calls.map((c) => c.text).join(""), x: calls[0].originX, y: calls[0].originY, angle: calls[0].angle, alpha: calls[0].alpha, calls }));
}

/** WCAG 2 relative luminance of a #rrggbb colour. */
export function luminance(hex: string): number {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG 2 contrast ratio of two #rrggbb colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * How far apart two #rrggbb colours look: the distance between them in CIE L*a*b* (CIE76, D65 white). About 2 is the
 * least difference most people see side by side; the land colours of the light palette are at least 16 apart.
 */
export function colourDistance(a: string, b: string): number {
  const lab = (hex: string) => {
    const lin = (i: number) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    const [r, g, b] = [lin(1), lin(3), lin(5)];
    const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}
