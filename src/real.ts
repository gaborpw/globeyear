// The one place that reads the real files from disk: the Natural Earth sources, the atoms built from them, the periods table and the data lists.
// Tests and scripts go through here so the 53 MB of GeoJSON is parsed once per process.
import { existsSync, readFileSync } from "node:fs";
import type { FeatureCollection } from "geojson";
import { buildAtoms } from "./atoms.ts";
import type { Atom } from "./atoms.ts";
import { loadPeriods } from "./periods.ts";
import type { Period } from "./periods.ts";
import { loadRegions } from "./regions.ts";
import type { Region } from "./regions.ts";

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

const splitCountries = (): string[] => json("data/split-countries.json").countries;

/** The two Natural Earth files, parsed once per process. */
export function realCollections(): { admin0: FeatureCollection; admin1: FeatureCollection } {
  if (!hasSources()) throw new Error("sources missing: run npm run fetch");
  return (collections ??= { admin0: json(ADMIN0) as FeatureCollection, admin1: json(ADMIN1) as FeatureCollection });
}

function build(split: string[]): { atoms: Atom[]; geo: FeatureCollection } {
  const { admin0, admin1 } = realCollections();
  return buildAtoms(admin0, admin1, split);
}

/** Every atom, built once from the real sources and the split list. */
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

/** data/periods.csv parsed and checked, read fresh each call because research tasks edit it. */
export function realPeriods(): Period[] {
  return loadPeriods(readFileSync(path("data/periods.csv"), "utf8"));
}

/** The atom ids nobody is given (data/unclaimed.json). */
export function unclaimedIds(): string[] {
  return json("data/unclaimed.json").atoms;
}

/** data/regions.json, checked for shape. */
export function realRegions(): Record<Region, string[]> {
  return loadRegions(json("data/regions.json"));
}

/** True in CI (GitHub Actions sets CI=true), where a missing sources/ must fail the build instead of silently skipping every real-data test. */
export function sourcesRequired(env: Record<string, string | undefined> = process.env): boolean {
  const ci = env.CI;
  return ci !== undefined && ci !== "" && ci !== "false" && ci !== "0";
}
