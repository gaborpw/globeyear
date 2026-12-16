// The one place that reads the real files from disk: the Natural Earth sources, the atoms built from them, the periods table, the data lists
// the pre-1880 snapshot files and the Cliopatria zip. Tests and scripts go through here so the 53 MB of GeoJSON is parsed once per process.
import { existsSync, readFileSync } from "node:fs";
import type { FeatureCollection } from "geojson";
import { z } from "zod";
import { parseReleased } from "./aliases.ts";
import type { Released } from "./aliases.ts";
import { buildAtoms } from "./atoms.ts";
import { conformProvinces } from "./conform.ts";
import { cutAtoms, loadCuts } from "./cuts.ts";
import type { Cut } from "./cuts.ts";
import type { Atom } from "./atoms.ts";
import { loadPeriods } from "./periods.ts";
import type { Period } from "./periods.ts";
import { loadRegions } from "./regions.ts";
import type { Region } from "./regions.ts";
import { loadEras, loadSnapshot, yearFromFilename } from "./snapshots.ts";
import type { Pins } from "./spans.ts";
import { loadUnclaimed } from "./unclaimed.ts";
import type { NoState } from "./unclaimed.ts";
import type { Eras, Snapshot } from "./snapshots.ts";
import { correctNames, loadCliopatria, loadRealms } from "./cliopatria.ts";
import type { ClioRow, Realm } from "./cliopatria.ts";
import { ERAS } from "./snapshots.ts";
import { unzipOnly } from "./unzip.ts";

const path = (p: string) => new URL(`../${p}`, import.meta.url);
const ADMIN0 = "sources/natural-earth/ne_10m_admin_0_countries.geojson";
const ADMIN1 = "sources/natural-earth/ne_10m_admin_1_states_provinces.geojson";
const json = (p: string) => JSON.parse(readFileSync(path(p), "utf8"));

/** True when both Natural Earth files have been fetched. */
export function hasSources(): boolean {
  return existsSync(path(ADMIN0)) && existsSync(path(ADMIN1));
}

let collections: { admin0: FeatureCollection; admin1: FeatureCollection } | undefined;
let cached: { atoms: Atom[]; geo: FeatureCollection } | undefined;
let cachedWhole: Atom[] | undefined;

const splitListSchema = z.object({ countries: z.array(z.string()), asReleased: z.array(z.string()) });

/**
 * data/split-countries.json checked: the countries split into provinces, and those of them whose provinces keep Natural Earth's own edges (split
 * in v0.1.0). Every other split country is fitted to its outline, so a missing `asReleased` or a code there that is not split stops the build.
 */
export function loadSplitList(file: unknown): { countries: string[]; asReleased: string[] } {
  const parsed = splitListSchema.safeParse(file);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`split-countries.json: ${issue.path.join(".") || "file"}: ${issue.message}`);
  }
  const { countries, asReleased } = parsed.data;
  const stray = asReleased.filter(c => !countries.includes(c));
  if (stray.length > 0) throw new Error(`split-countries.json: asReleased: ${stray.join(", ")} ${stray.length === 1 ? "is" : "are"} not in countries`);
  return { countries, asReleased };
}

const splitCountries = (): string[] => loadSplitList(json("data/split-countries.json")).countries;
const asReleased = (): string[] => loadSplitList(json("data/split-countries.json")).asReleased;

/** The two Natural Earth files, parsed once per process. */
export function realCollections(): { admin0: FeatureCollection; admin1: FeatureCollection } {
  if (!hasSources()) throw new Error("sources missing: run npm run fetch");
  return (collections ??= { admin0: json(ADMIN0) as FeatureCollection, admin1: json(ADMIN1) as FeatureCollection });
}

function build(split: string[]): { atoms: Atom[]; geo: FeatureCollection } {
  const { admin0, admin1 } = realCollections();
  return buildAtoms(admin0, admin1, split);
}

/** The cut pieces of data/cuts.geojson, checked. */
export function realCuts(): Cut[] {
  return loadCuts(json("data/cuts.geojson"));
}

