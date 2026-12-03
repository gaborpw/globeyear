// `npm run data`: fills the site's data/ folder with index.json and maps/, which src/server/catalogue.ts reads.
//   local (the default): copies them from the repository's own dist/, built by `npm run build` at the root.
//   release (when DATA_RELEASE is set, like v0.1.0): downloads globeyear-data-<DATA_RELEASE>.tgz from that GitHub
//   release, checks its SHA-256 against DATA_SHA256 before anything is unpacked, and unpacks it.
// Either way only index.json and the files maps/<id>.play.json and maps/<id>.reveal.json are taken, and for each older
// era the data has (eras/<era>/index.json, from a data build or release that holds the eras), that index and its
// eras/<era>/maps/<id>.play.json and .reveal.json; anything else (eras/LICENSE.md and CREDITS.md among it) is
// ignored. Data without eras/ gives the modern era alone, and the site hides the older ones. Anything else is ignored, and an archive entry that is a link, a folder or another special type, or whose path is absolute or holds
// "..", is refused. The new folder is built beside the target, checked (each index parses and every map in it has both
// files, and no era has map files without its index), and only then swapped in, so data/ is never left half-written and no stale file survives in it.
// The repository is private: a token in DATA_RELEASE_TOKEN (read access to Contents is enough) is sent to GitHub's API
// host only, over https, and never printed or written. White space at its end is removed; any other character that is
// not visible ASCII refuses it before any request. Without one, the public download address is used.
// Run by Node's built-in TypeScript support (`node scripts/sync-data.ts`), so it uses erasable syntax only and imports
// our own files with their .ts extension. `npm run data` loads site/.env if there is one; real environment variables win.
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { constants } from "node:fs";
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { CATALOGUE_ERAS, MAP_ID, parseCatalogue, parseJson } from "../src/server/catalogue-schema.ts";
import type { CatalogueEra } from "../src/server/catalogue-schema.ts";

const REPOSITORY = "gaborpw/globeyear";
const API = "https://api.github.com";
/** The newest version of GitHub's REST API (docs.github.com, "API Versions"); 2022-11-28 is supported until March 2028. */
const API_VERSION = "2026-03-10";
const MISSING_BUILD = "run `npm run build` at the repository root first";
const MAP_FILE = new RegExp(`^${MAP_ID.source.slice(1, -1)}\\.(play|reveal)\\.json$`);
/**
 * The real archive (about 37 MB) unpacks to about 136 MB with the older eras, about 15 MB without; anything past this
 * is not one of ours.
 */
const MAX_UNPACKED = 256 * 1024 * 1024;
/** The older eras, whose files are under eras/<era>/ when the data has them. */
const OLDER_ERAS = CATALOGUE_ERAS.filter((era): era is Exclude<CatalogueEra, "modern"> => era !== "modern");
/** Copied as a clone where the disk can (APFS, Btrfs), which takes no room until one copy changes; else a plain copy. */
const CLONE = constants.COPYFILE_FICLONE;

export type Download = (tag: string, token: string | undefined) => Promise<Buffer>;
export type Paths = { distDir: string; target: string };
/** Where the data came from, the modern maps, the maps of each older era it holds, and every file written. */
export type Summary = { source: string; maps: number; eras: Partial<Record<CatalogueEra, number>>; files: number };

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const set = (value: string | undefined) => (value === undefined || value === "" ? undefined : value);
const isMissing = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";

