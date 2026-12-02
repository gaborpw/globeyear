// The compiled map catalogue: index.json, and each map's play and reveal file, from the site's data folder.
// `npm run data` (scripts/sync-data.ts) fills that folder. Server only: the catalogue holds every map's years and
// clues, which the browser must not see before a guess, so importing this from a client component fails the build.
import "server-only";
import { readFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { isMapId, parseCatalogue, parseJson, parseReveal } from "./catalogue-schema";
import type { Catalogue, MapEntry, Reveal } from "./catalogue-schema";

export type { Catalogue, MapEntry, Reveal };

/**
 * The data folder: `data/` in the working directory. `next dev`, `next start` and Vitest all run with the working
 * directory at `site/`. The folder is not found from this file's own location, because Next.js bundles server code
 * into `.next/`, where that location says nothing about the source tree; the Next.js documentation reads files
 * through `process.cwd()` for this reason. Read at each call, not when the module loads.
 */
export function dataDir(): string {
  return join(process.cwd(), "data");
}

const loaded = new Map<string, Catalogue>();

/** Reads and checks `<dir>/index.json` once per folder; later calls for the same folder get the same object. */
export function loadCatalogue(dir: string = dataDir()): Catalogue {
  // The comment stops Turbopack's output file tracing from following this folder, whose name it cannot know when it
  // builds, which would otherwise copy the whole project into the server output ("Dynamic filesystem access causes
  // tracing of the whole project"). The map files are read at run time from data/ and are not part of the build.
  const key = resolve(/*turbopackIgnore: true*/ dir);
  const known = loaded.get(key);
  if (known) return known;
  const file = join(key, "index.json");
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new Error(`${file} is missing: run \`npm run data\``);
    throw e;
  }
  const catalogue = parseCatalogue(parseJson(text, file), file);
  loaded.set(key, catalogue);
  return catalogue;
}

/** Each map id once, in the order the index first names it. */
export function distinctIds(c: Catalogue): string[] {
  return [...new Set(c.maps.map((m) => m.id))];
}

/** The entry of `mapId` whose span holds `year` (both ends included), if there is one. */
export function spanFor(c: Catalogue, mapId: string, year: number): MapEntry | undefined {
  return c.maps.find((m) => m.id === mapId && m.startYear <= year && year <= m.endYear);
}

/** The path of a map's file. The id is checked first, so a path is only ever built from a well-formed id. */
function mapFile(mapId: string, kind: "play" | "reveal", dir: string): string {
  if (!isMapId(mapId)) throw new Error("bad map id");
  return join(dir, "maps", `${mapId}.${kind}.json`);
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

/** The play file exactly as built (it is sent as it is), or null when the map has none. */
export async function playFile(mapId: string, dir: string = dataDir()): Promise<Buffer | null> {
  return readOrNull(mapFile(mapId, "play", dir));
}

/** True when the map has a play file. Cheaper than playFile when only the file's presence matters. */
export async function hasPlayFile(mapId: string, dir: string = dataDir()): Promise<boolean> {
  try {
    return (await stat(mapFile(mapId, "play", dir))).isFile();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw e;
  }
}

/** The map's names, one per shape of the play file and in its order, or null when the map has no reveal file. */
export async function reveal(mapId: string, dir: string = dataDir()): Promise<Reveal | null> {
  const bytes = await readOrNull(mapFile(mapId, "reveal", dir));
  if (bytes === null) return null;
  const label = `the reveal file of ${mapId}`;
  return parseReveal(parseJson(bytes.toString("utf8"), label), label);
}