// Fitting provinces to their country's outline and cutting run mapshaper, which is asynchronous, while realAtoms() and realGeo() are
// synchronous and used everywhere. So when the sources are on disk the atoms are built, fitted and cut here, once, as this module loads.
if (hasSources()) {
  const built = build(splitCountries());
  const released = new Set(asReleased());
  const fitted = await conformProvinces(built.atoms, built.geo, realCollections().admin0, splitCountries().filter(c => !released.has(c)));
  cached = realCuts().length > 0 ? await cutAtoms(fitted.atoms, fitted.geo, realCuts()) : fitted;
}

/** Every atom, built once from the real sources and the split list, fitted to the outlines (src/conform.ts) and cut by data/cuts.geojson. */
export function realAtoms(): Atom[] {
  return (cached ??= build(splitCountries())).atoms;
}

/** The atoms' shapes, from the same single build as realAtoms() so the big files are parsed and cut once per process. */
export function realGeo(): FeatureCollection {
  return (cached ??= build(splitCountries())).geo;
}

/** The same land with no country split (one atom per Natural Earth country), built once; the area checks compare against it. */
export function realWholeCountries(): Atom[] {
  return (cachedWhole ??= build([]).atoms);
}

/** The country codes cut into provinces (data/split-countries.json). */
export function splitCodes(): string[] {
  return splitCountries();
}

/** The split countries whose provinces keep Natural Earth's own edges, as in release v0.1.0 (data/split-countries.json). */
export function asReleasedCodes(): string[] {
  return asReleased();
}

/** data/periods.csv parsed and checked, read fresh each call because research tasks edit it. */
export function realPeriods(): Period[] {
  return loadPeriods(readFileSync(path("data/periods.csv"), "utf8"));
}

/** The atom ids nobody is ever given (data/unclaimed.json's permanent list), checked. */
export function unclaimedIds(): string[] {
  return loadUnclaimed(json("data/unclaimed.json")).atoms;
}

/** Land with no recorded state on given dates before 1945 (data/unclaimed.json's `noState`), checked. */
export function noStateEntries(): NoState[] {
  return loadUnclaimed(json("data/unclaimed.json")).noState;
}

/** The atoms of data release v0.1.0 (data/fingerprint-atoms.json), which keep the map ids from changing when atoms are cut. */
export function realPins(): Pins {
  const { visible, hidden } = json("data/fingerprint-atoms.json") as Pins;
  return { visible, hidden };
}

/** data/released-ids.json, checked: every map id of every published release, which the build aliases when it no longer draws it (src/aliases.ts). */
export function realReleased(): Released {
  return parseReleased(json("data/released-ids.json"));
}

/** data/regions.json, checked for shape. */
export function realRegions(): Record<Region, string[]> {
  return loadRegions(json("data/regions.json"));
}

const SNAPSHOT_DIR = "sources/historical-basemaps/";
const SNAPSHOT_FILE = /^sources\/historical-basemaps\/world_[^/]+\.geojson$/;

/** Repo-relative paths of the snapshot files that sources.manifest.json lists, sorted by year. */
function snapshotPaths(): string[] {
  return Object.keys(json("sources.manifest.json")).filter(p => SNAPSHOT_FILE.test(p)).sort((a, b) => yearFromFilename(a) - yearFromFilename(b));
}

/** True when every snapshot file the manifest lists is on disk (and the manifest lists some). */
export function hasSnapshots(): boolean {
  const paths = snapshotPaths();
  return paths.length > 0 && paths.every(p => existsSync(path(p)));
}

/** The snapshot of one year, read from its pinned file and checked. Throws when the file is missing. */
export function realSnapshot(year: number): Snapshot {
  const file = `${SNAPSHOT_DIR}world_${year < 0 ? `bc${-year}` : year}.geojson`;
  if (!existsSync(path(file))) throw new Error(`snapshot ${year} missing: run npm run fetch`);
  return loadSnapshot(json(file), year);
}

/** data/eras.json, checked: each era's first and last year, and which snapshot years belong to it. */
export function realEras(): Eras {
  return loadEras(json("data/eras.json"));
}