/** Fills `paths.target` the way the environment says: from a release when DATA_RELEASE is set, otherwise from dist/. */
export async function sync(env: Record<string, string | undefined>, paths: Paths, download: Download = downloadRelease): Promise<Summary> {
  const tag = set(env.DATA_RELEASE);
  if (tag === undefined) return syncLocal(paths);

  // All three values are checked before any request is made.
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error(`DATA_RELEASE must look like v1.2.3, got ${JSON.stringify(tag)}`);
  const expected = set(env.DATA_SHA256);
  if (expected === undefined) throw new Error("DATA_SHA256 must be set when DATA_RELEASE is: copy it from the release notes");
  if (!/^[0-9a-f]{64}$/.test(expected)) throw new Error("DATA_SHA256 must be 64 lower-case hex characters");
  const token = tokenFrom(env.DATA_RELEASE_TOKEN);

  const archive = await download(tag, token);
  const actual = sha256(archive);
  if (actual !== expected) {
    throw new Error(`globeyear-data-${tag}.tgz does not match DATA_SHA256: expected ${expected}, got ${actual}`);
  }
  const files = filesFromArchive(archive);
  const counts = await replaceDir(paths.target, async (dir) => {
    await mkdir(join(dir, "maps"));
    for (const [name, body] of files) {
      const path = join(dir, ...name.split("/"));
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, body);
    }
  });
  return { source: `release ${tag}, SHA-256 checked`, ...counts };
}

/**
 * DATA_RELEASE_TOKEN as it is to be sent, or undefined when it is unset or empty. White space at its end (a copied
 * secret or a line of a .env file often ends in a line break) is removed. Anything else that is not visible ASCII
 * refuses it: fetch refuses a header holding a line break with a message that quotes the whole header, token and all.
 * The error says what is wrong and holds no part of the token.
 */
function tokenFrom(value: string | undefined): string | undefined {
  const token = set(value?.trimEnd());
  if (token !== undefined && !/^[\x21-\x7e]+$/.test(token)) {
    throw new Error(
      "DATA_RELEASE_TOKEN may hold only visible ASCII characters, but it has a space, a line break or another character in it or at its start: copy it again",
    );
  }
  return token;
}

/** True when `path` is a regular file (not a link to one); false when there is nothing there. */
async function isFile(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isFile();
  } catch (e) {
    if (isMissing(e)) return false;
    throw e;
  }
}

/** The map files in `mapsDir`, by name; none when it is missing. */
async function mapFiles(mapsDir: string): Promise<string[]> {
  try {
    // A Dirent describes the entry itself, so a link is not a file here and is left out.
    return (await readdir(mapsDir, { withFileTypes: true })).filter((d) => d.isFile() && MAP_FILE.test(d.name)).map((d) => d.name);
  } catch (e) {
    if (isMissing(e)) return []; // no maps/ at all: the check names what is missing
    throw e;
  }
}

/** Copies an index.json and the map files beside it from `from` into `to`. */
async function copyIndexAndMaps(from: string, to: string): Promise<void> {
  const names = await mapFiles(join(from, "maps"));
  await mkdir(join(to, "maps"), { recursive: true });
  await copyFile(join(from, "index.json"), join(to, "index.json"), CLONE);
  for (const name of names) await copyFile(join(from, "maps", name), join(to, "maps", name), CLONE);
}

async function syncLocal({ distDir, target }: Paths): Promise<Summary> {
  const index = join(distDir, "index.json");
  try {
    if (!(await lstat(index)).isFile()) throw new Error(`${index} is not a regular file`);
  } catch (e) {
    if (isMissing(e)) throw new Error(MISSING_BUILD);
    throw e;
  }
  const eras: string[] = [];
  for (const era of OLDER_ERAS) {
    if (await isFile(join(distDir, "eras", era, "index.json"))) eras.push(era);
    // an era's map files with no index are a broken build, refused as the release way refuses them, not left out
    else if ((await mapFiles(join(distDir, "eras", era, "maps"))).length > 0) throw new Error(`eras/${era} has map files but no index.json`);
  }
  const counts = await replaceDir(target, async (dir) => {
    await copyIndexAndMaps(distDir, dir);
    for (const era of eras) await copyIndexAndMaps(join(distDir, "eras", era), join(dir, "eras", era));
  });
  return { source: distDir, ...counts };
}

/**
 * Builds a new folder beside `target` with `fill`, checks it, then puts it in the target's place. The old folder is
 * moved aside first and removed last (a folder cannot be renamed over one that has files in it). On any failure up to
 * the swap the new folder is removed and the target is as it was, so the target is never left half-written.
 * Removing the old folder is clean-up after the swap, when the new data is already in place: if it fails (a file in
 * it that cannot be deleted, say), the old copy may be left behind beside the target, a warning on stderr names it,
 * and the update still succeeds. The next run picks new random names and leaves that copy alone, and site/.gitignore
 * keeps such folders (`.data-*`) out of git.
 */
