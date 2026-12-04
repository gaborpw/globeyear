// The alias table: what an earlier release's map id is called now. A map id is a hash of who holds the land (src/spans.ts, src/compile-eras.ts),
// so a change of holder renames a map even when its years stay the same (PR 31 renamed the ten maps of 1945 to 1954). The site stores map ids
// (the daily schedule, every puzzle), so each index.json carries `aliases`: for every id of a published release that this build no longer draws
// at some of its years, the id it draws there now. The site looks a stored id up there when the id itself has no span at the stored year
// (site/src/server/catalogue.ts, spanFor), so a day already scheduled or a puzzle already played keeps working after a new release.
//
// The ids of the published releases are kept in data/released-ids.json (Released, below): every id each release had, per era, with the years it
// covered. `node scripts/record-release.ts <tag> <archive>` adds a release to it, and the release workflow refuses to build while a published
// release is missing from it. Each recorded id is aliased straight to the map drawn now, so a chain of renames (A, then B, now C) needs no
// chain: A and B both point at C. Years the build no longer covers at all get no alias, and a puzzle there stays retired.
//
// Years before AD 1 are negative and there is no year 0, so the year after 1 BC (-1) is AD 1.
const MAP_ID = /^m[0-9a-f]{12}$/;
const TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

/** The modern era and the three older ones, in the order the site lists them. */
export const ALIAS_ERAS = ["modern", "classical-ancient", "medieval", "early-modern"] as const;
export type AliasEra = (typeof ALIAS_ERAS)[number];

/** A span of an index: a map id and its first and last year, both included. */
export type Span = { id: string; startYear: number; endYear: number };
/** `id` at the years `startYear` to `endYear` (both included) is drawn now as `to`. */
export type Alias = { id: string; startYear: number; endYear: number; to: string };
/** Each id's years, as sorted ranges that neither overlap nor touch. */
export type IdYears = Record<string, Array<[number, number]>>;
/** data/released-ids.json: the published releases recorded, and per era every id they had with the years it covered. */
export type Released = { releases: string[]; eras: Record<AliasEra, IdYears> };

const ABOUT =
  "Every map id of every published data release, per era, with the years it covered. node scripts/record-release.ts <tag> <archive> adds a release; the build aliases each id it no longer draws at those years to the map it draws there now (src/aliases.ts).";

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** The year after `y`: AD 1 follows 1 BC. */
const next = (y: number) => (y === -1 ? 1 : y + 1);

export function emptyReleased(): Released {
  return { releases: [], eras: { modern: {}, "classical-ancient": {}, medieval: {}, "early-modern": {} } };
}

function checkSpan(s: Span, where: string): void {
  if (!MAP_ID.test(s.id)) throw new Error(`${where}: not a map id: ${JSON.stringify(s.id)}`);
  for (const y of [s.startYear, s.endYear]) if (!Number.isSafeInteger(y) || y === 0) throw new Error(`${where}: ${s.id} has a year that is not a whole number other than 0`);
  if (s.startYear > s.endYear) throw new Error(`${where}: ${s.id} starts after it ends`);
}

