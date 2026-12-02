// SHA-256 helpers that pin downloaded source files, so every build starts from identical inputs.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";

/** Hex SHA-256 of a file, read as a stream so a large file is never held in memory. */
export async function sha256(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

/** Resolves when the file's SHA-256 equals `expected`; otherwise rejects naming the file and both values. */
export async function verify(file: string, expected: string): Promise<void> {
  const actual = await sha256(file);
  if (actual !== expected) {
    throw new Error(`checksum mismatch: ${file} expected ${expected} got ${actual}`);
  }
}
