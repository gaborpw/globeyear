// The map catalogue on the fixture in test/fixtures/data: three maps, 1945 to 1960, with a dependency (d: 1) and,
// in the first map, unclaimed land (c: 8, name null).
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test, vi } from "vitest";
import { availableEras, distinctIds, hasPlayFile, loadCatalogue, loadEra, playFile, reveal, spanFor } from "../src/server/catalogue";
import type { Catalogue } from "../src/server/catalogue";

const FIXTURE = fileURLToPath(new URL("./fixtures/data", import.meta.url));
const FIRST = "m0f3a5c7e9b1d"; // 1945 to 1950, holds the unclaimed shape
const SECOND = "m6d2b8e4a1c3f"; // 1951 to 1955
const ABSENT = "m0123456789ab"; // well formed, no file

const temps: string[] = [];
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "globeyear-catalogue-"));
  temps.push(dir);
  return dir;
}
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temps.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

/** A data folder holding only this index.json. */
async function withIndex(index: unknown): Promise<string> {
  const dir = await tempDir();
  await writeFile(join(dir, "index.json"), JSON.stringify(index));
  return dir;
}

const entry = (id: string, startYear: number, endYear: number) => ({ id, startYear, endYear, clues: ["a clue"] });
const goodIndex = () => ({ era: "modern", firstYear: 1945, lastYear: 1960, maps: [entry(FIRST, 1945, 1950), entry(SECOND, 1951, 1960)] });

describe("loadCatalogue", () => {
  test("reads the fixture's three maps", () => {
    const c = loadCatalogue(FIXTURE);
    expect(c.era).toBe("modern");
    expect([c.firstYear, c.lastYear]).toEqual([1945, 1960]);
    expect(c.maps).toHaveLength(3);
    expect(c.maps[1]).toEqual({ id: SECOND, startYear: 1951, endYear: 1955, clues: ["Colonia (since 1951)", "Isla Menor (1951 to 1955)"] });
  });

  test("reads each folder once, however its path is spelled", async () => {
    const dir = await withIndex(goodIndex());
    const first = loadCatalogue(dir);
    await writeFile(join(dir, "index.json"), "not json at all");
    expect(loadCatalogue(dir)).toBe(first);
    expect(loadCatalogue(join(dir, "maps", ".."))).toBe(first);
  });

  test("defaults to the data folder in the working directory", async () => {
    const site = await tempDir();
    await mkdir(join(site, "data"));
    await writeFile(join(site, "data", "index.json"), JSON.stringify(goodIndex()));
    vi.spyOn(process, "cwd").mockReturnValue(site);
    expect(loadCatalogue().maps.map((m) => m.id)).toEqual([FIRST, SECOND]);
  });

  test("an index missing endYear names the field and the entry, not the content", async () => {
    const index = goodIndex();
    const noEnd = { id: SECOND, startYear: 1951, clues: ["Secret clue text"] };
    const dir = await withIndex({ ...index, maps: [index.maps[0], noEnd] });
    expect(() => loadCatalogue(dir)).toThrow(/maps\[1\]\.endYear/);
    expect(() => loadCatalogue(dir)).not.toThrow(/Secret clue text/);
  });

  test("an index that is not JSON is refused without quoting it", async () => {
    const dir = await tempDir();
    await writeFile(join(dir, "index.json"), '{"era": "modern", "secret": nope}');
    expect(() => loadCatalogue(dir)).toThrow(/not valid JSON/);
    expect(() => loadCatalogue(dir)).not.toThrow(/nope|secret/);
  });

  test("a missing index says how to make one", async () => {
    const dir = await tempDir();
    expect(() => loadCatalogue(dir)).toThrow(/index\.json is missing: run `npm run data`/);
  });

  const bad: Array<[string, (i: ReturnType<typeof goodIndex>) => unknown, RegExp]> = [
    ["an id of the wrong shape", (i) => ({ ...i, maps: [i.maps[0], entry("m0123", 1951, 1960)] }), /maps\[1\]\.id: bad map id/],
    ["an upper-case id", (i) => ({ ...i, maps: [i.maps[0], entry(SECOND.toUpperCase(), 1951, 1960)] }), /bad map id/],
    ["an id with a path in it", (i) => ({ ...i, maps: [i.maps[0], entry("../m0123456789", 1951, 1960)] }), /bad map id/],
    ["a span starting before firstYear", (i) => ({ ...i, maps: [entry(FIRST, 1944, 1950), i.maps[1]] }), /maps\[0\]/],
    ["a span ending after lastYear", (i) => ({ ...i, maps: [i.maps[0], entry(SECOND, 1951, 1961)] }), /maps\[1\]/],
    ["startYear after endYear", (i) => ({ ...i, maps: [i.maps[0], entry(SECOND, 1956, 1955)] }), /maps\[1\]/],
    ["firstYear after lastYear", (i) => ({ ...i, firstYear: 1961 }), /firstYear/],
    ["a year that is not a whole number", (i) => ({ ...i, maps: [entry(FIRST, 1945.5, 1950), i.maps[1]] }), /maps\[0\]\.startYear/],
    ["another era", (i) => ({ ...i, era: "ancient" }), /era/],
    ["a clue that is not text", (i) => ({ ...i, maps: [{ ...i.maps[0], clues: [7] }, i.maps[1]] }), /maps\[0\]\.clues\[0\]/],
    ["no maps", (i) => ({ ...i, maps: [] }), /maps/],
  ];
  test.each(bad)("refuses %s", async (_name, change, message) => {
    const dir = await withIndex(change(goodIndex()));
    expect(() => loadCatalogue(dir)).toThrow(message);
  });
});

