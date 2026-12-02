// Downloads the pinned source datasets listed in sources.manifest.json into sources/.
// A file already present and matching its checksum is left alone; anything else is
// downloaded to a temporary name, verified, then renamed, so a failed or partial
// download never leaves a file a later run would trust.
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { sha256, verify } from "../src/checksum.ts";

type Entry = { url: string; sha256: string };

const root = join(import.meta.dirname, "..");
const manifest: Record<string, Entry> = JSON.parse(readFileSync(join(root, "sources.manifest.json"), "utf8"));

async function download(url: string, dest: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`download failed: ${url} status ${res.status}`);
  await pipeline(res.body, createWriteStream(dest));
}

let current = 0;
let downloaded = 0;
for (const [path, entry] of Object.entries(manifest)) {
  const file = join(root, path);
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