/** Ranges sorted, with overlapping or touching ones merged into one. */
function merged(ranges: Array<[number, number]>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    const last = out.at(-1);
    if (last && from <= next(last[1])) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** The span of `spans` that draws `year`, if they cover it. */
const drawnAt = (spans: Span[], year: number) => spans.find(s => s.startYear <= year && year <= s.endYear);

/**
 * The aliases of one era: for each recorded id and each year it covered at which `spans` (this build's) do not draw it, the id they draw there,
 * as runs of years within one span. Sorted by id, then year. Years `spans` do not cover get none.
 */
export function aliasesFor(recorded: IdYears, spans: Span[]): Alias[] {
  const out: Alias[] = [];
  for (const id of Object.keys(recorded).sort(cmp)) {
    let run: { alias: Alias; span: Span } | undefined;
    const close = () => {
      if (run) out.push(run.alias);
      run = undefined;
    };
    for (const [from, to] of merged(recorded[id])) {
      close();
      for (let y = from; y <= to; y = next(y)) {
        const now = drawnAt(spans, y);
        if (now === undefined || now.id === id) {
          close();
          continue;
        }
        // a run stays inside one span, so the site can check that its target draws every one of its years (site/src/server/catalogue-schema.ts)
        if (run && run.span === now) run.alias.endYear = y;
        else {
          close();
          run = { alias: { id, startYear: y, endYear: y, to: now.id }, span: now };
        }
      }
    }
    close();
  }
  return out;
}

/** The id `spans` draw for a stored `id` at `year`: itself when it has a span there, else its alias's target, else undefined. The site's spanFor does the same. */
export function resolve(spans: Span[], aliases: Alias[], id: string, year: number): string | undefined {
  if (spans.some(s => s.id === id && s.startYear <= year && year <= s.endYear)) return id;
  const alias = aliases.find(a => a.id === id && a.startYear <= year && year <= a.endYear);
  return alias && spans.some(s => s.id === alias.to && s.startYear <= year && year <= s.endYear) ? alias.to : undefined;
}

const versionOf = (tag: string) => TAG.exec(tag)!.slice(1).map(Number);
function byVersion(a: string, b: string): number {
  const [x, y] = [versionOf(a), versionOf(b)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** `released` with the release `tag` added: its spans per era (each index's maps). Recording a release again changes nothing. */
export function recordRelease(released: Released, tag: string, indexes: Partial<Record<AliasEra, Span[]>>): Released {
  if (!TAG.test(tag)) throw new Error(`the tag must look like v1.2.3, got ${JSON.stringify(tag)}`);
  const out = emptyReleased();
  out.releases = [...new Set([...released.releases, tag])].sort(byVersion);
  for (const era of ALIAS_ERAS) {
    const ranges: Record<string, Array<[number, number]>> = {};
    for (const [id, years] of Object.entries(released.eras[era])) ranges[id] = years.map(([a, b]) => [a, b]);
    for (const s of indexes[era] ?? []) {
      checkSpan(s, `${tag} ${era}`);
      (ranges[s.id] ??= []).push([s.startYear, s.endYear]);
    }
    for (const id of Object.keys(ranges).sort(cmp)) out.eras[era][id] = merged(ranges[id]);
  }
  return out;
}

/** data/released-ids.json read back: throws, naming the file, unless it is a record in the shape formatReleased writes. */
export function parseReleased(value: unknown): Released {
  const fail = (why: string): never => {
    throw new Error(`data/released-ids.json is not valid: ${why}`);
  };
  const v = value as { releases?: unknown; eras?: unknown } | null;
  if (typeof v !== "object" || v === null) return fail("not an object");
  if (!Array.isArray(v.releases) || !v.releases.every(t => typeof t === "string" && TAG.test(t))) return fail("releases must be tags like v1.2.3");
  const eras = v.eras as Record<string, unknown> | undefined;
  if (typeof eras !== "object" || eras === null || Object.keys(eras).sort(cmp).join() !== [...ALIAS_ERAS].sort(cmp).join()) return fail(`eras must have exactly ${ALIAS_ERAS.join(", ")}`);
  let out: Released = { ...emptyReleased(), releases: [] };
  const spans: Partial<Record<AliasEra, Span[]>> = {};
  for (const era of ALIAS_ERAS) {
    const ids = eras[era] as Record<string, unknown>;
    if (typeof ids !== "object" || ids === null || Array.isArray(ids)) return fail(`${era} must map ids to years`);
    spans[era] = Object.entries(ids).flatMap(([id, ranges]) => {
      if (!Array.isArray(ranges) || ranges.length === 0) return fail(`${era} ${id} has no years`);
      return ranges.map(r => {
        if (!Array.isArray(r) || r.length !== 2) return fail(`${era} ${id} has a range that is not [from, to]`);
        return { id, startYear: r[0] as number, endYear: r[1] as number };
      });
    });
  }
  try {
    for (const tag of v.releases as string[]) out = recordRelease(out, tag, {});
    if (out.releases.length === 0) {
      if (Object.values(spans).some(s => s.length > 0)) return fail("it has ids but no release");
      return out;
    }
    out = recordRelease(out, out.releases[0], spans);
  } catch (e) {
    return fail((e as Error).message);
  }
  return out;
}

/** The record as data/released-ids.json holds it: one id to a line, ids sorted, so a new release reads as a short diff. */
export function formatReleased(r: Released): string {
  const eras = ALIAS_ERAS.map(era => {
    const ids = Object.keys(r.eras[era]).sort(cmp);
    const lines = ids.map(id => `      ${JSON.stringify(id)}: [${r.eras[era][id].map(([a, b]) => `[${a}, ${b}]`).join(", ")}]`);
    return ids.length === 0 ? `    ${JSON.stringify(era)}: {}` : `    ${JSON.stringify(era)}: {\n${lines.join(",\n")}\n    }`;
  });
  return `{\n  "about": ${JSON.stringify(ABOUT)},\n  "releases": ${JSON.stringify(r.releases).replaceAll(",", ", ")},\n  "eras": {\n${eras.join(",\n")}\n  }\n}\n`;
}
