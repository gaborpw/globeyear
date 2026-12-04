// The compiled map catalogue: index.json, and each map's play and reveal file, from the site's data folder. The modern
// era's are data/index.json and data/maps/; an older era's, when the data has it, data/eras/<era>/index.json and
// data/eras/<era>/maps/. A release without eras/ has only the modern era, and the older ones are hidden.
// `npm run data` (scripts/sync-data.ts) fills that folder. Server only: the catalogue holds every map's years and
// clues, which the browser must not see before a guess, so importing this from a client component fails the build.
import "server-only";
import { existsSync, readFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ERAS } from "../game/eras";
import type { Era, OlderEra } from "../game/eras";
import { isMapId, parseCatalogue, parseJson, parseReveal } from "./catalogue-schema";
import type { Alias, Catalogue, MapEntry, Reveal } from "./catalogue-schema";

export type { Alias, Catalogue, MapEntry, Reveal };

/**
 * The data folder: `data/` in the working directory. `next dev`, `next start` and Vitest all run with the working
 * directory at `site/`. The folder is not found from this file's own location, because Next.js bundles server code
 * into `.next/`, where that location says nothing about the source tree; the Next.js documentation reads files
 * through `process.cwd()` for this reason. Read at each call, not when the module loads.
 */
export function dataDir(): string {
  return join(process.cwd(), "data");
}

const loaded = new Map<string, Catalogue | null>();

/** The folder of an era's files under the data folder `dir`: `dir` itself for the modern era, else `dir/eras/<era>`. */
function eraDir(dir: string, era: Era): string {
  // The comment stops Turbopack's output file tracing from following this folder, whose name it cannot know when it
  // builds, which would otherwise copy the whole project into the server output ("Dynamic filesystem access causes
  // tracing of the whole project"). The map files are read at run time from data/ and are not part of the build.
  const root = resolve(/*turbopackIgnore: true*/ dir);
  return era === "modern" ? root : join(root, "eras", era);
}

/** Reads and checks an era's index.json once per folder; null when it has none and `missing` is "null". */
function load(dir: string, era: Era, missing: "throw" | "null"): Catalogue | null {
  const file = join(eraDir(dir, era), "index.json");
  if (loaded.has(file)) return loaded.get(file) ?? null;
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    if (missing === "throw") throw new Error(`${file} is missing: run \`npm run data\``);
    loaded.set(file, null);
    return null;
  }
  const catalogue = parseCatalogue(parseJson(text, file), file, era);
  loaded.set(file, catalogue);
  return catalogue;
}

/** Reads and checks `<dir>/index.json`, the modern era's, once per folder; later calls for the same folder get the same object. */
export function loadCatalogue(dir: string = dataDir()): Catalogue {
  return load(dir, "modern", "throw")!;
}

/** An older era's catalogue, `<dir>/eras/<era>/index.json`, read once per folder; null when the data has no such era. */
export function loadEra(era: OlderEra, dir: string = dataDir()): Catalogue | null {
  return load(dir, era, "null");
}

/** The eras the data folder holds, in ERAS order: always the modern one, and each older one whose index is there. */
export function availableEras(dir: string = dataDir()): Era[] {
  return ERAS.filter((era) => era === "modern" || existsSync(join(eraDir(dir, era), "index.json")));
}

/** Each map id once, in the order the index first names it. */
export function distinctIds(c: Catalogue): string[] {
  return [...new Set(c.maps.map((m) => m.id))];
}

/**
 * The entry of `mapId` whose span holds `year` (both ends included), if there is one. When `mapId` has no span there,
 * the alias of `mapId` holding `year` leads to the entry drawn there now: a stored day or puzzle whose map a later
 * release renamed keeps its map. The entry's own id is then the new one, and its files are read under that id.
 */
export function spanFor(c: Catalogue, mapId: string, year: number): MapEntry | undefined {
  const holds = (m: { startYear: number; endYear: number }) => m.startYear <= year && year <= m.endYear;
  const own = c.maps.find((m) => m.id === mapId && holds(m));
  if (own) return own;
  const alias = c.aliases?.find((a) => a.id === mapId && holds(a));
  return alias && c.maps.find((m) => m.id === alias.to && holds(m));
}

/** The path of a map's file. The id is checked first, so a path is only ever built from a well-formed id. */
function mapFile(mapId: string, kind: "play" | "reveal", dir: string, era: Era): string {
  if (!isMapId(mapId)) throw new Error("bad map id");
  return join(eraDir(dir, era), "maps", `${mapId}.${kind}.json`);
}

/** A file's bytes, or null when there is no such file. Any other failure is thrown. */
async function readOrNull(file: string): Promise<Buffer | null> {
  try {
    return await readFile(file);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

/** The play file exactly as built (it is sent as it is), or null when the map has none. `era` is the modern one unless named. */
export async function playFile(mapId: string, dir: string = dataDir(), era: Era = "modern"): Promise<Buffer | null> {
  return readOrNull(mapFile(mapId, "play", dir, era));
}

/** True when the map has a play file. Cheaper than playFile when only the file's presence matters. */
export async function hasPlayFile(mapId: string, dir: string = dataDir(), era: Era = "modern"): Promise<boolean> {
  try {
    return (await stat(mapFile(mapId, "play", dir, era))).isFile();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw e;
  }
}

/** The map's names, one per shape of the play file and in its order, or null when the map has no reveal file. */
export async function reveal(mapId: string, dir: string = dataDir(), era: Era = "modern"): Promise<Reveal | null> {
  const bytes = await readOrNull(mapFile(mapId, "reveal", dir, era));
  if (bytes === null) return null;
  const label = `the reveal file of ${mapId}`;
  return parseReveal(parseJson(bytes.toString("utf8"), label), label);
}