async function replaceDir(target: string, fill: (dir: string) => Promise<void>): Promise<Omit<Summary, "source">> {
  const parent = dirname(target);
  await mkdir(parent, { recursive: true });
  const fresh = await mkdtemp(join(parent, `.${basename(target)}-new-`));
  const old = `${fresh}-old`;
  try {
    await fill(fresh);
    const counts = await checkComplete(fresh);
    let movedOld = false;
    try {
      await rename(target, old);
      movedOld = true;
    } catch (e) {
      if (!isMissing(e)) throw e;
    }
    try {
      await rename(fresh, target);
    } catch (e) {
      if (movedOld) await rename(old, target);
      throw e;
    }
    if (movedOld) {
      try {
        await rm(old, { recursive: true, force: true });
      } catch (e) {
        console.warn(
          `npm run data: warning: the new data is in place, but the old copy could not be removed (${(e as Error).message}): ${old} is left behind and can be deleted by hand`,
        );
      }
    }
    return counts;
  } finally {
    await rm(fresh, { recursive: true, force: true });
  }
}

/**
 * The folder's index.json, and each older era's under eras/, parses, and every map each names has both its files. An
 * era folder with no index.json is refused. Counts the distinct maps of each and every file.
 */
async function checkComplete(dir: string): Promise<Omit<Summary, "source">> {
  const missing: string[] = [];
  /** The distinct maps the index in `folder` (relative to `dir`, "" for the modern one) names, each checked for both files. */
  const check = async (folder: string, era: CatalogueEra): Promise<number> => {
    const at = (name: string) => (folder === "" ? name : `${folder}/${name}`);
    const label = `the copied ${at("index.json")}`;
    const catalogue = parseCatalogue(parseJson(await readFile(join(dir, at("index.json")), "utf8"), label), label, era);
    const ids = [...new Set(catalogue.maps.map((m) => m.id))];
    for (const id of ids) {
      for (const kind of ["play", "reveal"]) {
        const name = at(`maps/${id}.${kind}.json`);
        if (!(await isFile(join(dir, name)))) missing.push(name);
      }
    }
    return ids.length;
  };

  const maps = await check("", "modern");
  let files = 1 + (await readdir(join(dir, "maps"))).length;
  const eras: Summary["eras"] = {};
  for (const era of OLDER_ERAS) {
    const folder = `eras/${era}`;
    const there = await readdir(join(dir, folder)).then(() => true, (e: unknown) => (isMissing(e) ? false : Promise.reject(e)));
    if (!there) continue;
    if (!(await isFile(join(dir, folder, "index.json")))) throw new Error(`${folder} has map files but no index.json`);
    eras[era] = await check(folder, era);
    files += 1 + (await readdir(join(dir, folder, "maps")).catch(() => [])).length;
  }
  if (missing.length > 0) {
    const shown = missing.slice(0, 5).join(", ") + (missing.length > 5 ? ` and ${missing.length - 5} more` : "");
    throw new Error(`the map files are incomplete: the index names ${shown}, which ${missing.length === 1 ? "is" : "are"} missing`);
  }
  return { maps, eras, files };
}

/**
 * The files to keep from a release archive, by path. Every entry is checked before anything is written: one that is
 * not a regular file, or whose path is absolute or holds "..", refuses the whole archive. Of the rest only index.json
 * and maps/<id>.play.json or .reveal.json are kept, and for an older era eras/<era>/index.json and
 * eras/<era>/maps/<id>.play.json or .reveal.json.
 */
