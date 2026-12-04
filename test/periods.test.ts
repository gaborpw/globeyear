// Tests for the periods table loader: parsing, quoting, and the per-row checks that keep unsourced or malformed rows out.
import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { isOccupied, loadPeriods } from "../src/periods.ts";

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
  ["omniatlas", 'x,X,1950-01-01,,,A0:AAA,https://omniatlas.com/maps/europe/19450508/,official,', /line 2: source/],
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

test("the real data/periods.csv loads without problems", () => {
  const csv = readFileSync(new URL("../data/periods.csv", import.meta.url), "utf8");
  expect(loadPeriods(csv).length).toBeGreaterThan(0);
});

test("text after a closing quote is refused, not merged", () => {
  expect(() => loadPeriods(head + 'prk,"Korea" North,1948-09-09,,,A0:PRK,https://un.org/b,official,\n'))
    .toThrow(/^line 2: columns \(text after closing quote\)$/m);
});

test("a quote inside an unquoted field is refused", () => {
  expect(() => loadPeriods(head + 'prk,Ko"rea,1948-09-09,,,A0:PRK,https://un.org/b,official,\n'))
    .toThrow(/^line 2: columns \(quote in unquoted field\)$/m);
});

test("an unterminated quote names its starting line", () => {
  expect(() => loadPeriods(head + 'a,A,1950-01-01,,,A0:AAA,https://a.org,official,\nb,"B,1950-01-01,,,A0:BBB,https://a.org,official,\n'))
    .toThrow(/^line 3: columns \(unterminated quote\)$/m);
});

test("a doubled quote is one quote", () => {
  const [p] = loadPeriods(head + 'x,"The ""Old"" Republic",1950-01-01,,,A0:AAA,https://a.org,official,\n');
  expect(p.name).toBe('The "Old" Republic');
});

test("a one-day period is allowed", () => {
  const [p] = loadPeriods(head + 'x,X,1950-01-01,1950-01-01,,A0:AAA,https://a.org,official,\n');
  expect(p.end).toBe("1950-01-01");
});

test("leap years", () => {
  expect(loadPeriods(head + 'x,X,2000-02-29,,,A0:AAA,https://a.org,official,\n')).toHaveLength(1);
  expect(() => loadPeriods(head + 'x,X,1900-02-29,,,A0:AAA,https://a.org,official,\n')).toThrow(/^line 2: start/m);
});

test.each([
  ["https://notwikipedia.org/x", true],
  ["https://example.org/wikipedia.org/x", true],
  ["https://en.wikipedia.org./x", false],
  ["https://en.m.wikipedia.org/x", false],
  ["https:foo", false],
  ["http://a.org", false],
  ["https://a.org/with space", false],
])("source %s accepted: %s", (source, ok) => {
  const csv = head + `x,X,1950-01-01,,,A0:AAA,${source},official,\n`;
  if (ok) expect(loadPeriods(csv)).toHaveLength(1);
  else expect(() => loadPeriods(csv)).toThrow(/^line 2: source/m);
});

test("source is stored trimmed", () => {
  const [p] = loadPeriods(head + 'x,X,1950-01-01,,," A0:AAA ", https://a.org ,official,\n');
  expect(p.source).toBe("https://a.org");
});

test("an unknown ruler is reported beside another problem on the same row", () => {
  let msg = "";
  try { loadPeriods(head + 'x,X,1950-13-01,,nobody,A0:AAA,https://a.org,official,\n'); } catch (e) { msg = (e as Error).message; }
  expect(msg.split("\n").map(l => l.replace(/ \(.*\)$/, "")).sort()).toEqual(["line 2: ruler", "line 2: start"]);
});

test("a ruler whose own row is invalid still counts as known", () => {
  let msg = "";
  try { loadPeriods(head + 'boss,Boss,1950-13-01,,,A0:AAA,https://a.org,official,\nx,X,1950-01-01,,boss,A0:BBB,https://a.org,official,\n'); } catch (e) { msg = (e as Error).message; }
  expect(msg).toMatch(/^line 2: start/m);
  expect(msg).not.toMatch(/ruler/);
});

test("a bare carriage return inside quotes counts as a line", () => {
  expect(() => loadPeriods(head + 'a,"A\rA",1950-01-01,,,A0:AAA,https://a.org,official,\nb,B,1950-13-01,,,A0:BBB,https://a.org,official,\n'))
    .toThrow(/^line 4: start/m);
});

test("an error never echoes a row's content", () => {
  let msg = "";
  try { loadPeriods(head + 'x,SECRETNAME,1950-13-01,,,A0:AAA,https://secret.example/path,official,SECRETNOTE\n'); } catch (e) { msg = (e as Error).message; }
  expect(msg.split("\n")).toHaveLength(1);
  expect(msg).toMatch(/^line 2: start/);
  expect(msg).not.toMatch(/SECRET|secret\.example|1950-13-01/);
});

test("a row may start on 1 January 1880, the table's earliest day, but not before", () => {
  expect(loadPeriods(head + "x,X,1880-01-01,,,A0:AAA,https://a.org,official,floor;\n")[0].start).toBe("1880-01-01");
  expect(() => loadPeriods(head + "x,X,1879-12-31,,,A0:AAA,https://a.org,official,\n")).toThrow(/line 2: start \(before 1880-01-01/);
});

test("the Allied Powers may rule an occupied row without a row of their own", () => {
  const [p] = loadPeriods(head + 'deu,Germany,1945-05-08,1949-05-22,allies,A1:DEU:DE-BY,https://a.org,official,occupied; four zones\n');
  expect(p).toMatchObject({ polity: "deu", name: "Germany", ruler: "allies", note: "occupied; four zones" });
});

test.each([
  ["occupied land with no ruler", 'x,X,1950-01-01,,,A0:AAA,https://a.org,official,occupied; x', /line 2: ruler \(occupied land needs its occupier as ruler\)/],
  ["the Allied Powers ruling land that is not occupied", 'x,X,1950-01-01,,allies,A0:AAA,https://a.org,official,a colony', /line 2: ruler \(allies rules only occupied land\)/],
  ["a row whose polity is the Allied Powers", 'allies,Allies,1950-01-01,,,A0:AAA,https://a.org,official,', /line 2: polity \(allies is a joint occupier, not a polity\)/],
])("rejects %s", (_n, row, msg) => {
  expect(() => loadPeriods(head + row + "\n")).toThrow(msg);
});

test("occupied; may follow floor; and nothing else", () => {
  const rows = loadPeriods(head +
    'usa,United States,1945-01-01,,,A0:USA,https://a.org,official,floor;\n' +
    'x,X,1945-01-01,1945-12-31,usa,A0:AAA,https://a.org,official,floor; occupied; x\n');
  expect(rows[1].ruler).toBe("usa");
  expect(isOccupied(rows[1])).toBe(true);
  expect(isOccupied({ ...rows[1], note: "a note that says occupied; later" })).toBe(false);
  expect(isOccupied(rows[0])).toBe(false);
});
