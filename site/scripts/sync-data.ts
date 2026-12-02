// `npm run data`: fills the site's data/ folder with index.json and maps/, which src/server/catalogue.ts reads.
//   local (the default): copies them from the repository's own dist/, built by `npm run build` at the root.
//   release (when DATA_RELEASE is set, like v0.1.0): downloads globeyear-data-<DATA_RELEASE>.tgz from that GitHub
//   release, checks its SHA-256 against DATA_SHA256 before anything is unpacked, and unpacks it.
// Either way only index.json and the files maps/<id>.play.json and maps/<id>.reveal.json are taken; anything else is
// ignored, and an archive entry that is a link, a folder or another special type, or whose path is absolute or holds
// "..", is refused. The new folder is built beside the target, checked (the index parses and every map in it has both
// files), and only then swapped in, so data/ is never left half-written and no stale file survives.
// The repository is private: a token in DATA_RELEASE_TOKEN (read access to Contents is enough) is sent to GitHub's API
// host only, over https, and never printed or written. Without one, the public download address is used.
// Run by Node's built-in TypeScript support (`node scripts/sync-data.ts`), so it uses erasable syntax only and imports
// our own files with their .ts extension. `npm run data` loads site/.env if there is one; real environment variables win.
import { createHash } from "node:crypto";
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { MAP_ID, parseCatalogue, parseJson } from "../src/server/catalogue-schema.ts";

const REPOSITORY = "gaborpw/globeyear";
const API = "https://api.github.com";
/** The newest version of GitHub's REST API (docs.github.com, "API Versions"); 2022-11-28 is supported until March 2028. */
const API_VERSION = "2026-03-10";
const MISSING_BUILD = "run `npm run build` at the repository root first";
const MAP_FILE = new RegExp(`^${MAP_ID.source.slice(1, -1)}\\.(play|reveal)\\.json$`);
/** The real archive unpacks to about 15 MB; anything past this is not one of ours. */
const MAX_UNPACKED = 256 * 1024 * 1024;

export type Download = (tag: string, token: string | undefined) => Promise<Buffer>;
export type Paths = { distDir: string; target: string };
export type Summary = { source: string; maps: number; files: number };

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const set = (value: string | undefined) => (value === undefined || value === "" ? undefined : value);
const isMissing = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";

/** Fills `paths.target` the way the environment says: from a release when DATA_RELEASE is set, otherwise from dist/. */
export async function sync(env: Record<string, string | undefined>, paths: Paths, download: Download = downloadRelease): Promise<Summary> {
  const tag = set(env.DATA_RELEASE);
  if (tag === undefined) return syncLocal(paths);

  // Both values are checked before any request is made.
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error(`DATA_RELEASE must look like v1.2.3, got ${JSON.stringify(tag)}`);
  const expected = set(env.DATA_SHA256);
  if (expected === undefined) throw new Error("DATA_SHA256 must be set when DATA_RELEASE is: copy it from the release notes");
  if (!/^[0-9a-f]{64}$/.test(expected)) throw new Error("DATA_SHA256 must be 64 lower-case hex characters");

  const archive = await download(tag, set(env.DATA_RELEASE_TOKEN));
  const actual = sha256(archive);
  if (actual !== expected) {
    throw new Error(`globeyear-data-${tag}.tgz does not match DATA_SHA256: expected ${expected}, got ${actual}`);
  }
  const files = filesFromArchive(archive);
  const counts = await replaceDir(paths.target, async (dir) => {
    await mkdir(join(dir, "maps"));
    for (const [name, body] of files) await writeFile(join(dir, ...name.split("/")), body);
  });
  return { source: `release ${tag}, SHA-256 checked`, ...counts };
}

async function syncLocal({ distDir, target }: Paths): Promise<Summary> {
  const index = join(distDir, "index.json");
  try {
    if (!(await lstat(index)).isFile()) throw new Error(`${index} is not a regular file`);
  } catch (e) {
    if (isMissing(e)) throw new Error(MISSING_BUILD);
    throw e;
  }
  const mapsDir = join(distDir, "maps");
  let names: string[] = [];
  try {
    // A Dirent describes the entry itself, so a link is not a file here and is left out.
    names = (await readdir(mapsDir, { withFileTypes: true })).filter((d) => d.isFile() && MAP_FILE.test(d.name)).map((d) => d.name);
  } catch (e) {
    if (!isMissing(e)) throw e; // no maps/ at all: the check below names what is missing
  }
  const counts = await replaceDir(target, async (dir) => {
    await copyFile(index, join(dir, "index.json"));
    await mkdir(join(dir, "maps"));
    for (const name of names) await copyFile(join(mapsDir, name), join(dir, "maps", name));
  });
  return { source: distDir, ...counts };
}

/**
 * Builds a new folder beside `target` with `fill`, checks it, then puts it in the target's place. The old folder is
 * moved aside first and removed last (a folder cannot be renamed over one that has files in it). On any failure the
 * new folder is removed and the target is as it was.
 */
async function replaceDir(target: string, fill: (dir: string) => Promise<void>): Promise<{ maps: number; files: number }> {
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
    if (movedOld) await rm(old, { recursive: true, force: true });
    return counts;
  } finally {
    await rm(fresh, { recursive: true, force: true });
  }
}

/** The folder's index.json parses, and every map it names has both its files. */
async function checkComplete(dir: string): Promise<{ maps: number; files: number }> {
  const label = "the copied index.json";
  const catalogue = parseCatalogue(parseJson(await readFile(join(dir, "index.json"), "utf8"), label), label);
  const ids = [...new Set(catalogue.maps.map((m) => m.id))];
  const missing: string[] = [];
  for (const id of ids) {
    for (const kind of ["play", "reveal"]) {
      const name = `${id}.${kind}.json`;
      const isFile = await lstat(join(dir, "maps", name)).then((s) => s.isFile(), () => false);
      if (!isFile) missing.push(`maps/${name}`);
    }
  }
  if (missing.length > 0) {
    const shown = missing.slice(0, 5).join(", ") + (missing.length > 5 ? ` and ${missing.length - 5} more` : "");
    throw new Error(`the map files are incomplete: index.json names ${shown}, which ${missing.length === 1 ? "is" : "are"} missing`);
  }
  return { maps: ids.length, files: 1 + (await readdir(join(dir, "maps"))).length };
}

/**
 * The files to keep from a release archive, by path. Every entry is checked before anything is written: one that is
 * not a regular file, or whose path is absolute or holds "..", refuses the whole archive. Of the rest only index.json
 * and maps/<id>.play.json or .reveal.json are kept.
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
    const wanted = name === "index.json" || (parts.length === 2 && parts[0] === "maps" && MAP_FILE.test(parts[1]));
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

if (import.meta.main) {
  const site = join(import.meta.dirname, "..");
  try {
    const { source, maps, files } = await sync(process.env, { distDir: join(site, "..", "dist"), target: join(site, "data") });
    console.log(`data: ${files} files (${maps} maps) from ${source} into ${join(site, "data")}`);
  } catch (e) {
    // fetch reports a network failure as "fetch failed" and keeps the reason (DNS, TLS, refused) in `cause`.
    // Neither holds a request header, so the token cannot appear here.
    const cause = (e as Error).cause instanceof Error ? ` (${((e as Error).cause as Error).message})` : "";
    console.error(`npm run data: ${(e as Error).message}${cause}`);
    process.exitCode = 1;
  }
}
