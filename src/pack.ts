// Packs the build output into the release archive the game's site downloads, pinned by tag and SHA-256.
// The tar inside is reproducible (the same files give the same tar bytes on any machine): entries sorted by name, one fixed mtime,
// owner 0. The gzip wrapper is not promised identical across machines (Node's bundled zlib may differ by CPU or Node version), so
// the .tgz's SHA-256 is what a downloader checks and the site pins, and `tarSha256` is what to compare for a rebuild. The tar is written here rather than by the system `tar`: bsdtar (macOS)
// and GNU tar (the release runner) have no flags in common for sorting and fixing owner and time, and a ustar writer is short.
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

/** 2020-01-01 00:00:00 UTC, the one modification time every entry carries. */
const MTIME = 1577836800;

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The archive's file name. Throws unless the tag is exactly `v<major>.<minor>.<patch>`, so a tag never reaches a path unchecked. */
export function archiveName(tag: string): string {
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error(`tag must look like v1.2.3, got ${JSON.stringify(tag)}`);
  return `globeyear-data-${tag}.tgz`;
}

const octal = (n: number, width: number) => n.toString(8).padStart(width - 1, "0") + "\0";

/** One ustar entry: a 512-byte header, then the content padded with zeros to a 512-byte multiple. */
function entry(name: string, body: Buffer): Buffer {
  const nameBytes = Buffer.from(name, "utf8");
  // The 100-byte name field is all a short path needs; longer names would need ustar's prefix field, which no release file uses.
  if (nameBytes.length > 100 || nameBytes.length !== name.length) throw new Error(`path not storable in the archive: ${name}`);
  const h = Buffer.alloc(512);
  nameBytes.copy(h, 0);
  h.write(octal(0o644, 8), 100, "latin1");
  h.write(octal(0, 8), 108, "latin1"); // uid
  h.write(octal(0, 8), 116, "latin1"); // gid
  h.write(octal(body.length, 12), 124, "latin1");
  h.write(octal(MTIME, 12), 136, "latin1");
  h.write("        ", 148, "latin1"); // the checksum counts these eight bytes as spaces
  h.write("0", 156, "latin1"); // regular file
  h.write("ustar\0" + "00", 257, "latin1");
  let sum = 0;
  for (const byte of h) sum += byte;
  h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, "latin1");
  const pad = Buffer.alloc((512 - (body.length % 512)) % 512);
  return Buffer.concat([h, body, pad]);
}

/** Every regular file under `dir` as a path with `/` separators, relative to `dir`. Anything else (a link, say) is an error. */
async function filesUnder(dir: string, prefix = ""): Promise<string[]> {
  const found: string[] = [];
  for (const d of await readdir(dir, { withFileTypes: true })) {
    const rel = prefix + d.name;
    if (d.isDirectory()) found.push(...(await filesUnder(join(dir, d.name), rel + "/")));
    else if (d.isFile()) found.push(rel);
    else throw new Error(`not a regular file or folder: ${rel}`);
  }
  return found;
}

/**
 * Refuses a half-built `eras/`: each era folder (`eras/<era>/`) must hold an `index.json` that parses, every map id it names must have both its play and
 * its reveal file under `maps/`, and every file under `maps/` must belong to a map the index names.
 */
async function checkEras(distDir: string, eras: string[]): Promise<void> {
  const byEra = new Map<string, string[]>();
  for (const n of eras) {
    const parts = n.split("/");
    if (parts.length < 3) continue; // eras/LICENSE.md and eras/CREDITS.md
    byEra.set(parts[1], [...(byEra.get(parts[1]) ?? []), parts.slice(2).join("/")]);
  }
  for (const [era, files] of [...byEra].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const where = `${distDir}/eras/${era}`;
    if (!files.includes("index.json")) throw new Error(`${where}/index.json is missing: run npm run build`);
    let ids: string[];
    try {
      const index = JSON.parse(await readFile(join(distDir, "eras", era, "index.json"), "utf8")) as { maps?: Array<{ id?: unknown }> };
      ids = [...new Set((index.maps ?? []).map(m => String(m.id)))];
    } catch {
      throw new Error(`${where}/index.json does not parse: run npm run build`);
    }
    const wanted = new Set(ids.flatMap(id => [`maps/${id}.play.json`, `maps/${id}.reveal.json`]));
    for (const w of [...wanted].sort()) if (!files.includes(w)) throw new Error(`${where}/${w} is missing: the index names it`);
    for (const f of files) if (f !== "index.json" && !wanted.has(f)) throw new Error(`${where}/${f} is not a map its index names`);
  }
}

