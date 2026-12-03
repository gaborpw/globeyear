// Tests for data/unclaimed.json's loader: the atoms nobody is ever given, and land with no recorded state on given dates before 1945.
import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { loadUnclaimed, noStateOn } from "../src/unclaimed.ts";

const entry = (over: Record<string, unknown> = {}) => ({ atoms: ["A0:BWA"], start: "1880-01-01", end: "1885-03-22", why: "no state recorded before the protectorate", ...over });
const file = (noState: unknown[] = []) => ({ atoms: ["A0:ATA"], why: { "A0:ATA": "Antarctica." }, noState });

test("loads the permanent list and the dated entries", () => {
  const u = loadUnclaimed(file([entry()]));
  expect(u.atoms).toEqual(["A0:ATA"]);
  expect(u.noState).toEqual([entry()]);
});

test("a file without noState has none", () => {
  expect(loadUnclaimed({ atoms: ["A0:ATA"], why: { "A0:ATA": "x" } }).noState).toEqual([]);
});

test.each([
  ["a bad date", { start: "1880-02-30" }, /noState\[0\]\.start/],
  ["an end before its start", { end: "1879-01-01", start: "1880-01-01" }, /noState\[0\]\.end/],
  ["a start before 1880", { start: "1879-12-31" }, /noState\[0\]\.start/],
  ["an end in 1945 or later", { end: "1945-01-01" }, /noState\[0\]\.end/],
  ["no reason", { why: "" }, /noState\[0\]\.why/],
  ["no atoms", { atoms: [] }, /noState\[0\]\.atoms/],
  ["a malformed atom id", { atoms: ["BWA"] }, /noState\[0\]\.atoms/],
  ["a repeated atom", { atoms: ["A0:BWA", "A0:BWA"] }, /noState\[0\]\.atoms/],
  ["a permanently unclaimed atom", { atoms: ["A0:ATA"] }, /noState\[0\]\.atoms.*A0:ATA/],
])("refuses %s", (_n, over, msg) => {
  expect(() => loadUnclaimed(file([entry(over)]))).toThrow(msg);
});

test("refuses a permanent atom with no reason, or a blank one", () => {
  expect(() => loadUnclaimed({ atoms: ["A0:AAA"], why: {} })).toThrow(/why: A0:AAA has no reason/);
  expect(() => loadUnclaimed({ atoms: ["A0:AAA"], why: { "A0:AAA": " " } })).toThrow(/why: A0:AAA has no reason/);
});

test("refuses two entries that list one atom on overlapping days", () => {
  expect(() => loadUnclaimed(file([entry(), entry({ start: "1885-03-22", end: "1890-01-01" })]))).toThrow(/noState\[0\] and noState\[1\].*A0:BWA/);
  expect(loadUnclaimed(file([entry(), entry({ start: "1885-03-23", end: "1890-01-01" })])).noState).toHaveLength(2);
});

test("noStateOn gives the atoms listed on a day, ends included", () => {
  const es = [entry({ atoms: ["A0:BWA", "A0:NAM"] }), entry({ atoms: ["A0:ZMB"], start: "1890-01-01", end: "1899-12-31" })];
  expect([...noStateOn(es, "1880-01-01")].sort()).toEqual(["A0:BWA", "A0:NAM"]);
  expect([...noStateOn(es, "1885-03-22")].sort()).toEqual(["A0:BWA", "A0:NAM"]);
  expect([...noStateOn(es, "1885-03-23")]).toEqual([]);
  expect([...noStateOn(es, "1899-12-31")]).toEqual(["A0:ZMB"]);
});

test("the real data/unclaimed.json loads", () => {
  const u = loadUnclaimed(JSON.parse(readFileSync(new URL("../data/unclaimed.json", import.meta.url), "utf8")));
  expect(u.atoms).toHaveLength(11);
});
