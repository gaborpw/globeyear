// The rounds of the game (src/server/rounds.ts) against Postgres, with the fixture catalogue in test/fixtures/data/
// (three maps, 1945 to 1960). Each test has a database of its own (test/db/helpers.ts) and a fixed clock.
// Needs Postgres: `docker compose up -d --wait` in site/.
//
// The fixture's maps: m0f3a5c7e9b1d is 1945 to 1950, m6d2b8e4a1c3f 1951 to 1955, mc19e7f05a2b8 1956 to 1960.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { distance as distanceOf, score as scoreOf } from "../../src/game/score";
import { distinctIds, loadCatalogue, spanFor } from "../../src/server/catalogue";
import type { Catalogue } from "../../src/server/catalogue";
import type { Db } from "../../src/server/db/client";
import { daily, dayRound, player, puzzle, result } from "../../src/server/db/schema";
import { dayOrder } from "../../src/server/day-order";
import { ApiError } from "../../src/server/errors";
import { getDaily, getMap, getNames, guess, newRandom, parseGuess } from "../../src/server/rounds";
import type { PuzzleView, RoundDeps, RoundResult } from "../../src/server/rounds";
import { MAX_SCHEDULE_GAP } from "../../src/server/schedule";
import { MIDDLE, landShapes, landShare, onLand } from "../../src/server/start-view";
import { ANSWER_WORDS, MAP_ID_ANYWHERE, yearsIn } from "../leaks";
import { seeded } from "../seeded";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);
afterEach(() => {
  vi.unstubAllEnvs();
});

const FIXTURE = fileURLToPath(new URL("../fixtures/data", import.meta.url));
const catalogue = loadCatalogue(FIXTURE);
const [M1, M2, M3] = ["m0f3a5c7e9b1d", "m6d2b8e4a1c3f", "mc19e7f05a2b8"];
/** The eras the fixture holds: the modern one and two older ones, with their ranges, the same in every view. */
const FIXTURE_ERAS = [
  { era: "modern", min: 1945, max: 1960 },
  { era: "classical-ancient", min: -60, max: 59 },
  { era: "medieval", min: 500, max: 529 },
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The server's clock in these tests: noon UTC on 10 January 2027, day 10 of a schedule that starts on 1 January. */
const NOW = new Date("2027-01-10T12:00:00Z");
const EPOCH = "2027-01-01";

function deps(db: Db, extra: Partial<RoundDeps> = {}): RoundDeps {
  return { db, catalogue, dataDir: FIXTURE, now: () => NOW, epoch: EPOCH, rng: seeded(1), ...extra };
}

/** An rng that always gives `value`: 0 picks the first of anything, 0.999 the last. */
const always = (value: number) => () => value;

async function newPlayer(db: Db): Promise<string> {
  const [row] = await db.insert(player).values({}).returning({ id: player.id });
  return row.id;
}

/** The ApiError code a call fails with, "no error" when it succeeds, or the error itself when it is not an ApiError. */
async function codeOf(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return "no error";
  } catch (e) {
    if (e instanceof ApiError) return e.code;
    throw e;
  }
}

async function results(db: Db) {
  return db.select().from(result);
}

/** A copy of the fixture data in a temporary folder, for the tests that take a file away. */
let copies: string[] = [];
function fixtureCopy(): string {
  const dir = mkdtempSync(join(tmpdir(), "globeyear-fixture-"));
  cpSync(FIXTURE, dir, { recursive: true });
  copies.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of copies) rmSync(dir, { recursive: true, force: true });
  copies = [];
});

/** A random puzzle on `mapId` at `year`, owned by `owner`, stored as newRandom would store it. */
async function storedPuzzle(db: Db, owner: string, mapId: string, year: number): Promise<string> {
  const [row] = await db
    .insert(puzzle)
    .values({ kind: "random", mapId, year, viewLon: 10.5, viewLat: 20.25, playerId: owner })
    .returning({ id: puzzle.id });
  return row.id;
}

