// Records a published release's map ids in data/released-ids.json: `node scripts/record-release.ts <tag> <archive>`, where <archive> is that
// release's globeyear-data-<tag>.tgz (`gh release download <tag> --dir <folder>`). Run it after every release and commit the file: the next
// build aliases each recorded id it no longer draws (src/aliases.ts), and the release workflow refuses to build while a published release is
// missing from the file. Reads index.json and each eras/<era>/index.json of the archive; recording a release twice changes nothing.
// Prints the archive's SHA-256, which must match the SHA-256 line of the release notes.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { ALIAS_ERAS, formatReleased, parseReleased, recordRelease } from "../src/aliases.ts";
import type { AliasEra, Span } from "../src/aliases.ts";
import { archiveName, unpack } from "../src/pack.ts";

const FILE = new URL("../data/released-ids.json", import.meta.url);
const [tag, archive] = process.argv.slice(2);

try {
  if (tag === undefined || archive === undefined) throw new Error("usage: node scripts/record-release.ts <tag> <globeyear-data-<tag>.tgz>");
  if (basename(archive) !== archiveName(tag)) throw new Error(`the archive of ${tag} is called ${archiveName(tag)}, not ${basename(archive)}`);
  const bytes = await readFile(archive);
  const files = unpack(bytes);
  const indexes: Partial<Record<AliasEra, Span[]>> = {};
  for (const era of ALIAS_ERAS) {
    const name = era === "modern" ? "index.json" : `eras/${era}/index.json`;
    const body = files.get(name);
    if (body === undefined) {
      if (era === "modern") throw new Error(`${basename(archive)} has no index.json`);
      continue; // releases before the older eras (v0.1.0) have only the modern maps
    }
    const index = JSON.parse(body.toString("utf8")) as { era?: unknown; maps?: Array<{ id: string; startYear: number; endYear: number }> };
    if (index.era !== era || !Array.isArray(index.maps)) throw new Error(`${name} in ${basename(archive)} is not the ${era} index`);
    indexes[era] = index.maps.map(m => ({ id: m.id, startYear: m.startYear, endYear: m.endYear }));
  }
  const before = parseReleased(JSON.parse(await readFile(FILE, "utf8")));
  const after = recordRelease(before, tag, indexes);
  await writeFile(FILE, formatReleased(after));
  const added = ALIAS_ERAS.map(era => `${era} ${Object.keys(after.eras[era]).length - Object.keys(before.eras[era]).length}`).join(", ");
  console.log(`recorded ${tag} in data/released-ids.json (new ids: ${added})`);
  console.log(`SHA-256: ${createHash("sha256").update(bytes).digest("hex")} (compare with the release notes)`);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
