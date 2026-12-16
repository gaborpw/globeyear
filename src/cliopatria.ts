// Cliopatria (Seshat Global History Databank, CC BY 4.0): polities of the world from 3400 BC to AD 2024, one row per polity and run of years.
// This file loads the pinned GeoJSON, refuses a malformed row (naming the row and the field, never the content), and answers "who holds what in year Y".
// Rows are counted from 0, as the file's `features` array is, so `row 12` is `features[12]`.
//
// What the rows mean here (decisions written up in docs/older-eras-proposal.md):
// - A POLITY row with a plain name is land a polity holds in every year from FromYear to ToYear, both included.
// - A POLITY row with a bracketed name and Components, such as `(Holy Roman Empire)` or `(Warring States China)`, is a composite: the union of
//   its members' shapes. It adds no land of its own, so it is never drawn; its members are.
// - A RELATION row is a composite too (the two sides' shapes together) and is never drawn. Only `(X subject to Y)` changes the map: X is drawn
//   ruled by Y, so it takes the dependent tint of Y's colour, in the years Y holds land (see relationRulers). `nominally subject to`, alliances and
//   personal unions set no ruler, as the modern table gives none to puppet and satellite states.
// - Overlaps between plain polities are left to the compiler, whose rule is that the smaller shape keeps the land.
// - Years: Cliopatria counts a year 0 but never ends a row at -1 or starts one at 0, so its years -1 and 0 are always the same world.
//   Globeyear has no year 0: its 1 BC (-1) is read from that world, and every other year is read as it is. The loader refuses a row that would
//   split -1 from 0.
import type { FeatureCollection, MultiPolygon } from "geojson";
import { z } from "zod";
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
  /** The member names of a composite or relation (its `Components`, split at `;`), in file order; empty for a plain polity. */
  components: string[];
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
    const members = components === "" ? [] : components.split(";").map(c => c.trim());
    if (members.some(m => m === "")) throw bad("Components", "has an empty member");
    return { row, name, from, to, type, composite: type === "POLITY" && bracketed, components: members, area, geometry };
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

// The corrections table, data/cliopatria-corrections.json (Peter's decision of 15 December 2026). Names are on the globe and in the clues, so a name the source
// puts on land before the state existed misleads the player: Cliopatria calls Alexander's conquests "Ptolemaic Kingdom" from 331 BC. One row per source row:
// - `row`, `name`, `from`, `to`: the source row, and the name and years it must have. The loader refuses any other, so a new Cliopatria release whose rows moved,
//   or which fixed the name itself, stops the build instead of renaming the wrong land.
// - `corrected`: the name it gets. Only names are corrected: the shape, years and area stay the source's. Two rows of one name are one polity's land, which the
//   compiler merges, so their years must be the same wherever they overlap: a clue reads a name's years from its rows, one run after another.
// - `note` says why, and `sources` are two or more https pages the dates rest on.

export type Correction = { row: number; name: string; from: number; to: number; corrected: string; note: string; sources: string[] };

const correctionShape = z.strictObject({
  row: z.number(),
  name: z.string(),
  from: z.number(),
  to: z.number(),
  corrected: z.string(),
  note: z.string(),
  sources: z.array(z.string()),
});

/** The rows with the names data/cliopatria-corrections.json corrects. Throws `cliopatria-corrections row N: ...` (rows counted from 0) for the first problem found. */
export function correctNames(rows: ClioRow[], json: unknown): ClioRow[] {
  if (!Array.isArray(json)) throw new Error("cliopatria-corrections: expected a list of rows");
  const corrected = new Map<number, string>();
  json.forEach((raw: unknown, i) => {
    const bad = (what: string) => new Error(`cliopatria-corrections row ${i}: ${what}`);
    const parsed = correctionShape.safeParse(raw);
    if (!parsed.success) throw bad(`is not { row, name, from, to, corrected, note, sources }: ${parsed.error.issues[0]?.path.join(".") || "shape"}`);
    const c = parsed.data;
    const row = rows.find(r => r.row === c.row);
    if (row === undefined) throw bad(`Cliopatria has no row ${c.row}`);
    if (row.name !== c.name || row.from !== c.from || row.to !== c.to) throw bad(`Cliopatria's row ${c.row} is ${row.name}, ${row.from} to ${row.to}, not ${c.name}, ${c.from} to ${c.to}`);
    if (row.type !== "POLITY" || row.composite) throw bad(`Cliopatria's row ${c.row} is not a plain polity`);
    if (corrected.has(c.row)) throw bad(`corrects row ${c.row} twice`);
    if (c.corrected === "" || c.corrected !== c.corrected.trim() || c.corrected === c.name || c.corrected.startsWith("(")) throw bad("corrected is not a new plain name");
    if (c.note.trim() === "") throw bad("note is blank");
    if (new Set(c.sources).size < 2 || !c.sources.every(s => /^https:\/\/[^\s]+$/.test(s))) throw bad("sources are not two or more different https pages");
    corrected.set(c.row, c.corrected);
  });
  const out = rows.map(r => (corrected.has(r.row) ? { ...r, name: corrected.get(r.row)! } : r));
  json.forEach((c: Correction, i) => {
    const other = out.find(r => r.name === c.corrected && r.row !== c.row && r.from <= c.to && c.from <= r.to && (r.from !== c.from || r.to !== c.to));
    if (other) throw new Error(`cliopatria-corrections row ${i}: ${c.corrected} is also row ${other.row}, ${other.from} to ${other.to}: years that overlap ${c.from} to ${c.to} but differ`);
  });
  return out;
}