export function filesFromArchive(tgz: Buffer): Map<string, Buffer> {
  let tar: Buffer;
  try {
    tar = gunzipSync(tgz, { maxOutputLength: MAX_UNPACKED });
  } catch (e) {
    throw new Error(`the archive cannot be unpacked: ${(e as Error).message}`);
  }
  const kept = new Map<string, Buffer>();
  for (const { name, type, body } of tarEntries(tar)) {
    const shown = JSON.stringify(name);
    if (type !== "0") throw new Error(`archive entry ${shown} refused: not a regular file (type ${JSON.stringify(type)})`);
    if (name === "" || /^([/\\]|[A-Za-z]:)/.test(name)) throw new Error(`archive entry ${shown} refused: absolute or empty path`);
    if (name.split(/[/\\]/).includes("..")) throw new Error(`archive entry ${shown} refused: ".." in its path`);
    const parts = name.split("/");
    // an older era's files are the modern ones' under eras/<era>/
    const own = parts.length >= 3 && parts[0] === "eras" && (OLDER_ERAS as readonly string[]).includes(parts[1]) ? parts.slice(2) : parts;
    const wanted =
      (own.length === 1 && own[0] === "index.json") || (own.length === 2 && own[0] === "maps" && MAP_FILE.test(own[1]));
    if (!wanted) continue;
    if (kept.has(name)) throw new Error(`archive entry ${shown} refused: it appears twice`);
    kept.set(name, body);
  }
  return kept;
}

/**
 * The entries of a ustar archive, as src/pack.ts at the repository root writes it: 512-byte headers, each followed by
 * its content padded to 512 bytes, and two empty blocks at the end. A reader of our own, rather than a tar package,
 * because the format is this short, the archive's writer is ours too, and it adds no dependency to the build. Each
 * header's checksum is checked; base-256 sizes, long-name extensions and the like are not read, and their entry
 * types are refused by the caller.
 */
function* tarEntries(tar: Buffer): Generator<{ name: string; type: string; body: Buffer }> {
  const text = (h: Buffer, at: number, length: number) => {
    const field = h.subarray(at, at + length);
    const end = field.indexOf(0);
    return field.subarray(0, end === -1 ? length : end).toString("utf8");
  };
  for (let at = 0; at + 512 <= tar.length; ) {
    const h = tar.subarray(at, at + 512);
    if (h.every((b) => b === 0)) return; // the end of the archive
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
    const stored = text(h, 148, 8).trim();
    if (!/^[0-7]+$/.test(stored) || parseInt(stored, 8) !== sum) throw new Error(`the archive is damaged: bad header at byte ${at}`);
    const sizeField = text(h, 124, 12).trim();
    if (!/^[0-7]+$/.test(sizeField)) throw new Error(`the archive is damaged: bad size at byte ${at}`);
    const size = parseInt(sizeField, 8);
    const prefix = text(h, 257, 6) === "ustar" ? text(h, 345, 155) : "";
    const name = prefix === "" ? text(h, 0, 100) : `${prefix}/${text(h, 0, 100)}`;
    const type = h[156] === 0 ? "0" : String.fromCharCode(h[156]);
    const start = at + 512;
    if (start + size > tar.length) throw new Error(`the archive is damaged: ${JSON.stringify(name)} runs past its end`);
    yield { name, type, body: tar.subarray(start, start + size) };
    at = start + Math.ceil(size / 512) * 512;
  }
  throw new Error("the archive is damaged: it has no end marker");
}

/**
 * Downloads the release archive. With a token it uses GitHub's REST API, as its documentation describes for a private
 * repository: "Get a release by tag name" for the asset's id, then "Get a release asset" with
 * `Accept: application/octet-stream`, which answers with the bytes (200) or a redirect (302) to a signed address on
 * another host. Redirects are followed here, one at a time, and the token goes only to https://api.github.com: it is
 * never sent to the address a redirect points to. Without a token it uses the public download address.
 * `fetchImpl` is there so a test can stand in for the network.
 */
