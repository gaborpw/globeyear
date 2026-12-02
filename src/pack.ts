// Packs the build output into the release archive the game's site downloads, pinned by tag and SHA-256.
// The archive is reproducible (the same files give the same bytes) so a checksum pinned from one run stays true: entries sorted by
// name, one fixed mtime, owner 0, no gzip name or timestamp. The tar is written here rather than by the system `tar`: bsdtar (macOS)
// and GNU tar (the release runner) have no flags in common for sorting and fixing owner and time, and a ustar writer is short.
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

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
 * Writes `outFile`: a gzip'd tar holding the contents of `distDir` at its root, plus the licence as `LICENSE`.
 * Throws when there is no `index.json`, no file under `maps/`, or no licence file, so a half-built dist is never released.
 * `entries` is every path in the archive in archive order.
 */
export async function pack(
  distDir: string,
  licenceFile: string,
  outFile: string,
): Promise<{ sha256: string; bytes: number; entries: string[] }> {
  let names: string[];
  try {
    names = await filesUnder(distDir);
  } catch (e) {
    throw new Error(`cannot read ${distDir}: ${(e as Error).message}`);
  }
  if (!names.includes("index.json")) throw new Error(`${distDir}/index.json is missing: run npm run build`);
  if (!names.some((n) => n.startsWith("maps/"))) throw new Error(`${distDir}/maps is empty: run npm run build`);
  if (names.includes("LICENSE")) throw new Error("dist must not hold its own LICENSE");

  let licence: Buffer;
  try {
    licence = await readFile(licenceFile);
  } catch {
    throw new Error(`licence file is missing: ${licenceFile}`);
  }

  const sorted = [...names, "LICENSE"].sort(compare);
  const blocks: Buffer[] = [];
  for (const name of sorted) blocks.push(entry(name, name === "LICENSE" ? licence : await readFile(join(distDir, name))));
  blocks.push(Buffer.alloc(1024)); // the tar's end: two empty blocks
  // gzipSync writes no file name and a zero timestamp, so nothing about this machine or this minute is in the bytes.
  const bytes = gzipSync(Buffer.concat(blocks), { level: 9 });
  await writeFile(outFile, bytes);
  return { sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length, entries: sorted };
}