describe("getDaily", () => {
  test("a fresh daily holds nothing that hints at the answer: no year, span, clue or map id", async () => {
    await withDb(async (db) => {
      const view = await getDaily(await newPlayer(db), "2027-01-10", deps(db));
      expect(Object.keys(view).sort()).toEqual(["era", "eras", "kind", "number", "puzzleId", "range", "result", "view"]);
      expect(view).toEqual({
        puzzleId: expect.stringMatching(UUID),
        kind: "daily",
        era: "modern",
        number: 10,
        range: { min: 1945, max: 1960 },
        eras: FIXTURE_ERAS,
        view: { lon: expect.any(Number), lat: expect.any(Number) },
        result: null,
      });
      const text = JSON.stringify(view);
      expect(text).not.toMatch(ANSWER_WORDS);
      expect(text).not.toMatch(MAP_ID_ANYWHERE);
      // The range holds the era's first and last years, the same for every puzzle; nothing else may hold a year.
      // JSON.stringify leaves out a key whose value is undefined.
      expect(yearsIn(JSON.stringify({ ...view, range: undefined, eras: undefined }), 1945, 1960)).toEqual([]);
      const [row] = await db.select().from(puzzle).where(eq(puzzle.id, view.puzzleId));
      expect(text).not.toContain(row.mapId);
      // No address the page asks for before the guess holds a map id.
      for (const address of [`/api/daily?date=2027-01-10`, `/api/puzzle/${view.puzzleId}/map`, `/api/puzzle/${view.puzzleId}/names`, "/api/random"]) {
        expect(address).not.toMatch(MAP_ID_ANYWHERE);
      }
    });
  });

  test("the daily puzzle is made on first request from that day's schedule, and is the same for everyone", async () => {
    await withDb(async (db) => {
      const players = await Promise.all(Array.from({ length: 10 }, () => newPlayer(db)));
      const views = await Promise.all(players.map((p) => getDaily(p, "2027-01-10", deps(db))));
      expect(new Set(views.map((v) => v.puzzleId)).size).toBe(1);
      const dailies = await db.select().from(puzzle).where(eq(puzzle.kind, "daily"));
      expect(dailies).toHaveLength(1);
      const [day] = await db.select().from(daily).where(eq(daily.number, 10));
      expect(dailies[0]).toMatchObject({
        id: views[0].puzzleId,
        dailyNumber: 10,
        playerId: null,
        mapId: day.mapId,
        year: day.year,
        viewLon: views[0].view.lon,
        viewLat: views[0].view.lat,
      });
      // the schedule's view when its middle is on land with land round it, else one drawn on land
      // (src/server/start-view.ts); the same for every player
      for (const v of views) expect(v.view).toEqual(views[0].view);
      const land = landShapes(JSON.parse(readFileSync(join(FIXTURE, "maps", `${day.mapId}.play.json`), "utf8")), "modern");
      expect(onLand(land, views[0].view)).toBe(true);
      const planned = { lon: day.viewLon, lat: day.viewLat };
      if (onLand(land, planned) && landShare(land, planned) >= MIDDLE.share) expect(views[0].view).toEqual(planned);
      // A later request for the same day finds the same puzzle.
      expect((await getDaily(players[0], "2027-01-10", deps(db))).puzzleId).toBe(views[0].puzzleId);
    });
  });

  test("players at UTC+14 and UTC-12 each get their own date's daily; two days off is refused", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      // At 10:00 UTC it is already the next day at UTC+14 and still the day before at UTC-12.
      const now = new Date("2027-01-10T10:00:00Z");
      const localAt = (hours: number) => new Date(now.getTime() + hours * 3_600_000).toISOString().slice(0, 10);
      expect([localAt(14), localAt(0), localAt(-12)]).toEqual(["2027-01-11", "2027-01-10", "2027-01-09"]);
      const ahead = await getDaily(me, localAt(14), deps(db, { now: () => now }));
      const behind = await getDaily(me, localAt(-12), deps(db, { now: () => now }));
      expect([ahead.number, behind.number]).toEqual([11, 9]);
      expect(ahead.puzzleId).not.toBe(behind.puzzleId);
      for (const date of ["2027-01-12", "2027-01-08"]) {
        expect(await codeOf(() => getDaily(me, date, deps(db, { now: () => now }))), date).toBe("bad_date");
      }
    });
  });

  test("a date that is not a real date, or that the server accepts but is before DAILY_EPOCH, is bad_date", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      for (const date of ["", "2027-1-10", "2027-02-30", "10/01/2027", "2027-01-10T00:00"]) {
        expect(await codeOf(() => getDaily(me, date, deps(db))), date).toBe("bad_date");
      }
      // The epoch is the day after the player's date: accepted by the clock, but there is no puzzle that day.
      expect(await codeOf(() => getDaily(me, "2027-01-09", deps(db, { epoch: "2027-01-10" })))).toBe("bad_date");
      expect((await getDaily(me, "2027-01-10", deps(db, { epoch: "2027-01-10" }))).number).toBe(1);
      expect(await db.select().from(puzzle)).toHaveLength(1);
    });
  });

  test("range is the era's, the same for every puzzle, daily or random", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const views: PuzzleView[] = [
        await getDaily(me, "2027-01-09", deps(db)),
        await getDaily(me, "2027-01-10", deps(db)),
        await newRandom(me, deps(db, { rng: always(0) })),
        await newRandom(me, deps(db, { rng: always(0.999) })),
      ];
      for (const v of views) expect(v.range).toEqual({ min: catalogue.firstYear, max: catalogue.lastYear });
    });
  });

  test("a daily already played opens with its stored result", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const fresh = await getDaily(me, "2027-01-10", deps(db));
      const answer = await guess(me, fresh.puzzleId, 1950, 5000, "2027-01-10", deps(db));
      const again = await getDaily(me, "2027-01-10", deps(db));
      expect(again).toEqual({ ...fresh, result: answer });
      // Another player still gets the fresh view.
      expect((await getDaily(await newPlayer(db), "2027-01-10", deps(db))).result).toBeNull();
    });
  });

  test(`a schedule more than ${MAX_SCHEDULE_GAP} days short (an epoch years in the past) is refused and writes nothing`, async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      let caught: unknown;
      try {
        await getDaily(me, "2027-01-10", deps(db, { epoch: "2020-01-01" }));
      } catch (e) {
        caught = e;
      }
      // A server fault, not the player's: it is not an ApiError, so the API answers internal and logs the code.
      expect(caught).toBeInstanceOf(Error);
      expect(caught).not.toBeInstanceOf(ApiError);
      expect((caught as { code?: string }).code).toBe("schedule_too_far");
      expect(await db.select().from(daily)).toHaveLength(0);
      expect(await db.select().from(puzzle)).toHaveLength(0);
    });
  });
});

