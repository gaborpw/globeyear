// Cliopatria (Seshat Global History Databank, CC BY 4.0): polities of the world from 3400 BC to AD 2024, one row per polity and run of years.
// This file loads the pinned GeoJSON, refuses a malformed row (naming the row and the field, never the content), and answers "who holds what in year Y".
// Rows are counted from 0, as the file's `features` array is, so `row 12` is `features[12]`.
//
// What the rows mean here (decisions written up in docs/older-eras-proposal.md):
// - A POLITY row with a plain name is land a polity holds in every year from FromYear to ToYear, both included.
// - A POLITY row with a bracketed name and Components, such as `(Holy Roman Empire)` or `(Warring States China)`, is a composite: the union of
//   its members' shapes. It adds no land of its own, so it is never drawn; its members are.
// - A RELATION row is a composite too (the two sides' shapes together) and is never drawn. Only `(X subject to Y)` changes the map: X is drawn
//   ruled by Y, so it takes the dependent tint of Y's colour. `nominally subject to`, alliances and personal unions set no ruler, as the modern
//   table gives none to puppet and satellite states.
// - Overlaps between plain polities are left to the compiler, whose rule is that the smaller shape keeps the land.
// - Years: Cliopatria counts a year 0 but never ends a row at -1 or starts one at 0, so its years -1 and 0 are always the same world.
//   Globeyear has no year 0: its 1 BC (-1) is read from that world, and every other year is read as it is. The loader refuses a row that would
//   split -1 from 0.
import type { FeatureCollection, MultiPolygon } from "geojson";
import type { Snapshot } from "./snapshots.ts";

export type ClioRow = {
  /** The index of the row in the file's `features`. */
  row: number;
  name: string;
  from: number;
  to: number;
  type: "POLITY" | "RELATION";
  /** A bracketed POLITY name with Components: a union of member polities, never drawn. */
  composite: boolean;
  /** The source's own area in km2 (EPSG:6933). */
  area: number;
  geometry: MultiPolygon;
};

export type Relation = { kind: "subject" | "nominal" | "alliance" | "union"; a: string; b: string };

/** One polity's land in one year: its name, who rules it (a polity name, or null), the source's area, the row it comes from, and the shape. */
export type Holding = { name: string; ruler: string | null; area: number; row: number; geometry: MultiPolygon };

const FORMS: Array<[Relation["kind"], RegExp]> = [
  ["nominal", /^\((.+) nominally subject to (.+)\)$/],
  ["subject", /^\((.+) subject to (.+)\)$/],
  ["alliance", /^\(Alliance between (.+) and (.+)\)$/],
  ["union", /^\(Personal union of (.+) with (.+)\)$/],
];

