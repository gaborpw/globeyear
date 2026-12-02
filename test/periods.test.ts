// Tests for the periods table loader: parsing, quoting, and the per-row checks that keep unsourced or malformed rows out.
import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { loadPeriods } from "../src/periods.ts";

const head = "polity,name,start,end,ruler,atoms,source,source_kind,note\n";

test("loads a row, splitting atoms", () => {
  const [p] = loadPeriods(head + 'ussr,Soviet Union,1945-01-01,1991-12-25,,A0:RUS;A0:UKR,https://treaties.un.org/x,primary,\n');
  expect(p).toMatchObject({ polity: "ussr", end: "1991-12-25", ruler: null, atoms: ["A0:RUS", "A0:UKR"] });
});

test("keeps commas, quotes and accents in names", () => {
  const [a, b] = loadPeriods(head +
    'civ,"Côte d\'Ivoire",1960-08-07,,,A0:CIV,https://un.org/a,official,\n' +
    'prk,"Korea, North",1948-09-09,,,A0:PRK,https://un.org/b,official,\n');
  expect(a.name).toBe("Côte d'Ivoire");
  expect(b.name).toBe("Korea, North");
});

test.each([
  ["no source", 'x,X,1950-01-01,,,A0:AAA,,official,', /line 2: source/],
  ["wikipedia", 'x,X,1950-01-01,,,A0:AAA,https://en.wikipedia.org/wiki/X,official,', /line 2: source/],
  ["end before start", 'x,X,1950-01-01,1949-01-01,,A0:AAA,https://a.org,official,', /line 2: end/],
  ["bad date", 'x,X,1950-13-01,,,A0:AAA,https://a.org,official,', /line 2: start/],
  ["no atoms", 'x,X,1950-01-01,,,,https://a.org,official,', /line 2: atoms/],
  ["unknown ruler", 'x,X,1950-01-01,,nobody,A0:AAA,https://a.org,official,', /line 2: ruler/],
])("rejects %s", (_n, row, msg) => {
  expect(() => loadPeriods(head + row + "\n")).toThrow(msg);
});

test.each([
  ["impossible day", 'x,X,1950-02-30,,,A0:AAA,https://a.org,official,', /line 2: start/],
  ["mobile wikipedia", 'x,X,1950-01-01,,,A0:AAA,https://de.m.wikipedia.org/wiki/X,official,', /line 2: source/],
  ["wikidata", 'x,X,1950-01-01,,,A0:AAA,https://www.wikidata.org/wiki/Q1,official,', /line 2: source/],
  ["wikimedia", 'x,X,1950-01-01,,,A0:AAA,https://commons.wikimedia.org/x,official,', /line 2: source/],
  ["http source", 'x,X,1950-01-01,,,A0:AAA,http://a.org,official,', /line 2: source/],
  ["bad slug", 'X_Y,X,1950-01-01,,,A0:AAA,https://a.org,official,', /line 2: polity/],
  ["bad atom id", 'x,X,1950-01-01,,,A0:aaaa,https://a.org,official,', /line 2: atoms/],
  ["duplicate atom", 'x,X,1950-01-01,,,A0:AAA; A0:AAA,https://a.org,official,', /line 2: atoms/],
  ["bad source kind", 'x,X,1950-01-01,,,A0:AAA,https://a.org,blog,', /line 2: source_kind/],
  ["wrong column count", 'x,X,1950-01-01', /line 2: columns/],
])("rejects %s", (_n, row, msg) => {
  expect(() => loadPeriods(head + row + "\n")).toThrow(msg);
});

test("accepts a province atom, trims spaces, and a ruler named by another row", () => {
  const rows = loadPeriods(head +
    'ussr,USSR,1945-01-01,,,A0:RUS,https://a.org,primary,\n' +
    'sat,Satellite,1950-01-01,,ussr,A1:DEU:DE-BE ; A0:UKR,https://a.org,secondary,a note\n');
  expect(rows[1]).toMatchObject({ ruler: "ussr", atoms: ["A1:DEU:DE-BE", "A0:UKR"], sourceKind: "secondary", note: "a note" });
});

test("reports every bad row in one throw, by file line", () => {
  const csv = head +
    'a,A,1950-01-01,,,A0:AAA,https://a.org,official,\n' +
    'b,B,1950-01-01,,,A0:AAA,,official,\n' +
    'c,C,1950-01-01,,,,https://a.org,official,\n';
  let msg = "";
  try { loadPeriods(csv); } catch (e) { msg = (e as Error).message; }
  expect(msg).toMatch(/line 3: source/);
  expect(msg).toMatch(/line 4: atoms/);
  expect(msg).not.toMatch(/line 2/);
});

test("line numbers count physical lines, so a quoted line break shifts later rows", () => {
  const csv = head +
    'a,"Two\nlines",1950-01-01,,,A0:AAA,https://a.org,official,\n' +
    'b,B,1950-01-01,,,A0:AAA,,official,\n';
  expect(() => loadPeriods(csv)).toThrow(/line 4: source/);
});

test("accepts CRLF, a BOM and blank lines", () => {
  const csv = "﻿" + head.replace("\n", "\r\n") + "\r\n" + 'a,A,1950-01-01,,,A0:AAA,https://a.org,official,\r\n';
  expect(loadPeriods(csv)).toHaveLength(1);
});

test("a wrong header throws on line 1", () => {
  expect(() => loadPeriods("polity,name\n")).toThrow(/line 1: header/);
});

test("the error never echoes a whole row", () => {
  expect(() => loadPeriods(head + 'x,Secret Name,1950-01-01,,,A0:AAA,,official,\n')).not.toThrow(/Secret Name/);
});

test("the real data/periods.csv loads as empty", () => {
  const csv = readFileSync(new URL("../data/periods.csv", import.meta.url), "utf8");
  expect(loadPeriods(csv)).toEqual([]);
});