describe("newRandom", () => {
  test("stores a random puzzle owned by the player, on a map id picked evenly, at a year inside one of its spans", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const first = await newRandom(me, deps(db, { rng: always(0) }));
      const last = await newRandom(me, deps(db, { rng: always(0.999) }));
      for (const v of [first, last]) {
        expect(v).toEqual({
          puzzleId: expect.stringMatching(UUID),
          kind: "random",
          era: "modern",
          number: null,
          range: { min: 1945, max: 1960 },
          eras: FIXTURE_ERAS,
          view: { lon: expect.any(Number), lat: expect.any(Number) },
          result: null,
        });
        expect(JSON.stringify(v)).not.toMatch(ANSWER_WORDS);
        expect(JSON.stringify(v)).not.toMatch(MAP_ID_ANYWHERE);
      }
      const rows = await db.select().from(puzzle);
      const byId = new Map(rows.map((r) => [r.id, r]));
      expect(byId.get(first.puzzleId)).toMatchObject({ kind: "random", mapId: M1, year: 1945, playerId: me, dailyNumber: null });
      expect(byId.get(last.puzzleId)).toMatchObject({ kind: "random", mapId: M3, year: 1960, playerId: me, dailyNumber: null });

      // Over many draws every distinct map id comes up about as often, and each year is inside a span of its map.
      const rng = seeded(42);
      for (let i = 0; i < 300; i++) await newRandom(me, deps(db, { rng }));
      const drawn = (await db.select().from(puzzle)).filter((r) => r.id !== first.puzzleId && r.id !== last.puzzleId);
      expect(drawn).toHaveLength(300);
      const counts = new Map<string, number>();
      for (const r of drawn) {
        counts.set(r.mapId, (counts.get(r.mapId) ?? 0) + 1);
        expect(spanFor(catalogue, r.mapId, r.year)).toBeDefined();
      }
      expect([...counts.keys()].sort()).toEqual(distinctIds(catalogue).sort());
      for (const n of counts.values()) expect(n).toBeGreaterThan(60);
    });
  });
});

