// The modern era from 1880 (docs/1880-1944-plan.md, section 7, and work item 16): the era's range is the data index's
// firstYear to lastYear, so the slider, the guess check and the random pick follow the data, and nothing in the site
// stops at 1945. Checked here on a catalogue like the coming release's, 1880 to 2025, beside today's from 1945.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { MODERN_PACE, distance, score } from "../src/game/score";
import { endLabels, lineText } from "../src/game/slide";
import { fromSlider, rangeText, toSlider } from "../src/game/years";
import { distinctIds, loadCatalogue, spanFor } from "../src/server/catalogue";
import type { Catalogue } from "../src/server/catalogue";
import { ApiError } from "../src/server/errors";
import { erasOf, parseGuess, rangeOf } from "../src/server/rounds";
import { pickYear } from "../src/server/schedule";
import { seeded } from "./seeded";

const clues = ["a clue"];
/** A modern catalogue from 1880, as the release after the 1880 to 1944 rows will be: three maps before 1945, two after. */
const FROM_1880: Catalogue = {
  era: "modern",
  firstYear: 1880,
  lastYear: 2025,
  maps: [
    { id: "m188000000001", startYear: 1880, endYear: 1913, clues },
    { id: "m191400000002", startYear: 1914, endYear: 1938, clues },
    { id: "m193900000003", startYear: 1939, endYear: 1944, clues },
    { id: "m194500000004", startYear: 1945, endYear: 1990, clues },
    { id: "m199100000005", startYear: 1991, endYear: 2025, clues },
  ],
};
/** Today's live catalogue's shape: from 1945. */
const FROM_1945: Catalogue = { ...FROM_1880, firstYear: 1945, maps: FROM_1880.maps.slice(3) };

/** No older era: the guess check then reads only the modern range, whatever data folder the tests run beside. */
const NO_OLDER = { "classical-ancient": null, medieval: null, "early-modern": null };
const NOW = new Date("2027-01-10T12:00:00Z");
const body = (year: number) => ({ puzzleId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301", year, tookMs: 0, localDate: "2027-01-10" });

function codeOf(fn: () => unknown): string {
  try {
    fn();
    return "no error";
  } catch (e) {
    if (e instanceof ApiError) return e.code;
    throw e;
  }
}

const temps: string[] = [];
afterEach(async () => {
  await Promise.all(temps.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe("a modern catalogue from 1880", () => {
  test("loads from an index whose firstYear is 1880, and its range is 1880 to 2025", async () => {
    const dir = await mkdtemp(join(tmpdir(), "globeyear-1880-"));
    temps.push(dir);
    await writeFile(join(dir, "index.json"), JSON.stringify(FROM_1880));
    const c = loadCatalogue(dir);
    expect([c.firstYear, c.lastYear]).toEqual([1880, 2025]);
    expect(rangeOf(c)).toEqual({ min: 1880, max: 2025 });
    expect(spanFor(c, "m188000000001", 1900)).toEqual(FROM_1880.maps[0]);
  });

  test("the eras the page is given carry the index's range, not 1945", () => {
    expect(erasOf({ catalogue: FROM_1880, eras: NO_OLDER })).toEqual([{ era: "modern", min: 1880, max: 2025 }]);
    expect(erasOf({ catalogue: FROM_1945, eras: NO_OLDER })).toEqual([{ era: "modern", min: 1945, max: 2025 }]);
  });

  test("the guess check takes 1880 to 2025 from the index, and refuses the years either side", () => {
    const d = { catalogue: FROM_1880, eras: NO_OLDER, now: () => NOW };
    for (const year of [1880, 1914, 1944, 1945, 2025]) expect(codeOf(() => parseGuess(body(year), d)), String(year)).toBe("no error");
    for (const year of [1879, 2026]) expect(codeOf(() => parseGuess(body(year), d)), String(year)).toBe("bad_request");
    // today's catalogue still refuses the years before 1945
    const today = { catalogue: FROM_1945, eras: NO_OLDER, now: () => NOW };
    expect(codeOf(() => parseGuess(body(1944), today))).toBe("bad_request");
    expect(codeOf(() => parseGuess(body(1945), today))).toBe("no error");
  });

  test("the random pick's year comes from the chosen map's spans, before 1945 too", () => {
    const rng = seeded(7);
    const years = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const ids = distinctIds(FROM_1880);
      const id = ids[Math.floor(rng() * ids.length)];
      const year = pickYear(FROM_1880.maps.filter((m) => m.id === id), rng);
      expect(spanFor(FROM_1880, id, year), `${year} on ${id}`).toBeDefined();
      years.add(year);
    }
    expect(Math.min(...years)).toBe(1880);
    expect(Math.max(...years)).toBe(2025);
    expect([...years].filter((y) => y < 1945).length).toBe(1944 - 1880 + 1);
  });

  test("the slider and its labels run from 1880; its places are the years, as for 1945", () => {
    const range = rangeOf(FROM_1880);
    expect(endLabels(range)).toEqual(["1880", "2025"]);
    expect(lineText(range)).toBe("On a line of the era's years, 1880 to 2025");
    expect(rangeText(range)).toBe("1880–2025");
    for (const year of [1880, 1918, 1944, 1945, 2025]) {
      expect(toSlider(year, range)).toBe(year);
      expect(fromSlider(year, range)).toBe(year);
    }
  });

  test("a guess scores at the 40-year pace in either catalogue", () => {
    const span = { startYear: 1914, endYear: 1938 };
    for (const c of [FROM_1880, FROM_1945]) {
      expect(score(distance(1900, span), rangeOf(c))).toBe(score(14, { min: 1945, max: 2025 }));
    }
    expect(MODERN_PACE).toBe(40);
    // a whole era off: a 2025 map guessed as 1880
    expect(score(distance(1880, { startYear: 1991, endYear: 2025 }), rangeOf(FROM_1880))).toBe(6);
  });
});