/** The plain polities that hold land in `year` (Globeyear's count: no year 0), each with its ruler, largest source area first (then by row). Rulers come from Cliopatria's 'subject to' relations and from the empires table (`realms`, checked by loadRealms so the two never disagree). */
export function holdingsIn(rows: ClioRow[], year: number, realms: Realm[] = []): Holding[] {
  if (!Number.isInteger(year)) throw new Error(`year ${year} is not a whole number`);
  if (year === 0) throw new Error("there is no year 0");
  const live = (r: ClioRow) => r.from <= year && year <= r.to;
  const rulers = relationRulers(rows, year);
  for (const [name, ruler] of realmRulers(realms, year)) rulers.set(name, ruler);
  return rows
    .filter(r => r.type === "POLITY" && !r.composite && live(r))
    .map(r => ({ name: r.name, ruler: rulers.get(r.name) ?? null, area: r.area, row: r.row, geometry: r.geometry }))
    .sort((a, b) => b.area - a.area || a.row - b.row);
}

/**
 * Subject to ruler from Cliopatria's live `(X subject to Y)` relations in `year`, only while Y itself holds land that year. A ruler with no land would tint
 * its subject in the colour of an owner the map does not draw: Cliopatria draws the Holy Roman Empire as a polity only until 1259 (and 1619 to 1621),
 * yet keeps Bohemia (to 1452) and Brandenburg (1422 to 1458) subject to it. From 1260 they read as themselves, as every other member of the Empire does (the empires table
 * treats the Empire's members as keeping their own lords).
 */
function relationRulers(rows: ClioRow[], year: number): Map<string, string> {
  const live = (r: ClioRow) => r.from <= year && year <= r.to;
  const holding = new Set(rows.filter(r => r.type === "POLITY" && !r.composite && live(r)).map(r => r.name));
  const rulers = new Map<string, string>();
  for (const r of rows) {
    if (r.type !== "RELATION" || !live(r)) continue;
    const rel = parseRelation(r.name);
    if (rel?.kind === "subject" && holding.has(rel.b)) rulers.set(rel.a, rel.b);
  }
  return rulers;
}

// The empires table, data/cliopatria-realms.json (Peter's decision D1, 3 December 2026). Cliopatria draws a colonial empire as two polities, the homeland and
// its colonies (`Kingdom of Spain` and `Spanish Empire`), joined only by a composite, and its composites mix empires with leagues of peers and feudal kingdoms.
// So which composite is an empire, which member rules and which members are ruled is a reviewed judgement, written down here one row per composite:
// - `composite`: a bracketed Cliopatria composite name. Every composite that overlaps the eras is in the table once, so none is skipped unread.
// - `rulers`: who rules, and in which years (Globeyear's count): `{ polity, from, to }`, in order, never overlapping. The ruler must hold land in every one of those
//   years (Kingdom of Portugal does not from 1582 to 1639, when the Iberian Union holds it, so that union rules Portugal's colonies then).
// - `ruled`: the plain polities that take the ruler while a ruler period lasts: the reveal says "ruled by" the ruler and the play file tints them (`d` 1) in the
//   ruler's colour. They may include a colony Cliopatria leaves out of the composite (`English Colonial Empire` after 1708); the note says so.
// - A composite of peers (leagues, partitions, feudal kingdoms whose fiefs kept their own lords) has no rulers and rules nothing: as with `nominally subject to`.
// - `note` says why, and `source` is the https page the judgement rests on.
// The loader refuses a polity given two rulers in one year (by two rows, or by a row and a 'subject to' relation) and a ruler that is itself ruled in its years.

export type Realm = { composite: string; rulers: Array<{ polity: string; from: number; to: number }>; ruled: string[]; note: string; source: string };

const realmShape = z.strictObject({
  composite: z.string(),
  rulers: z.array(z.strictObject({ polity: z.string(), from: z.number(), to: z.number() })),
  ruled: z.array(z.string()),
  note: z.string(),
  source: z.string(),
});

/** Ruled polity to ruler from the empires table in `year`. */
function realmRulers(realms: Realm[], year: number): Map<string, string> {
  const rulers = new Map<string, string>();
  for (const realm of realms) {
    const period = realm.rulers.find(p => p.from <= year && year <= p.to);
    if (period) for (const name of realm.ruled) rulers.set(name, period.polity);
  }
  return rulers;
}