describe("getMap and getNames", () => {
  test("the map is the fixture's play file byte for byte, and the names line up with it", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      for (const [value, mapId] of [[0, M1], [0.5, M2], [0.999, M3]] as const) {
        const view = await newRandom(me, deps(db, { rng: always(value) }));
        const bytes = await getMap(view.puzzleId, deps(db));
        const file = readFileSync(join(FIXTURE, "maps", `${mapId}.play.json`));
        expect(Buffer.compare(bytes, file)).toBe(0);
        const shapes = JSON.parse(file.toString("utf8")).objects.w.geometries as Array<{ properties: { c: number } }>;
        const { names } = await getNames(view.puzzleId, deps(db));
        expect(names).toHaveLength(shapes.length);
        names.forEach((n, i) => {
          expect(Object.keys(n).sort()).toEqual(["name", "ruler"]);
          expect(n.name === null, `${mapId} shape ${i}`).toBe(shapes[i].properties.c === 8);
        });
      }
    });
  });

  test("anyone holding a puzzle id gets its map and names: player B on player A's random puzzle, anyone on a daily", async () => {
    await withDb(async (db) => {
      const a = await newPlayer(db);
      const own = await newRandom(a, deps(db));
      const shared = await getDaily(a, "2027-01-10", deps(db));
      // getMap and getNames take no player at all: the id is the key.
      for (const id of [own.puzzleId, shared.puzzleId]) {
        expect((await getMap(id, deps(db))).length).toBeGreaterThan(0);
        expect((await getNames(id, deps(db))).names.length).toBeGreaterThan(0);
      }
    });
  });

  test("an unknown puzzle id is not_found; an id that is not a canonical uuid is not_found before the database is touched", async () => {
    await withDb(async (db) => {
      const unknown = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
      expect(await codeOf(() => getMap(unknown, deps(db)))).toBe("not_found");
      expect(await codeOf(() => getNames(unknown, deps(db)))).toBe("not_found");
      const untouchable = new Proxy({}, {
        get() {
          throw new Error("the database was touched");
        },
      }) as unknown as Db;
      for (const id of ["", "nope", "3F2504E0-4F89-41D3-9A0C-0305E82C3301", "3f2504e04f8941d39a0c0305e82c3301", `${unknown} `, "m0f3a5c7e9b1d", "../index.json"]) {
        expect(await codeOf(() => getMap(id, deps(db, { db: untouchable }))), id).toBe("not_found");
        expect(await codeOf(() => getNames(id, deps(db, { db: untouchable }))), id).toBe("not_found");
      }
    });
  });

  test("occupied land's names say so, and nothing else a reveal file holds is passed on", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const dir = fixtureCopy();
      const file = join(dir, "maps", `${M1}.reveal.json`);
      const { names } = JSON.parse(readFileSync(file, "utf8")) as { names: Array<{ name: string | null; ruler: string | null }> };
      const k = names.findIndex((n) => n.name !== null);
      const marked = names.map((n, i) => (i === k ? { ...n, ruler: "Allied Powers", occupied: true, extra: "x" } : { ...n, extra: "x" }));
      writeFileSync(file, JSON.stringify({ names: marked }));
      const onM1 = await storedPuzzle(db, me, M1, 1947);
      const got = (await getNames(onM1, deps(db, { dataDir: dir }))).names;
      expect(got[k]).toEqual({ name: names[k].name, ruler: "Allied Powers", occupied: true });
      got.forEach((n, i) => { if (i !== k) expect(Object.keys(n).sort()).toEqual(["name", "ruler"]); });
    });
  });

  test("a puzzle whose play file, reveal file or span is gone after a data update is puzzle_retired", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const noPlay = fixtureCopy();
      rmSync(join(noPlay, "maps", `${M1}.play.json`));
      const noReveal = fixtureCopy();
      rmSync(join(noReveal, "maps", `${M1}.reveal.json`));
      const onM1 = await storedPuzzle(db, me, M1, 1947);
      expect(await codeOf(() => getMap(onM1, deps(db, { dataDir: noPlay })))).toBe("puzzle_retired");
      expect(await codeOf(() => getNames(onM1, deps(db, { dataDir: noPlay })))).toBe("puzzle_retired");
      expect(await codeOf(() => getNames(onM1, deps(db, { dataDir: noReveal })))).toBe("puzzle_retired");
      // The span: the stored year is no longer inside any entry of the map, or the map left the catalogue.
      const outside = await storedPuzzle(db, me, M1, 1955);
      const updated: Catalogue = { ...catalogue, maps: catalogue.maps.filter((m) => m.id !== M3) };
      const gone = await storedPuzzle(db, me, M3, 1958);
      for (const [id, d] of [[outside, deps(db)], [gone, deps(db, { catalogue: updated })]] as const) {
        expect(await codeOf(() => getMap(id, d))).toBe("puzzle_retired");
        expect(await codeOf(() => getNames(id, d))).toBe("puzzle_retired");
      }
      // The same puzzles are fine with the files and catalogue that have them.
      expect(await codeOf(() => getMap(onM1, deps(db)))).toBe("no error");
      expect(await codeOf(() => getMap(gone, deps(db)))).toBe("no error");
    });
  });

  test("a daily whose scheduled map left the catalogue is puzzle_retired, never an error", async () => {
    await withDb(async (db) => {
      await db.insert(daily).values({ number: 10, mapId: "m0000000000aa", year: 1950, viewLon: 1, viewLat: 2 });
      const me = await newPlayer(db);
      expect(await codeOf(() => getDaily(me, "2027-01-10", deps(db)))).toBe("puzzle_retired");
    });
  });
});