/** The kind and the two sides of a relation's name (for `subject`, `a` is ruled by `b`), or null when the name is no known form. */
export function parseRelation(name: string): Relation | null {
  for (const [kind, re] of FORMS) {
    const m = re.exec(name);
    if (m && m[1].trim() === m[1] && m[2].trim() === m[2] && m[1] !== "" && m[2] !== "") return { kind, a: m[1], b: m[2] };
  }
  return null;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Checks a geometry and returns it as a MultiPolygon, or says what is wrong without repeating any coordinate. */
function geometryOf(g: unknown): MultiPolygon | string {
  if (!isObject(g)) return "is missing";
  const polygons = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : undefined;
  if (polygons === undefined) return "is not a Polygon or MultiPolygon";
  if (!Array.isArray(polygons) || polygons.length === 0) return "has no polygons";
  for (const polygon of polygons) {
    if (!Array.isArray(polygon) || polygon.length === 0) return "has a polygon with no rings";
    for (const ring of polygon) {
      if (!Array.isArray(ring) || ring.length < 4) return "has a ring of fewer than four points";
      for (const p of ring) {
        if (!Array.isArray(p) || p.length < 2 || typeof p[0] !== "number" || typeof p[1] !== "number" || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return "has a point that is not two numbers";
        if (p[0] < -180 || p[0] > 180 || p[1] < -90 || p[1] > 90) return "has a point outside -180..180, -90..90";
      }
      const a = ring[0], b = ring[ring.length - 1];
      if (a[0] !== b[0] || a[1] !== b[1]) return "has a ring that is not closed";
    }
  }
  return { type: "MultiPolygon", coordinates: (g.type === "Polygon" ? [g.coordinates] : g.coordinates) as MultiPolygon["coordinates"] };
}

/** Loads the parsed Cliopatria GeoJSON. Throws `cliopatria row N: <Field> ...` (or `rows N and M: ...`) for the first problem found. */
export function loadCliopatria(json: unknown): ClioRow[] {
  if (!isObject(json) || json.type !== "FeatureCollection" || !Array.isArray(json.features)) throw new Error("cliopatria: not a GeoJSON FeatureCollection");
  if (json.features.length === 0) throw new Error("cliopatria: no rows");
  const rows = json.features.map((f: unknown, row: number): ClioRow => {
    const bad = (field: string, what: string) => new Error(`cliopatria row ${row}: ${field} ${what}`);
    const p = isObject(f) && isObject(f.properties) ? f.properties : undefined;
    if (p === undefined) throw bad("properties", "are missing");
    const name = p.Name;
    if (typeof name !== "string" || name.trim() === "") throw bad("Name", "is missing or blank");
    if (name !== name.trim()) throw bad("Name", "has spaces at an end");
    for (const field of ["FromYear", "ToYear"] as const) if (!Number.isInteger(p[field])) throw bad(field, "is not a whole number");
    const from = p.FromYear as number, to = p.ToYear as number;
    if (to < from) throw bad("ToYear", "is before FromYear");
    if (from === 0) throw bad("FromYear", "is 0, which would split Cliopatria's year 0 from 1 BC");
    if (to === -1) throw bad("ToYear", "is -1, which would split Cliopatria's year 0 from 1 BC");
    const type = p.Type;
    if (type !== "POLITY" && type !== "RELATION") throw bad("Type", "is neither POLITY nor RELATION");
    const area = p.Area;
    if (typeof area !== "number" || !Number.isFinite(area) || area <= 0) throw bad("Area", "is not a positive number");
    if (type === "RELATION" && parseRelation(name) === null) throw bad("Name", "is not a known relation form");
    const components = p.Components;
    if (typeof components !== "string") throw bad("Components", "is not text");
    const bracketed = name.startsWith("(") && name.endsWith(")");
    if (bracketed !== (components !== "")) throw bad("Components", bracketed ? "is empty for a bracketed Name" : "is set for a Name without brackets");
    const geometry = geometryOf(isObject(f) ? f.geometry : undefined);
    if (typeof geometry === "string") throw bad("geometry", geometry);
    return { row, name, from, to, type, composite: type === "POLITY" && bracketed, area, geometry };
  });
  // One name, one row a year: two rows giving the same Name in overlapping years would make the holder of a year depend on file order.
  const byName = new Map<string, ClioRow[]>();
  for (const r of rows) byName.set(r.name, [...(byName.get(r.name) ?? []), r]);
  for (const list of byName.values()) {
    const sorted = [...list].sort((a, b) => a.from - b.from || a.row - b.row);
    for (let i = 1; i < sorted.length; i++) {
      const [a, b] = [sorted[i - 1], sorted[i]];
      if (b.from <= a.to) throw new Error(`cliopatria rows ${Math.min(a.row, b.row)} and ${Math.max(a.row, b.row)}: the same Name in overlapping years`);
    }
  }
  // One ruler at a time: two 'subject to' relations naming one subject and different rulers in overlapping years would make the ruler depend on file order.
  const subjects = rows.flatMap(r => {
    const rel = r.type === "RELATION" ? parseRelation(r.name) : null;
    return rel?.kind === "subject" ? [{ r, rel }] : [];
  });
  for (let i = 0; i < subjects.length; i++) {
    for (let j = i + 1; j < subjects.length; j++) {
      const [x, y] = [subjects[i], subjects[j]];
      if (x.rel.a === y.rel.a && x.rel.b !== y.rel.b && x.r.from <= y.r.to && y.r.from <= x.r.to) {
        throw new Error(`cliopatria rows ${x.r.row} and ${y.r.row}: one polity is subject to two rulers in overlapping years`);
      }
    }
  }
  return rows;
}

/** The plain polities that hold land in `year` (Globeyear's count: no year 0), each with its ruler, largest source area first (then by row). */
export function holdingsIn(rows: ClioRow[], year: number): Holding[] {
  if (!Number.isInteger(year)) throw new Error(`year ${year} is not a whole number`);
  if (year === 0) throw new Error("there is no year 0");
  const live = (r: ClioRow) => r.from <= year && year <= r.to;
  const rulers = new Map<string, string>();
  for (const r of rows) {
    if (r.type !== "RELATION" || !live(r)) continue;
    const rel = parseRelation(r.name);
    if (rel?.kind === "subject") rulers.set(rel.a, rel.b);
  }
  return rows
    .filter(r => r.type === "POLITY" && !r.composite && live(r))
    .map(r => ({ name: r.name, ruler: rulers.get(r.name) ?? null, area: r.area, row: r.row, geometry: r.geometry }))
    .sort((a, b) => b.area - a.area || a.row - b.row);
}

/** The world of `year` as a snapshot, the input src/compile-snapshots.ts compiles. Cliopatria grades no border, so every feature is graded 1 (approximate). */
export function toSnapshot(rows: ClioRow[], year: number): Snapshot {
  return { year, features: holdingsIn(rows, year).map(h => ({ name: h.name, ruler: h.ruler, precision: 1, geometry: h.geometry })) };
}

/**
 * The snapshot with `land` (Natural Earth's countries, public domain) added as unnamed land, which the compiler draws in the neutral colour.
 * Cliopatria draws only polities, so without it the land nobody holds would be sea. The base is one group far larger than any polity, so the
 * compiler's rule that the smaller shape keeps shared land gives every polity its own land over it. Features that are not areas are skipped.
 */
export function withLandBase(snapshot: Snapshot, land: FeatureCollection): Snapshot {
  const base = land.features.flatMap(f => {
    const g = f.geometry;
    if (g?.type === "Polygon") return [{ type: "MultiPolygon" as const, coordinates: [g.coordinates] }];
    if (g?.type === "MultiPolygon") return [g];
    return [];
  });
  return { year: snapshot.year, features: [...snapshot.features, ...base.map(geometry => ({ name: null, ruler: null, precision: 1 as const, geometry }))] };
}
