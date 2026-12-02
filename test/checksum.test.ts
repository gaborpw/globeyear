// Tests for the checksum helpers that pin downloaded sources.
import { expect, test } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verify } from "../src/checksum.ts";

test("verify names the file and both checksums", async () => {
  const f = join(mkdtempSync(join(tmpdir(), "checksum-")), "x.txt");
  writeFileSync(f, "hello");
  await expect(verify(f, "00")).rejects.toThrow(/checksum mismatch: .*x\.txt expected 00 got 2cf24dba/);
  await expect(verify(f, "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824")).resolves.toBeUndefined();
});