describe("distinctIds and spanFor", () => {
  // One map shown in two spans, as when the world returns to an earlier state.
  const twice: Catalogue = {
    era: "modern",
    firstYear: 1945,
    lastYear: 1960,
    maps: [entry(SECOND, 1945, 1947), entry(FIRST, 1948, 1950), entry(SECOND, 1951, 1960)],
  };

  test("distinctIds drops a repeated id and keeps index order", () => {
    expect(distinctIds(twice)).toEqual([SECOND, FIRST]);
    expect(distinctIds(loadCatalogue(FIXTURE))).toEqual([FIRST, SECOND, "mc19e7f05a2b8"]);
  });

  test("spanFor finds the entry of that id holding the year, ends included", () => {
    expect(spanFor(twice, SECOND, 1945)).toBe(twice.maps[0]);
    expect(spanFor(twice, SECOND, 1947)).toBe(twice.maps[0]);
    expect(spanFor(twice, SECOND, 1951)).toBe(twice.maps[2]);
    expect(spanFor(twice, SECOND, 1960)).toBe(twice.maps[2]);
    expect(spanFor(twice, FIRST, 1949)).toBe(twice.maps[1]);
  });

  test("spanFor is undefined outside every span of that id", () => {
    expect(spanFor(twice, SECOND, 1949)).toBeUndefined(); // FIRST's years
    expect(spanFor(twice, SECOND, 1944)).toBeUndefined();
    expect(spanFor(twice, SECOND, 1961)).toBeUndefined();
    expect(spanFor(twice, ABSENT, 1950)).toBeUndefined();
  });
});