// A release that renames a map (as PR 31 at the repository root renamed the ten maps of 1945 to 1954, whose holders
// changed): M1's files and spans are under NEW now, and the index aliases M1 at its years to NEW. Days and puzzles
// stored under M1 before the release keep their map, read from NEW's files and scored on NEW's span.
describe("a release that renamed a map", () => {
  const NEW = "m0000000000ee";
  /** A copy of the fixture with M1 renamed to NEW, aliased when `aliased` is true. */
  function renamed(aliased: boolean): { dir: string; catalogue: Catalogue } {
    const dir = fixtureCopy();
    for (const kind of ["play", "reveal"]) {
      writeFileSync(join(dir, "maps", `${NEW}.${kind}.json`), readFileSync(join(dir, "maps", `${M1}.${kind}.json`)));
      rmSync(join(dir, "maps", `${M1}.${kind}.json`));
    }
    const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as Catalogue;
    index.maps = index.maps.map((m) => (m.id === M1 ? { ...m, id: NEW } : m));
    if (aliased) index.aliases = [{ id: M1, startYear: 1945, endYear: 1950, to: NEW }];
    writeFileSync(join(dir, "index.json"), JSON.stringify(index));
    return { dir, catalogue: loadCatalogue(dir) };
  }

  test("a daily scheduled and played before the release still opens, shows its map and names, and takes the guess", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      await db.insert(daily).values({ number: 10, mapId: M1, year: 1947, viewLon: 1, viewLat: 2 });
      const before = await getDaily(me, "2027-01-10", deps(db));
      const { dir, catalogue: next } = renamed(true);
      const after = deps(db, { catalogue: next, dataDir: dir });
      const view = await getDaily(me, "2027-01-10", after);
      expect(view.puzzleId).toBe(before.puzzleId);
      expect(await getMap(view.puzzleId, after)).toEqual(readFileSync(join(FIXTURE, "maps", `${M1}.play.json`)));
      expect((await getNames(view.puzzleId, after)).names).toEqual((await getNames(before.puzzleId, deps(db))).names);
      const answer = await guess(me, view.puzzleId, 1953, 0, "2027-01-10", after);
      expect(answer).toMatchObject({ guess: 1953, distance: distanceOf(1953, { startYear: 1945, endYear: 1950 }), span: { startYear: 1945, endYear: 1950 } });
      // the stored rows keep the id they were written with
      const [row] = await db.select().from(puzzle).where(eq(puzzle.id, view.puzzleId));
      expect(row.mapId).toBe(M1);
    });
  });

  test("a day scheduled before the release whose puzzle is made after it opens on the renamed map", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      await db.insert(daily).values({ number: 10, mapId: M1, year: 1950, viewLon: 1, viewLat: 2 });
      const { dir, catalogue: next } = renamed(true);
      const after = deps(db, { catalogue: next, dataDir: dir });
      const view = await getDaily(me, "2027-01-10", after);
      expect(await codeOf(() => getMap(view.puzzleId, after))).toBe("no error");
      expect((await guess(me, view.puzzleId, 1950, 0, "2027-01-10", after)).distance).toBe(0);
    });
  });

  test("a random puzzle made before the release still plays", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const onM1 = await storedPuzzle(db, me, M1, 1945);
      const { dir, catalogue: next } = renamed(true);
      const after = deps(db, { catalogue: next, dataDir: dir });
      expect(await getMap(onM1, after)).toEqual(readFileSync(join(dir, "maps", `${NEW}.play.json`)));
      expect(await codeOf(() => getNames(onM1, after))).toBe("no error");
      expect((await guess(me, onM1, 1945, 0, "2027-01-10", after)).distance).toBe(0);
    });
  });

  test("without the alias, the same day and puzzle are retired, as before aliases existed", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      await db.insert(daily).values({ number: 10, mapId: M1, year: 1947, viewLon: 1, viewLat: 2 });
      const onM1 = await storedPuzzle(db, me, M1, 1945);
      const { dir, catalogue: next } = renamed(false);
      const after = deps(db, { catalogue: next, dataDir: dir });
      expect(await codeOf(() => getDaily(me, "2027-01-10", after))).toBe("puzzle_retired");
      expect(await codeOf(() => getMap(onM1, after))).toBe("puzzle_retired");
    });
  });
});