/**
 * Writes `outFile`: a gzip'd tar holding `index.json` and everything under `maps/` and `eras/` from `distDir` at its root, plus the licence as `LICENSE`.
 * `eras/` is the three older eras built from Cliopatria (CC BY 4.0), with Cliopatria's own `LICENSE.md` and the credit (`CREDITS.md`) beside them.
 * Anything else in `distDir` (the pre-1880 `snapshots/`, built from third-party GPL-3.0 historical-basemaps data that no game mode uses) is left out of the release.
 * Throws when there is no `index.json`, no file under `maps/`, or no licence file, so a half-built dist is never released; when `eras/` is there without its
 * `LICENSE.md` or `CREDITS.md`, or an era's index and map files do not match (checkEras); and, with `requireEras` (the release), when there is no `eras/` at all.
 * `entries` is every path in the archive in archive order.
 */
export async function pack(
  distDir: string,
  licenceFile: string,
  outFile: string,
  options: { requireEras?: boolean } = {},
): Promise<{ sha256: string; tarSha256: string; bytes: number; entries: string[] }> {
  let names: string[];
  try {
    names = await filesUnder(distDir);
  } catch (e) {
    throw new Error(`cannot read ${distDir}: ${(e as Error).message}`);
  }
  if (!names.includes("index.json")) throw new Error(`${distDir}/index.json is missing: run npm run build`);
  if (!names.some((n) => n.startsWith("maps/"))) throw new Error(`${distDir}/maps is empty: run npm run build`);
  if (names.includes("LICENSE")) throw new Error("dist must not hold its own LICENSE");
  const eras = names.filter(n => n.startsWith("eras/"));
  if (options.requireEras && eras.length === 0) throw new Error(`${distDir}/eras is missing: run npm run fetch and npm run build`);
  if (eras.length > 0) for (const needed of ["eras/LICENSE.md", "eras/CREDITS.md"]) if (!names.includes(needed)) throw new Error(`${distDir}/${needed} is missing: the older eras must travel with Cliopatria's licence and credit`);
  await checkEras(distDir, eras);

  let licence: Buffer;
  try {
    licence = await readFile(licenceFile);
  } catch {
    throw new Error(`licence file is missing: ${licenceFile}`);
  }

  const released = names.filter((n) => n === "index.json" || n.startsWith("maps/") || n.startsWith("eras/"));
  const sorted = [...released, "LICENSE"].sort(compare);
  const blocks: Buffer[] = [];
  for (const name of sorted) blocks.push(entry(name, name === "LICENSE" ? licence : await readFile(join(distDir, name))));
  blocks.push(Buffer.alloc(1024)); // the tar's end: two empty blocks
  const tar = Buffer.concat(blocks);
  // gzipSync writes no file name and a zero timestamp. Its OS byte (offset 9) is the platform's (0x13 on macOS, 3 on Linux),
  // so it is set to 255, "unknown", to remove that known difference.
  const bytes = gzipSync(tar, { level: 9 });
  bytes[9] = 255;
  await writeFile(outFile, bytes);
  const hex = (b: Buffer) => createHash("sha256").update(b).digest("hex");
  return { sha256: hex(bytes), tarSha256: hex(tar), bytes: bytes.length, entries: sorted };
}

/**
 * Every file of an archive `pack` wrote, by path, in archive order: for reading a published release back (scripts/record-release.ts). Only what
 * `pack` writes is read: ustar headers with a valid checksum, regular files, and the two empty blocks at the end. Anything else throws.
 */
export function unpack(tgz: Buffer): Map<string, Buffer> {
  let tar: Buffer;
  try {
    tar = gunzipSync(tgz);
  } catch (e) {
    throw new Error(`not a release archive: ${(e as Error).message}`);
  }
  const text = (h: Buffer, at: number, length: number) => {
    const field = h.subarray(at, at + length);
    const end = field.indexOf(0);
    return field.subarray(0, end === -1 ? length : end).toString("utf8");
  };
  const files = new Map<string, Buffer>();
  for (let at = 0; at + 512 <= tar.length; ) {
    const h = tar.subarray(at, at + 512);
    if (h.every((b) => b === 0)) return files;
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
    const stored = text(h, 148, 8).trim();
    const size = text(h, 124, 12).trim();
    if (!/^[0-7]+$/.test(stored) || parseInt(stored, 8) !== sum || !/^[0-7]+$/.test(size)) throw new Error(`the archive is damaged: bad header at byte ${at}`);
    const name = text(h, 0, 100);
    if (h[156] !== 0x30 && h[156] !== 0) throw new Error(`the archive holds ${JSON.stringify(name)}, which is not a regular file`);
    const start = at + 512;
    const end = start + parseInt(size, 8);
    if (end > tar.length) throw new Error(`the archive is damaged: ${JSON.stringify(name)} runs past its end`);
    files.set(name, tar.subarray(start, end));
    at = start + Math.ceil((end - start) / 512) * 512;
  }
  throw new Error("the archive is damaged: it has no end marker");
}