// A release renames a map whose holders changed (PR 31 at the repository root renamed the ten maps of 1945 to 1954). Its index then carries
// `aliases`: the earlier id, at the years it covered, is the map drawn there now. spanFor follows them, so a stored day or puzzle keeps its map.
describe("aliases", () => {
  const OLD = "m0000000000aa"; // the id of 1951 to 1955 in an earlier release
  const OLDER = "m0000000000bb"; // that map's id in a release before it, aliased straight to the newest
  const renamed = () => ({
    ...goodIndex(),
    aliases: [
      { id: OLD, startYear: 1951, endYear: 1955, to: SECOND },
      { id: OLDER, startYear: 1951, endYear: 1960, to: SECOND },
    ],
  });

  test("an index without aliases, as releases before them (v0.2.0) are, has none", () => {
    expect(loadCatalogue(FIXTURE).aliases).toBeUndefined();
    expect(spanFor(loadCatalogue(FIXTURE), OLD, 1952)).toBeUndefined();
  });

  test("spanFor follows an alias at the years it covers to the entry drawn there now, and nowhere else", async () => {
    const c = loadCatalogue(await withIndex(renamed()));
    expect(c.aliases).toEqual(renamed().aliases);
    expect(spanFor(c, OLD, 1951)).toBe(c.maps[1]);
    expect(spanFor(c, OLD, 1955)).toBe(c.maps[1]);
    expect(spanFor(c, OLDER, 1960)).toBe(c.maps[1]);
    expect(spanFor(c, OLD, 1956)).toBeUndefined();
    expect(spanFor(c, OLD, 1950)).toBeUndefined();
    expect(spanFor(c, FIRST, 1950)).toBe(c.maps[0]);
    expect(spanFor(c, ABSENT, 1952)).toBeUndefined();
  });

  const bad: Array<[string, (a: ReturnType<typeof renamed>["aliases"]) => unknown[], RegExp]> = [
    ["an alias to an id the index does not have", (a) => [{ ...a[0], to: ABSENT }], /aliases\[0\]: its map is not drawn/],
    ["an alias to a map that does not cover all its years", (a) => [{ ...a[0], startYear: 1950 }], /aliases\[0\]: its map is not drawn/],
    ["an alias over years its own id still has", (a) => [{ ...a[0], id: FIRST, startYear: 1951, endYear: 1951 }, { ...a[0], id: SECOND }], /aliases\[1\]: the id has a span there/],
    ["two aliases of one id over the same year", (a) => [a[0], { ...a[0], startYear: 1955, endYear: 1955 }], /aliases\[1\]: overlaps/],
    ["an alias outside firstYear..lastYear", (a) => [{ ...a[0], endYear: 1961 }], /aliases\[0\]/],
    ["an alias that runs backwards", (a) => [{ ...a[0], startYear: 1955, endYear: 1951 }], /aliases\[0\]/],
    ["an alias with a bad id", (a) => [{ ...a[0], id: "../m0123" }], /aliases\[0\]\.id: bad map id/],
    ["an alias with a bad target", (a) => [{ ...a[0], to: "m0123" }], /aliases\[0\]\.to: bad map id/],
  ];
  test.each(bad)("refuses %s", async (_name, change, message) => {
    const dir = await withIndex({ ...renamed(), aliases: change(renamed().aliases) });
    expect(() => loadCatalogue(dir)).toThrow(message);
  });
});

// The plan's first draft said playFile("nope") resolves to null. "nope" is not a well-formed map id, and ids are
// checked before any path is built, so it is refused instead: a well-formed id with no file resolves to null, and a
// malformed id ("nope", one with "/" or "..", "", upper case) rejects with Error("bad map id").
const malformed = ["nope", "", "../" + FIRST, FIRST + "/..", "maps/" + FIRST, FIRST.toUpperCase(), FIRST + "0", FIRST.slice(0, -1), ` ${FIRST}`, FIRST + "\n"];

describe("playFile", () => {
  test("gives the play file's bytes exactly as built", async () => {
    const bytes = await playFile(FIRST, FIXTURE);
    expect(bytes).toBeInstanceOf(Buffer);
    expect(bytes!.equals(await readFile(join(FIXTURE, "maps", `${FIRST}.play.json`)))).toBe(true);
  });

  test("a well-formed id with no file resolves to null", async () => {
    await expect(playFile(ABSENT, FIXTURE)).resolves.toBeNull();
  });

  test.each(malformed)("refuses the id %j", async (id) => {
    // The folder does not exist either: the id is refused before any path is read.
    await expect(playFile(id, join(FIXTURE, "no-such-folder"))).rejects.toThrow(new Error("bad map id"));
  });

  test("an error other than a missing file is thrown, not turned into null", async () => {
    const dir = await tempDir();
    await mkdir(join(dir, "maps", `${FIRST}.play.json`), { recursive: true }); // a folder where the file should be
    await expect(playFile(FIRST, dir)).rejects.toThrow(/EISDIR/);
  });
});

describe("reveal", () => {
  test("has one name per shape of the play file, null where the land is unclaimed", async () => {
    for (const id of distinctIds(loadCatalogue(FIXTURE))) {
      const play = JSON.parse(await readFile(join(FIXTURE, "maps", `${id}.play.json`), "utf8"));
      const shapes: Array<{ properties: { c: number; d: number } }> = play.objects.w.geometries;
      const r = await reveal(id, FIXTURE);
      expect(r!.names).toHaveLength(shapes.length);
      shapes.forEach((s, k) => {
        expect(r!.names[k].name === null).toBe(s.properties.c === 8);
        expect(r!.names[k].ruler !== null).toBe(s.properties.d === 1);
      });
    }
    expect((await reveal(FIRST, FIXTURE))!.names).toContainEqual({ name: null, ruler: null });
    expect((await reveal(FIRST, FIXTURE))!.names).toContainEqual({ name: "Colonia", ruler: "Fixtureland" });
  });

  test("a well-formed id with no file resolves to null", async () => {
    await expect(reveal(ABSENT, FIXTURE)).resolves.toBeNull();
  });

  test.each(malformed)("refuses the id %j", async (id) => {
    await expect(reveal(id, join(FIXTURE, "no-such-folder"))).rejects.toThrow(new Error("bad map id"));
  });

  test("a reveal file of the wrong shape is refused", async () => {
    const dir = await tempDir();
    await mkdir(join(dir, "maps"));
    await writeFile(join(dir, "maps", `${FIRST}.reveal.json`), JSON.stringify({ names: [{ name: 7, ruler: null }] }));
    await expect(reveal(FIRST, dir)).rejects.toThrow(/names\[0\]\.name/);
  });
});