export async function downloadRelease(tag: string, token: string | undefined, fetchImpl: typeof fetch = fetch): Promise<Buffer> {
  const asset = `globeyear-data-${tag}.tgz`;
  if (token === undefined) {
    const res = await fetchImpl(`https://github.com/${REPOSITORY}/releases/download/${tag}/${asset}`, { redirect: "follow" });
    if (!res.ok) {
      const hint = res.status === 404 ? " (the repository is private: set DATA_RELEASE_TOKEN)" : "";
      throw new Error(`downloading ${asset} failed: HTTP ${res.status}${hint}`);
    }
    return Buffer.from(await res.arrayBuffer());
  }

  const release = await get(`${API}/repos/${REPOSITORY}/releases/tags/${tag}`, "application/vnd.github+json", token, fetchImpl, `release ${tag}`);
  const assets: unknown = (parseJson(await release.text(), `the release ${tag}`) as { assets?: unknown }).assets;
  const found = Array.isArray(assets) ? assets.find((a) => a?.name === asset) : undefined;
  if (!found || !Number.isSafeInteger(found.id)) throw new Error(`release ${tag} has no asset named ${asset}`);
  const res = await get(`${API}/repos/${REPOSITORY}/releases/assets/${found.id}`, "application/octet-stream", token, fetchImpl, asset);
  return Buffer.from(await res.arrayBuffer());
}

/** A GET that follows up to five redirects itself, sending the token only while the address is GitHub's API over https. */
async function get(url: string, accept: string, token: string, fetchImpl: typeof fetch, what: string): Promise<Response> {
  let next = new URL(url);
  for (let hop = 0; hop <= 5; hop++) {
    const headers: Record<string, string> = { Accept: accept };
    if (next.origin === API) {
      headers.Authorization = `Bearer ${token}`;
      headers["X-GitHub-Api-Version"] = API_VERSION;
    }
    const res = await fetchImpl(next, { headers, redirect: "manual" });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (location === null) throw new Error(`fetching ${what}: HTTP ${res.status} with no address to go to`);
      next = new URL(location, next);
      if (next.protocol !== "https:") throw new Error(`fetching ${what}: refused a redirect that is not https`);
      continue;
    }
    if (!res.ok) {
      const hint =
        res.status === 401 ? " (DATA_RELEASE_TOKEN was refused)" : res.status === 404 ? " (no such release, or the token cannot read the repository's contents)" : "";
      throw new Error(`fetching ${what} failed: HTTP ${res.status}${hint}`);
    }
    return res;
  }
  throw new Error(`fetching ${what}: too many redirects`);
}

/**
 * Whether this file is the one Node was started with. import.meta.main says so from Node 24.2; on 24.0 and 24.1 it is
 * undefined, so then the path Node was given (process.argv[1]) is compared with this file's, both with links followed.
 * Both come in as arguments, so a test can check either way without depending on the Node it runs on.
 */
export function isEntryPoint(meta: { main?: boolean; url: string }, argv1: string | undefined): boolean {
  if (meta.main === true) return true;
  if (argv1 === undefined) return false;
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(meta.url));
  } catch {
    return false; // a path that does not exist is not this file
  }
}

/** `text` with every copy of the token, without the white space around it, replaced by [token]. */
export function maskToken(text: string, token: string | undefined): string {
  const sent = token?.trim();
  return sent ? text.replaceAll(sent, "[token]") : text;
}

if (isEntryPoint(import.meta, process.argv[1])) {
  const site = join(import.meta.dirname, "..");
  try {
    const { source, maps, eras, files } = await sync(process.env, { distDir: join(site, "..", "dist"), target: join(site, "data") });
    const older = Object.entries(eras).map(([era, n]) => `, ${n} ${era}`).join("");
    console.log(`data: ${files} files (${maps} maps${older}) from ${source} into ${join(site, "data")}`);
  } catch (e) {
    // fetch reports a network failure as "fetch failed" and keeps the reason (DNS, TLS, refused) in `cause`.
    const cause = (e as Error).cause instanceof Error ? ` (${((e as Error).cause as Error).message})` : "";
    // The token is checked before any request, and no message of ours is built from it. Masking it here anyway is
    // defence in depth: if a library's message ever quotes a request header, the token still does not reach stderr.
    console.error(maskToken(`npm run data: ${(e as Error).message}${cause}`, process.env.DATA_RELEASE_TOKEN));
    process.exitCode = 1;
  }
}
