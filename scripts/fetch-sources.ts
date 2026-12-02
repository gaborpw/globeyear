// Downloads the pinned source datasets listed in sources.manifest.json into sources/.
// A file already present and matching its checksum is left alone; anything else is
// downloaded to a temporary name, verified, then renamed, so a failed or partial
// download never leaves a file a later run would trust. A manifest entry may only write inside sources/ and only fetch over https,
// and each download is given five minutes.
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { dirname, isAbsolute, join, relative } from "node:path";
import { pipeline } from "node:stream/promises";
import { sha256, verify } from "../src/checksum.ts";

type Entry = { url: string; sha256: string };

const root = join(import.meta.dirname, "..");
/** How long one download may take before it is given up: the largest source is about 100 MB, so a stalled connection cannot hold a CI job for hours. */
const DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000;

/** Where a manifest path writes: under `root`, and only inside its `sources/` folder. Throws naming the path otherwise, so a bad manifest cannot write over the repository or outside it. */
export function sourcePath(root: string, path: string): string {
  const file = join(root, path);
  const inside = relative(join(root, "sources"), file);
  if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) throw new Error(`manifest path ${JSON.stringify(path)} is not a file inside sources/`);
  return file;
}

/** A source is only ever fetched over https. */
export function requireHttps(url: string): string {
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new Error(`manifest URL ${JSON.stringify(url)} is not a valid https URL`); }
  if (parsed.protocol !== "https:") throw new Error(`manifest URL ${JSON.stringify(url)} is not https`);
  return url;
}

async function download(url: string, dest: string): Promise<void> {
  const res = await fetch(requireHttps(url), { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!res.ok || !res.body) throw new Error(`download failed: ${url} status ${res.status}`);
  await pipeline(res.body, createWriteStream(dest));
}

async function main(): Promise<void> {
  const manifest: Record<string, Entry> = JSON.parse(readFileSync(join(root, "sources.manifest.json"), "utf8"));
  // Every entry is checked before the first download, so a bad manifest changes nothing.
  for (const [path, entry] of Object.entries(manifest)) {
    sourcePath(root, path);
    requireHttps(entry.url);
  }
  let current = 0;
  let downloaded = 0;
  for (const [path, entry] of Object.entries(manifest)) {
    const file = sourcePath(root, path);
    if (existsSync(file) && (await sha256(file)) === entry.sha256) {
      current++;
      continue;
    }
    mkdirSync(dirname(file), { recursive: true });
    const part = `${file}.part`;
    try {
      console.log(`downloading ${path}`);
      await download(entry.url, part);
      await verify(part, entry.sha256);
      renameSync(part, file);
      downloaded++;
    } finally {
      rmSync(part, { force: true });
    }
  }
  console.log(downloaded === 0 ? `${current} sources up to date` : `${downloaded} sources downloaded, ${current} up to date`);
}

// Only when started directly (`npm run fetch`): the tests import this file for the two checks above and must not download anything.
if (import.meta.main) await main();