describe("guess", () => {
  test("stores one row with the player's local date and returns the span and clues, scored as score.ts scores", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const view = await newRandom(me, deps(db, { rng: always(0) })); // M1, 1945 to 1950
      const answer = await guess(me, view.puzzleId, 1953, 1234, "2027-01-11", deps(db));
      const span = { startYear: 1945, endYear: 1950 };
      const d = distanceOf(1953, span);
      expect(answer).toEqual({
        guess: 1953,
        distance: d,
        score: scoreOf(d, { min: 1945, max: 1960 }),
        span,
        clues: ["Colonia (1945 to 1950)"],
      });
      expect([d, answer.score]).toEqual([3, 93]);   // the modern pace of 40 years, not a share of the range (B1)
      const rows = await results(db);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        playerId: me,
        puzzleId: view.puzzleId,
        guessYear: 1953,
        distance: 3,
        score: 93,
        localDate: "2027-01-11",
        tookMs: 1234,
      });
    });
  });

  test("a stored result keeps the score it was given, under an older pace too", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const view = await newRandom(me, deps(db, { rng: always(0) })); // M1, 1945 to 1950
      await guess(me, view.puzzleId, 1953, 0, "2027-01-10", deps(db));
      // the score the pace of half the fixture's 15-year range gave 3 years off, before the 40-year pace
      await db.update(result).set({ score: 67 }).where(eq(result.puzzleId, view.puzzleId));
      const again = await guess(me, view.puzzleId, 1950, 0, "2027-01-10", deps(db));
      expect([again.guess, again.distance, again.score]).toEqual([1953, 3, 67]);
    });
  });

  test("a modern catalogue from 1880: a random round reaches before 1945, its range is the index's, and scores at 40 years", async () => {
    await withDb(async (db) => {
      // The fixture's maps, with M2's files drawn for 1880 to 1944 as well, first in the index.
      const from1880: Catalogue = { ...catalogue, firstYear: 1880, maps: [{ id: M2, startYear: 1880, endYear: 1944, clues: ["Colonia (1880 to 1944)"] }, ...catalogue.maps] };
      const d = (extra: Partial<RoundDeps> = {}) => deps(db, { catalogue: from1880, ...extra });
      const me = await newPlayer(db);
      const view = await newRandom(me, d({ rng: always(0) }));
      expect(view.range).toEqual({ min: 1880, max: 1960 });
      expect(view.eras[0]).toEqual({ era: "modern", min: 1880, max: 1960 });
      const [stored] = await db.select().from(puzzle).where(eq(puzzle.id, view.puzzleId));
      expect([stored.mapId, stored.year]).toEqual([M2, 1880]);
      // a year before the old first year is a fair guess now; one before 1880 is not
      expect(await codeOf(() => guess(me, view.puzzleId, 1879, 0, "2027-01-10", d()))).toBe("bad_request");
      const answer = await guess(me, view.puzzleId, 1950, 0, "2027-01-10", d());
      expect(answer).toMatchObject({ guess: 1950, distance: 6, score: 86, span: { startYear: 1880, endYear: 1944 } });
    });
  });

  test("a guess inside the span scores 100, at either end", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      for (const year of [1945, 1950]) {
        const view = await newRandom(me, deps(db, { rng: always(0) }));
        expect(await guess(me, view.puzzleId, year, 0, "2027-01-10", deps(db))).toMatchObject({ distance: 0, score: 100 });
      }
    });
  });

  test("a second guess with another year returns the first result unchanged, and one row exists", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const view = await newRandom(me, deps(db, { rng: always(0) }));
      const first = await guess(me, view.puzzleId, 1960, 100, "2027-01-10", deps(db));
      const second = await guess(me, view.puzzleId, 1947, 200, "2027-01-09", deps(db));
      expect(second).toEqual(first);
      expect(first.guess).toBe(1960);
      const rows = await results(db);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ guessYear: 1960, tookMs: 100, localDate: "2027-01-10" });
    });
  });

  test("twenty guesses at once leave one row and twenty identical answers", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const view = await newRandom(me, deps(db, { rng: always(0) }));
      const answers: RoundResult[] = await Promise.all(
        Array.from({ length: 20 }, (_, i) => guess(me, view.puzzleId, 1945 + (i % 16), i, "2027-01-10", deps(db))),
      );
      const rows = await results(db);
      expect(rows).toHaveLength(1);
      for (const a of answers) expect(a).toEqual(answers[0]);
      expect(answers[0].guess).toBe(rows[0].guessYear);
    });
  });

  test("a guess is stored under the guessing player: B on A's random puzzle leaves A's result alone", async () => {
    await withDb(async (db) => {
      const a = await newPlayer(db);
      const b = await newPlayer(db);
      const view = await newRandom(a, deps(db, { rng: always(0) }));
      const mine = await guess(a, view.puzzleId, 1950, 1, "2027-01-10", deps(db));
      const theirs = await guess(b, view.puzzleId, 1958, 2, "2027-01-10", deps(db));
      expect([mine.guess, theirs.guess]).toEqual([1950, 1958]);
      const rows = await results(db);
      expect(rows).toHaveLength(2);
      expect(rows.find((r) => r.playerId === a)).toMatchObject({ guessYear: 1950, score: 100 });
      expect(rows.find((r) => r.playerId === b)).toMatchObject({ guessYear: 1958, puzzleId: view.puzzleId });
      // The puzzle still records its owner.
      const [row] = await db.select().from(puzzle).where(eq(puzzle.id, view.puzzleId));
      expect(row.playerId).toBe(a);
    });
  });

  test("a local date two days off, or not a real date, is bad_date and stores nothing", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const view = await newRandom(me, deps(db));
      for (const date of ["2027-01-12", "2027-01-08", "2027-02-30", "not-a-date", ""]) {
        expect(await codeOf(() => guess(me, view.puzzleId, 1950, 0, date, deps(db))), date).toBe("bad_date");
      }
      expect(await results(db)).toHaveLength(0);
    });
  });

  test("a daily takes a guess only for its own date: an older or newer daily is bad_date and stores nothing", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      // The server's date is 2027-01-10; a player's own date may be a day either side, so all three dailies exist.
      const [yesterday, today, tomorrow] = await Promise.all(
        ["2027-01-09", "2027-01-10", "2027-01-11"].map((date) => getDaily(me, date, deps(db))),
      );
      expect([yesterday.number, today.number, tomorrow.number]).toEqual([9, 10, 11]);
      // Yesterday's daily guessed with today's date (stale), tomorrow's with today's (not yet), today's with either.
      for (const [view, date] of [[yesterday, "2027-01-10"], [yesterday, "2027-01-11"], [tomorrow, "2027-01-10"], [tomorrow, "2027-01-09"], [today, "2027-01-09"], [today, "2027-01-11"]] as const) {
        expect(await codeOf(() => guess(me, view.puzzleId, 1950, 0, date, deps(db))), `daily ${view.number} on ${date}`).toBe("bad_date");
      }
      expect(await results(db)).toHaveLength(0);
      // Each daily on its own date is taken: the player at UTC-12 still on the 9th, at UTC+14 already on the 11th.
      for (const [view, date] of [[yesterday, "2027-01-09"], [today, "2027-01-10"], [tomorrow, "2027-01-11"]] as const) {
        expect(await codeOf(() => guess(me, view.puzzleId, 1950, 0, date, deps(db))), `daily ${view.number} on ${date}`).toBe("no error");
      }
      const rows = await results(db);
      expect(rows.map((r) => r.localDate).sort()).toEqual(["2027-01-09", "2027-01-10", "2027-01-11"]);
    });
  });

  test("a daily from days ago is bad_date whatever date the guess names, and stores nothing", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      // Its id is the same for everyone, so a player who kept it could try to fill in a missed day later.
      const old = await getDaily(me, "2027-01-05", deps(db, { now: () => new Date("2027-01-05T12:00:00Z") }));
      for (const date of ["2027-01-09", "2027-01-10", "2027-01-11"]) {
        expect(await codeOf(() => guess(me, old.puzzleId, 1950, 0, date, deps(db))), date).toBe("bad_date");
      }
      expect(await results(db)).toHaveLength(0);
    });
  });

  test("a random puzzle takes a guess with any date the server accepts, whenever it was made", async () => {
    await withDb(async (db) => {
      const players = await Promise.all([newPlayer(db), newPlayer(db), newPlayer(db)]);
      const view = await newRandom(players[0], deps(db, { now: () => new Date("2027-01-05T12:00:00Z") }));
      for (const [i, date] of ["2027-01-09", "2027-01-10", "2027-01-11"].entries()) {
        expect(await codeOf(() => guess(players[i], view.puzzleId, 1950, 0, date, deps(db))), date).toBe("no error");
      }
      expect(await results(db)).toHaveLength(3);
    });
  });

  test("a year that is not a whole number in the era's range, or a tookMs out of range, is bad_request and stores nothing", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const view = await newRandom(me, deps(db));
      for (const [year, tookMs] of [[19.5, 0], [1e9, 0], [1944, 0], [1961, 0], [-5, 0], [1950, -1], [1950, 86_400_001], [1950, 1.5]]) {
        expect(await codeOf(() => guess(me, view.puzzleId, year, tookMs, "2027-01-10", deps(db))), `${year} ${tookMs}`).toBe("bad_request");
      }
      expect(await results(db)).toHaveLength(0);
      expect(await codeOf(() => guess(me, view.puzzleId, 1950, 86_400_000, "2027-01-10", deps(db)))).toBe("no error");
    });
  });

  test("a round of a five-map day plays by its id under its day's rules, and is never the one-map daily", async () => {
    // Migration 0004 holds them (written by ensureDaySchedule from FIVE_MAP_FROM's day on); with it off (these deps
    // leave it to the environment, where it is off), the day is one map and its daily is as before.
    vi.stubEnv("FIVE_MAP_FROM", "off");
    await withDb(async (db) => {
      const me = await newPlayer(db);
      // the order the player plays the day's rounds in is keyed with the cookie secret (src/server/day-order.ts)
      const secret = "test-secret-for-the-rounds-db-tests!!!!!";
      const d = deps(db, { secret });
      const [first, second] = dayOrder("modern", 10, me, secret);
      await db.insert(dayRound).values([1, 2, 3, 4, 5].map((roundNo) => ({ era: "modern" as const, number: 10, roundNo, mapId: M1, year: 1947, viewLon: 0, viewLat: 0 })));
      const roundPuzzle = async (roundNo: number) => {
        const [row] = await db
          .insert(puzzle)
          .values({ kind: "day_round" as const, mapId: M1, year: 1947, viewLon: 0, viewLat: 0, roundDay: 10, roundNo })
          .returning({ id: puzzle.id });
        return row;
      };
      const one = await roundPuzzle(first);
      const two = await roundPuzzle(second);
      expect((await getMap(one.id, d, async () => me)).length).toBeGreaterThan(0);
      expect((await getNames(one.id, d, async () => me)).names.length).toBeGreaterThan(0);
      // not before the player's first map, not on another day's date, then in their order
      expect(await codeOf(() => guess(me, two.id, 1947, 0, "2027-01-10", d))).toBe("bad_request");
      expect(await codeOf(() => guess(me, one.id, 1947, 0, "2027-01-09", d))).toBe("bad_date");
      expect(await results(db)).toHaveLength(0);
      expect(await guess(me, one.id, 1947, 0, "2027-01-10", d)).toMatchObject({ score: 100, next: { round: 2, puzzleId: two.id } });
      // nor is it the day's daily
      const day = await getDaily(me, "2027-01-10", deps(db));
      expect(day.kind).toBe("daily");
      expect([one.id, two.id]).not.toContain(day.puzzleId);
    });
  });

  test("an unknown puzzle is not_found and a retired one puzzle_retired, storing nothing", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      expect(await codeOf(() => guess(me, "3f2504e0-4f89-41d3-9a0c-0305e82c3301", 1950, 0, "2027-01-10", deps(db)))).toBe("not_found");
      const noPlay = fixtureCopy();
      rmSync(join(noPlay, "maps", `${M1}.play.json`));
      const onM1 = await storedPuzzle(db, me, M1, 1947);
      expect(await codeOf(() => guess(me, onM1, 1950, 0, "2027-01-10", deps(db, { dataDir: noPlay })))).toBe("puzzle_retired");
      const outside = await storedPuzzle(db, me, M1, 1955);
      expect(await codeOf(() => guess(me, outside, 1950, 0, "2027-01-10", deps(db)))).toBe("puzzle_retired");
      expect(await results(db)).toHaveLength(0);
    });
  });
});

