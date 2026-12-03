// A reader for OpenHistoricalMap's country boundaries, for drafting cuts (data/cuts.geojson): which boundaries were live on a 31 December, and
// which of their lines are land borders between two of them. It is a drafting aid for people, not part of the build: nothing it returns goes
// into a map unless someone checks it against a dated source and copies the line into the cut file.
//
// Licence: OpenHistoricalMap's data is CC0 unless an element says otherwise (its licence page). Anything tagged with another licence is
// dropped, and so are coastlines, which OpenHistoricalMap imported from OpenStreetMap under CC BY-SA. Only land borders are kept, and only
// the stretches that run over land. A line whose countries cite Wikipedia or Wikimedia, or no source, is flagged: a CC0 tag does not make a
// line traced from a share-alike map free, so such a line is checked against a usable source before anyone uses it.
import type { Feature, FeatureCollection, LineString } from "geojson";
import { isRealDate } from "./periods.ts";

/** A member way's points; Overpass gives null for a point outside the box asked for. */
export type OhmMember = { type: string; ref: number; role: string; geometry?: Array<{ lat: number; lon: number } | null> };
/** A relation as Overpass gives it with `out geom`: tags, and members with their geometry. */
export type OhmRelation = { type: "relation"; id: number; tags: Record<string, string>; members: OhmMember[] };
export type OhmDate = { day: string; precision: "day" | "month" | "year" };

/**
 * An OpenHistoricalMap date as the first day it can mean: `1918-11-11`, `1918-11` (the 1st) or `1918` (1 January), with how precise it was.
 * A leading or trailing `~` (approximate, in its date format) is ignored. Anything else, a year before 1 or a day that does not exist, is null.
 */