/** Where the snapshot files come from, read from the manifest so the pinned commit is written down once: every snapshot URL and the licence file must name the same commit. */
export function snapshotSource(): { repository: string; commit: string; licence: string } {
  const manifest = json("sources.manifest.json") as Record<string, { url: string }>;
  const commits = new Set<string>();
  for (const p of [...snapshotPaths(), `${SNAPSHOT_DIR}LICENSE`]) {
    const m = /\/aourednik\/historical-basemaps\/([0-9a-f]{40})\//.exec(manifest[p]?.url ?? "");
    if (!m) throw new Error(`manifest entry ${p} is not pinned to a commit of aourednik/historical-basemaps`);
    commits.add(m[1]);
  }
  if (commits.size !== 1) throw new Error(`snapshot files are pinned to ${commits.size} different commits`);
  return { repository: "aourednik/historical-basemaps", commit: [...commits][0], licence: "GPL-3.0" };
}

const CLIOPATRIA_ZIP = "sources/cliopatria/cliopatria.geojson.zip";
const CLIOPATRIA_LICENCE = "sources/cliopatria/LICENSE.md";
let cachedClio: ClioRow[] | undefined;

/** True when the pinned Cliopatria zip and its licence have been fetched. */
export function hasCliopatria(): boolean {
  return existsSync(path(CLIOPATRIA_ZIP)) && existsSync(path(CLIOPATRIA_LICENCE));
}

/** Every Cliopatria row, read once per process from the pinned zip (47 MB; 177 MB of GeoJSON inside) and checked, with the names data/cliopatria-corrections.json corrects. Throws when the zip is missing. */
export function realCliopatria(): ClioRow[] {
  if (cachedClio) return cachedClio;
  if (!hasCliopatria()) throw new Error("cliopatria missing: run npm run fetch");
  const text = unzipOnly(readFileSync(path(CLIOPATRIA_ZIP)), "cliopatria.geojson").toString("utf8");
  return (cachedClio = correctNames(loadCliopatria(JSON.parse(text)), json("data/cliopatria-corrections.json")));
}

/** Where the Cliopatria files come from, read from the manifest so the pinned commit is written down once: the zip and the licence must name the same commit. */
export function cliopatriaSource(): { repository: string; commit: string; licence: string } {
  const manifest = json("sources.manifest.json") as Record<string, { url: string }>;
  const commits = new Set<string>();
  for (const p of [CLIOPATRIA_ZIP, CLIOPATRIA_LICENCE]) {
    const m = /\/Seshat-Global-History-Databank\/cliopatria\/([0-9a-f]{40})\//.exec(manifest[p]?.url ?? "");
    if (!m) throw new Error(`manifest entry ${p} is not pinned to a commit of Seshat-Global-History-Databank/cliopatria`);
    commits.add(m[1]);
  }
  if (commits.size !== 1) throw new Error(`cliopatria files are pinned to ${commits.size} different commits`);
  return { repository: "Seshat-Global-History-Databank/cliopatria", commit: [...commits][0], licence: "CC-BY-4.0" };
}

/** Cliopatria's own LICENSE.md, fetched beside the zip, as text. */
export function cliopatriaLicence(): string {
  return readFileSync(path(CLIOPATRIA_LICENCE), "utf8");
}

let cachedRealms: Realm[] | undefined;

/** data/cliopatria-realms.json, the empires table, checked against the real Cliopatria rows over the years of the three eras. */
export function realRealms(): Realm[] {
  const eras = realEras();
  return (cachedRealms ??= loadRealms(json("data/cliopatria-realms.json"), realCliopatria(), { from: eras[ERAS[0]].from, to: eras[ERAS[ERAS.length - 1]].to }));
}

/** True in CI (GitHub Actions sets CI=true), where a missing sources/ must fail the build instead of silently skipping every real-data test. */
export function sourcesRequired(env: Record<string, string | undefined> = process.env): boolean {
  const ci = env.CI;
  return ci !== undefined && ci !== "" && ci !== "false" && ci !== "0";
}