describe("parseGuess", () => {
  const good = { puzzleId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301", year: 1950, tookMs: 0, localDate: "2027-01-10" };
  const d = { catalogue, now: () => NOW };

  test("takes exactly the four fields, checked", async () => {
    expect(parseGuess(good, d)).toEqual(good);
  });

  test("refuses anything else as bad_request", async () => {
    const noYear: Record<string, unknown> = { ...good };
    delete noYear.year;
    const bad: unknown[] = [
      { ...good, year: 19.5 },
      { ...good, year: "1960" },
      { ...good, year: 1e9 },
      { ...good, year: 1944 },
      { ...good, year: null },
      noYear,
      { ...good, tookMs: 86_400_001 },
      { ...good, tookMs: -1 },
      { ...good, tookMs: "5" },
      { ...good, puzzleId: "not-a-uuid" },
      { ...good, puzzleId: good.puzzleId.toUpperCase() },
      { ...good, localDate: 20270110 },
      { ...good, extra: 1 },
      // JSON.parse makes "__proto__" a key of its own, which a strict object refuses like any other extra key.
      JSON.parse(JSON.stringify(good).replace("{", '{"__proto__":{"year":1950},')),
      [good],
      null,
      "1950",
    ];
    for (const body of bad) expect(await codeOf(async () => parseGuess(body, d)), JSON.stringify(body)).toBe("bad_request");
  });

  test("refuses a local date the server does not accept as bad_date", async () => {
    expect(await codeOf(async () => parseGuess({ ...good, localDate: "2027-01-12" }, d))).toBe("bad_date");
  });
});

describe("player rows", () => {
  test("rounds never make or change a player", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const view = await newRandom(me, deps(db));
      await getDaily(me, "2027-01-10", deps(db));
      await getMap(view.puzzleId, deps(db));
      await guess(me, view.puzzleId, 1950, 0, "2027-01-10", deps(db));
      expect(await db.select().from(player)).toHaveLength(1);
      const [row] = await db.select().from(result).where(and(eq(result.playerId, me), eq(result.puzzleId, view.puzzleId)));
      expect(row).toBeDefined();
    });
  });
});