export function parseOhmDate(s: string): OhmDate | null {
  const m = /^~?(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?~?$/.exec(s.trim());
  if (!m) return null;
  const [, y, mo, d] = m;
  const day = `${y}-${mo ?? "01"}-${d ?? "01"}`;
  if (!isRealDate(day)) return null;
  return { day, precision: d ? "day" : mo ? "month" : "year" };
}

/**
 * Whether a boundary with these tags was live on `date` (YYYY-MM-DD): from its start_date up to the day before its end_date. A start or end
 * given only as a year or a month, in the same year as `date`, makes the answer uncertain (a vague end, whether or not the boundary is read
 * as live, since it is read as its earliest day). A boundary with no readable start is not live.
 */
export function liveOn(tags: Record<string, string>, date: string): { live: boolean; uncertain: boolean } {
  const start = parseOhmDate(tags.start_date ?? "");
  if (!start) return { live: false, uncertain: false };
  const end = tags.end_date ? parseOhmDate(tags.end_date) : null;
  const live = start.day <= date && (end === null || end.day > date);
  const year = date.slice(0, 4);
  const vague = (d: OhmDate | null) => d !== null && d.precision !== "day" && d.day.slice(0, 4) === year;
  // A vague end in that year makes the answer uncertain either way, since it is read as its earliest day.
  return { live, uncertain: (live && vague(start)) || vague(end) };
}

/**
 * The licence a tag gives, in the cut file's words: `CC0-1.0` for no tag (OpenHistoricalMap's default) or a CC0 tag, `public-domain` for
 * public domain in any spelling, and null for anything else. The one place a licence tag is read, for both eligibility and output.
 */
export function canonicalLicence(tag: string | undefined): "CC0-1.0" | "public-domain" | null {
  if (tag === undefined) return "CC0-1.0";
  const t = tag.toLowerCase().replace(/[\s_-]+/g, "");
  if (t === "cc0" || t === "cc01.0") return "CC0-1.0";
  if (t === "publicdomain" || t === "pd") return "public-domain";
  return null;
}

/** True for no licence tag, a CC0 tag or public domain. */
export function usableLicence(tag: string | undefined): boolean {
  return canonicalLicence(tag) !== null;
}

const BANNED = ["wikipedia.org", "wikimedia.org", "wikidata.org"];

const sourcesOf = (tags: Record<string, string>) => Object.entries(tags).filter(([k]) => k === "source" || k.startsWith("source:")).map(([, v]) => v);

/** What a country's (or a line's own) source tags say against using its lines: a Wikipedia or Wikimedia source, or none at all. */
function sourceProblem(tags: Record<string, string>, name = tags["name:en"] ?? tags.name ?? "unnamed"): string | null {
  const sources = sourcesOf(tags);
  if (sources.length === 0) return `${name} names no source`;
  for (const s of sources) {
    const host = /^https?:\/\/([^/\s]+)/i.exec(s.trim())?.[1]?.toLowerCase().replace(/^www\./, "");
    if (host && BANNED.some(b => host === b || host.endsWith(`.${b}`))) return `${name} cites ${host}`;
    // A wiki named in words ("Wikipedia", "a Wikimedia Commons map") counts as much as a link to one.
    const word = /\b(wikipedia|wikimedia|wikidata)\b/i.exec(s)?.[1];
    if (word) return `${name} cites ${word.toLowerCase()}`;
  }
  return null;
}

export type BorderProps = {
  way: number;
  /** The names of the live countries that share the way, sorted. */
  between: string[];
  relations: number[];
  /** True when a side's start or end is only a year or month in the year asked for. */
  uncertain: boolean;
  /** The licence a cut drawn from this line would carry. */
  licence: "CC0-1.0" | "public-domain";
  /** Reasons to check the line against a usable source before using it; empty when the line (or, if it names none, each of its countries) names a source that is not a wiki. */
  check: string[];
};

/**
 * The land borders between country boundaries live on `date`: every way that two or more live, usably licensed relations share, that is not
 * a coastline and has a usable licence itself, cut down to the runs of segments whose midpoint `isLand` says is land. `wayTags` holds the
 * ways' own tags (Overpass gives them apart from the relations' geometry). Features are sorted by way id.
 */
export function landBorders(
  relations: OhmRelation[],
  wayTags: Map<number, Record<string, string>>,
  date: string,
  isLand: (lon: number, lat: number) => boolean,
): FeatureCollection<LineString, BorderProps> {
  const users = new Map<number, Array<{ rel: OhmRelation; uncertain: boolean; geometry: Array<{ lat: number; lon: number } | null> }>>();
  for (const rel of relations) {
    if (!usableLicence(rel.tags.license)) continue;
    const { live, uncertain } = liveOn(rel.tags, date);
    if (!live) continue;
    for (const m of rel.members) {
      if (m.type !== "way" || (m.role !== "outer" && m.role !== "inner" && m.role !== "") || !m.geometry || m.geometry.length < 2) continue;
      const list = users.get(m.ref) ?? [];
      if (!list.some(u => u.rel.id === rel.id)) list.push({ rel, uncertain, geometry: m.geometry });
      users.set(m.ref, list);
    }
  }
  const features: Array<Feature<LineString, BorderProps>> = [];
  for (const [way, list] of [...users].sort((a, b) => a[0] - b[0])) {
    if (list.length < 2) continue;
    const tags = wayTags.get(way) ?? {};
    if (tags.natural === "coastline" || !usableLicence(tags.license)) continue;
    // Public domain only when some tag says so and none says CC0; an untagged element is CC0 but does not outvote an explicit tag.
    const tagged = [tags.license, ...list.map(u => u.rel.tags.license)].filter((t): t is string => t !== undefined).map(canonicalLicence);
    const licence = tagged.includes("public-domain") && !tagged.includes("CC0-1.0") ? "public-domain" : "CC0-1.0";
    const props: BorderProps = {
      way,
      between: list.map(u => u.rel.tags["name:en"] ?? u.rel.tags.name ?? `relation ${u.rel.id}`).sort(),
      relations: list.map(u => u.rel.id).sort((a, b) => a - b),
      uncertain: list.some(u => u.uncertain),
      licence,
      // The way's own source, where it names one, is the line's source; otherwise the countries' sources stand for it.
      check: sourcesOf(tags).length > 0
        ? [sourceProblem(tags, "the line")].filter((s): s is string => s !== null)
        : list.map(u => sourceProblem(u.rel.tags)).filter((s): s is string => s !== null).sort(),
    };
    // Runs of consecutive segments over land: a border that runs out to sea is kept only up to the coast.
    // A null point (outside the box asked for) breaks the line, like a stretch over sea.
    const pts = list[0].geometry.map(p => (p === null ? null : [p.lon, p.lat]));
    let run: number[][] = [];
    const flush = () => {
      if (run.length >= 2) features.push({ type: "Feature", properties: props, geometry: { type: "LineString", coordinates: run } });
      run = [];
    };
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      if (a !== null && b !== null && isLand((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) {
        if (run.length === 0) run.push(a);
        run.push(b);
      } else flush();
    }
    flush();
  }
  return { type: "FeatureCollection", features };
}

const USAGE = "usage: node scripts/ohm-borders.ts <year 1880-1944> <out.geojson> [west,south,east,north]";

/** The command's arguments: a year from 1880 to 1944, an output file, and an optional box in degrees. Throws a usage message otherwise. */
export function parseBorderArgs(args: string[]): { year: number; out: string; bbox: [number, number, number, number] | null } {
  if (args.length < 2 || args.length > 3) throw new Error(USAGE);
  const year = Number(args[0]);
  if (!Number.isInteger(year) || year < 1880 || year > 1944) throw new Error(`the year must be a whole year from 1880 to 1944\n${USAGE}`);
  if (args.length === 2) return { year, out: args[1], bbox: null };
  // Number("") is 0, so an empty or blank token is refused before it can become the equator or the prime meridian.
  const tokens = args[2].split(",");
  const b = tokens.map(Number);
  const [w, s, e, n] = b;
  if (b.length !== 4 || tokens.some(x => x.trim() === "") || b.some(x => !Number.isFinite(x)) || w >= e || s >= n || w < -180 || e > 180 || s < -90 || n > 90) {
    throw new Error(`the box must be west,south,east,north in degrees, west below east and south below north\n${USAGE}`);
  }
  return { year, out: args[1], bbox: [w, s, e, n] };
}

/** Every country boundary's tags, without geometry: the reader picks the live ones from these. */
export const COUNTRY_TAGS_QUERY = '[out:json][timeout:170];relation["boundary"="administrative"]["admin_level"="2"];out tags;';

/** The two follow-up queries: the chosen relations with their geometry (inside the box, if given), and their ways' own tags. */
export function overpassQueries(ids: number[], bbox: [number, number, number, number] | null): { geometry: string; wayTags: string } {
  const set = `relation(id:${ids.join(",")})`;
  const box = bbox ? `(${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]})` : "";
  return { geometry: `[out:json][timeout:600];${set};out geom${box};`, wayTags: `[out:json][timeout:300];${set};way(r);out tags;` };
}

/**
 * The elements of an Overpass answer. Overpass reports a failed query (a timeout, a memory limit, a busy server) in a `remark`, in JSON beside
 * an element list that may be empty, or in an XML page; either way it is an error here, so a failure is never read as "nothing found".
 */
export function overpassElements(text: string): Array<Record<string, unknown>> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    const remark = /<remark>\s*([^<]{0,200})/.exec(text)?.[1]?.trim();
    throw new Error(`Overpass did not answer with JSON${remark ? ` (${remark})` : ""}: it may be busy; try again in a few minutes`);
  }
  const answer = json as { elements?: unknown; remark?: unknown };
  if (typeof answer.remark === "string" && answer.remark.trim() !== "") throw new Error(`Overpass reported: ${answer.remark.trim().slice(0, 200)}`);
  if (!Array.isArray(answer.elements)) throw new Error("Overpass answered with no element list");
  return answer.elements as Array<Record<string, unknown>>;
}
