// Packs dist/ into the release archive: `node scripts/pack.ts <tag> [outDir]` (outDir defaults to out).
// The release workflow runs it after the build and uploads what it wrote. Prints exactly two lines: the archive path, then `SHA-256: <hex>`.
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { archiveName, pack } from "../src/pack.ts";

const [tag, outDir = "out"] = process.argv.slice(2);
if (tag === undefined) {
  console.error("usage: node scripts/pack.ts <tag> [outDir]");
  process.exit(1);
}

try {
  const out = join(outDir, archiveName(tag));
  await mkdir(outDir, { recursive: true });
  const { sha256 } = await pack("dist", "LICENSE", out);
  console.log(out);
  console.log(`SHA-256: ${sha256}`);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
