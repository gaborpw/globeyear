// Tests for unzipOnly, which reads the one file inside the pinned Cliopatria zip. The fixtures were made with the system `zip` command
// (`zip -X` deflated and `zip -X -0` stored), so the reader is checked against an archive it did not write.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { unzipOnly } from "../src/unzip.ts";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const plain = fixture("cliopatria-mini.geojson");
const deflated = fixture("cliopatria-mini.geojson.zip");
const stored = fixture("cliopatria-mini-stored.zip");

test("a deflated and a stored entry both come back byte for byte", () => {
  expect(unzipOnly(deflated, "cliopatria-mini.geojson").equals(plain)).toBe(true);
  expect(unzipOnly(stored, "cliopatria-mini.geojson").equals(plain)).toBe(true);
});

test("an archive whose one entry has another name is refused, naming the name asked for", () => {
  expect(() => unzipOnly(deflated, "cliopatria.geojson")).toThrow(/cliopatria\.geojson/);
});

test("a changed byte in the stored data fails the CRC check", () => {
  const bad = Buffer.from(stored);
  const at = bad.indexOf(Buffer.from("Gamma"));
  expect(at).toBeGreaterThan(0);
  bad[at] = "H".charCodeAt(0);
  expect(() => unzipOnly(bad, "cliopatria-mini.geojson")).toThrow(/CRC/);
});

test("a changed byte in the deflated data is refused", () => {
  const bad = Buffer.from(deflated);
  // The compressed data starts after the 30-byte local header, the name and the extra field.
  const start = 30 + bad.readUInt16LE(26) + bad.readUInt16LE(28);
  bad[start + 100] ^= 0xff;
  expect(() => unzipOnly(bad, "cliopatria-mini.geojson")).toThrow(/zip/);
});

test("an archive that says it holds two entries is refused", () => {
  const bad = Buffer.from(deflated);
  const eocd = bad.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  bad.writeUInt16LE(2, eocd + 8);
  bad.writeUInt16LE(2, eocd + 10);
  expect(() => unzipOnly(bad, "cliopatria-mini.geojson")).toThrow(/one entry/);
});

test("something that is not a zip is refused", () => {
  expect(() => unzipOnly(plain, "cliopatria-mini.geojson")).toThrow(/not a zip/);
  expect(() => unzipOnly(Buffer.alloc(0), "x")).toThrow(/not a zip/);
});

test("a cut-off archive is refused", () => {
  expect(() => unzipOnly(deflated.subarray(0, deflated.length - 30), "cliopatria-mini.geojson")).toThrow(/zip/);
});