// The older eras: data/eras/<era>/index.json and maps/, in the same formats, when the data has them. The fixture holds
// the ancient era (12 maps, 60 BC to AD 59, one span across year 0) and the medieval one (3 maps); no early modern.
describe("the older eras", () => {
  const ANCIENT = join(FIXTURE, "eras", "classical-ancient");
  const eraIndex = (era: string, maps = [entry("ma00000000001", -60, -1), entry("ma00000000002", 1, 59)]) => ({
    era,
    firstYear: -60,
    lastYear: 59,
    source: { repository: "fixture" },
    credit: "fixture credit",
    maps,
  });
  async function withEra(era: string, index: unknown): Promise<string> {
    const dir = await withIndex(goodIndex());
    await mkdir(join(dir, "eras", era), { recursive: true });
    await writeFile(join(dir, "eras", era, "index.json"), JSON.stringify(index));
    return dir;
  }

  test("loadEra reads an era's index, with BC years as negative numbers", () => {
    const c = loadEra("classical-ancient", FIXTURE)!;
    expect(c.era).toBe("classical-ancient");
    expect([c.firstYear, c.lastYear]).toEqual([-60, 59]);
    expect(c.maps).toHaveLength(12);
    expect(c.maps[6]).toEqual({ id: "ma00000000007", startYear: -4, endYear: 3, clues: ["Fixture realm 7"] });
    // the index's source and credit are not part of the catalogue
    expect(Object.keys(c).sort()).toEqual(["era", "firstYear", "lastYear", "maps"]);
  });

  test("an era the data does not have is null, and only the eras it has are available", () => {
    expect(loadEra("early-modern", FIXTURE)).toBeNull();
    expect(availableEras(FIXTURE)).toEqual(["modern", "classical-ancient", "medieval"]);
  });

  test("a data folder with no eras/ has only the modern era", async () => {
    const dir = await withIndex(goodIndex());
    expect(loadEra("medieval", dir)).toBeNull();
    expect(availableEras(dir)).toEqual(["modern"]);
  });

  test("an era's maps are read from its own folder", async () => {
    const bytes = await playFile("ma00000000001", FIXTURE, "classical-ancient");
    expect(bytes!.equals(await readFile(join(ANCIENT, "maps", "ma00000000001.play.json")))).toBe(true);
    expect(await hasPlayFile("ma00000000001", FIXTURE, "classical-ancient")).toBe(true);
    expect(await hasPlayFile("ma00000000001", FIXTURE)).toBe(false);
    expect(await hasPlayFile(FIRST, FIXTURE, "classical-ancient")).toBe(false);
    expect((await reveal("ma00000000001", FIXTURE, "classical-ancient"))!.names[0]).toEqual({ name: "Colonia", ruler: "Fixtureland" });
  });

  const bad: Array<[string, unknown, RegExp]> = [
    ["an index naming another era", eraIndex("medieval"), /era/],
    ["a span starting in year 0", eraIndex("classical-ancient", [entry("ma00000000001", -60, -1), entry("ma00000000002", 0, 59)]), /maps\[1\]\.startYear: there is no year 0/],
    ["a span ending in year 0", eraIndex("classical-ancient", [entry("ma00000000001", -60, 0)]), /maps\[0\]\.endYear: there is no year 0/],
    ["a first year of 0", { ...eraIndex("classical-ancient"), firstYear: 0 }, /firstYear: there is no year 0/],
  ];
  test.each(bad)("refuses %s", async (_name, index, message) => {
    const dir = await withEra("classical-ancient", index);
    expect(() => loadEra("classical-ancient", dir)).toThrow(message);
  });

  test("the modern index must still say modern", async () => {
    const dir = await withIndex({ ...goodIndex(), era: "medieval" });
    expect(() => loadCatalogue(dir)).toThrow(/era/);
  });
});