/**
 * Loads data/cliopatria-realms.json against the loaded rows and the years the eras cover (`span`). Throws `cliopatria-realms row N: ...` (rows counted from 0) for the
 * first problem found, or `cliopatria-realms: <composite> is missing` for a composite of those years that has no row.
 */
export function loadRealms(json: unknown, rows: ClioRow[], span: { from: number; to: number }): Realm[] {
  if (!Array.isArray(json)) throw new Error("cliopatria-realms: expected a list of rows");
  const plain = new Set(rows.filter(r => r.type === "POLITY" && !r.composite).map(r => r.name));
  const composites = new Set(rows.filter(r => r.composite && r.from <= span.to && r.to >= span.from).map(r => r.name));
  const seen = new Set<string>();
  const holds = (name: string, year: number) => rows.some(r => r.name === name && r.type === "POLITY" && !r.composite && r.from <= year && year <= r.to);
  const realms = json.map((raw: unknown, i: number): Realm => {
    const bad = (what: string) => new Error(`cliopatria-realms row ${i}: ${what}`);
    const parsed = realmShape.safeParse(raw);
    if (!parsed.success) throw bad(`is not { composite, rulers, ruled, note, source }: ${parsed.error.issues[0]?.path.join(".") || "shape"}`);
    const realm = parsed.data;
    if (!composites.has(realm.composite)) throw bad(`composite ${realm.composite} is not a Cliopatria composite of these years`);
    if (seen.has(realm.composite)) throw bad(`composite ${realm.composite} is in the table twice`);
    seen.add(realm.composite);
    if (realm.note.trim() === "") throw bad("note is blank");
    if (!/^https:\/\/[^\s]+$/.test(realm.source)) throw bad("source is not an https page");
    if ((realm.rulers.length === 0) !== (realm.ruled.length === 0)) throw bad("needs both rulers and ruled, or neither");
    realm.rulers.forEach((p, k) => {
      if (!Number.isInteger(p.from) || !Number.isInteger(p.to)) throw bad(`rulers ${k} has a year that is not a whole number`);
      if (p.to < p.from) throw bad(`rulers ${k} ends before it starts`);
      if (p.from === 0 || p.to === 0) throw bad(`rulers ${k} names year 0, which Globeyear does not have`);
      if (k > 0 && p.from <= realm.rulers[k - 1].to) throw bad(`rulers ${k} overlaps or comes before the one before it`);
      if (!plain.has(p.polity)) throw bad(`ruler ${p.polity} is not a plain polity`);
      for (let y = p.from; y <= p.to; y++) if (y !== 0 && !holds(p.polity, y)) throw bad(`${p.polity} holds no land in ${y}, a year it rules`);
    });
    const named = new Set<string>();
    for (const name of realm.ruled) {
      if (named.has(name)) throw bad(`ruled names ${name} twice`);
      named.add(name);
      if (!plain.has(name)) throw bad(`ruled ${name} is no plain polity`);
      if (realm.rulers.some(p => p.polity === name)) throw bad(`${name} both rules and is ruled`);
    }
    return realm;
  });
  for (const c of [...composites].sort()) if (!seen.has(c)) throw new Error(`cliopatria-realms: ${c} is missing`);
  // Across rows and with Cliopatria's own relations: one ruler per polity per year, and no ruler that is ruled itself.
  const years = new Set<number>();
  for (const realm of realms) for (const p of realm.rulers) for (let y = p.from; y <= p.to; y++) if (y !== 0) years.add(y);
  for (const year of [...years].sort((a, b) => a - b)) {
    const given = relationRulers(rows, year);
    const by = new Map<string, number>();
    realms.forEach((realm, i) => {
      const period = realm.rulers.find(p => p.from <= year && year <= p.to);
      if (!period) return;
      for (const name of realm.ruled) {
        const before = given.get(name);
        if (before !== undefined && before !== period.polity) throw new Error(`cliopatria-realms row ${i}: ${name} has two rulers in ${year}: ${before} and ${period.polity}`);
        given.set(name, period.polity);
        by.set(name, i);
      }
    });
    realms.forEach((realm, i) => {
      const period = realm.rulers.find(p => p.from <= year && year <= p.to);
      const over = period && given.get(period.polity);
      if (period && over !== undefined) throw new Error(`cliopatria-realms row ${i}: the ruler ${period.polity} is itself ruled by ${over} in ${year}`);
    });
  }
  return realms;
}

/** The world of `year` as a snapshot, the input src/compile-snapshots.ts compiles. Cliopatria grades no border, so every feature is graded 1 (approximate). */
export function toSnapshot(rows: ClioRow[], year: number, realms: Realm[] = []): Snapshot {
  return { year, features: holdingsIn(rows, year, realms).map(h => ({ name: h.name, ruler: h.ruler, precision: 1, geometry: h.geometry })) };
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
