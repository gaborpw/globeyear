// Random sets (docs/five-map-daily.md, section 5, "Random sets", and section 6), against Postgres with the fixture
// catalogue (three modern maps, 1945 to 1960, so a set repeats maps; two older eras of three maps): POST and
// GET /api/random/set, all five rounds written at once, ids one at a time, the order rule, resuming, a new set in
// place of the open one, another player's set, the switch, the rate limit, and the random line of the stats. Each test
// has a database of its own and a fixed clock. The picking itself is tested in test/set-pick.test.ts (and here, that a
// set keeps its era's gap: 8 places in the modern era, 5 in an older one), the migration in schema.db.test.ts.
// Needs Postgres: `docker compose up -d --wait` in site/.
import { readFileSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { desc, eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { randomPost, randomSetGet, randomSetPost } from "../../src/server/api";
import type { ApiDeps } from "../../src/server/api";
import { loadCatalogue } from "../../src/server/catalogue";
import type { Catalogue } from "../../src/server/catalogue";
import type { Db } from "../../src/server/db/client";
import { player, puzzle, randomSet, result } from "../../src/server/db/schema";
import { DAY_GAP, MODERN_DAY_GAP } from "../../src/server/day-schedule";
import { ApiError } from "../../src/server/errors";
import { PLAYER_COOKIE } from "../../src/server/player";
import { createLimiter } from "../../src/server/ratelimit";
import { getRandomSet, newRandomSet, setsOn } from "../../src/server/random-set";
import type { SetState, SetView } from "../../src/server/random-set";
import { getMap, getNames, guess, newRandom } from "../../src/server/rounds";
import type { GuessResult, RoundDeps } from "../../src/server/rounds";
import { getStats } from "../../src/server/stats";
import { cookieJar } from "../cookie-jar";
import { viaRailway } from "../forwarded-for";
import { ANSWER_WORDS, MAP_ID_ANYWHERE, yearsIn } from "../leaks";
import { landShapes, onLand } from "../../src/server/start-view";
import { seeded } from "../seeded";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);
afterEach(() => {
  vi.unstubAllEnvs();
});

const FIXTURE = fileURLToPath(new URL("../fixtures/data", import.meta.url));
const catalogue = loadCatalogue(FIXTURE);

/** The server's clock: noon UTC on 10 January 2027, day 10 of a schedule that starts on 1 January. */
const NOW = new Date("2027-01-10T12:00:00Z");
const EPOCH = "2027-01-01";
const TODAY = "2027-01-10";
/** The switch: FIVE_MAP_FROM is 9 January 2027, day 9, so sets are on. */
const FROM = 9;
// A test secret, made up for these tests: 40 characters.
const SECRET = "test-secret-for-the-random-set-db-tests!";
const SITE = "http://localhost:3000";
const YEARS = [1950, 1946, 1958, 1953, 1960];

function deps(db: Db, extra: Partial<RoundDeps> = {}): RoundDeps {
  return { db, catalogue, dataDir: FIXTURE, now: () => NOW, epoch: EPOCH, rng: seeded(1), fiveMapFrom: FROM, ...extra };
}

async function newPlayer(db: Db): Promise<string> {
  const [row] = await db.insert(player).values({}).returning({ id: player.id });
  return row.id;
}

/** The ApiError code a call fails with, or "no error". */
async function codeOf(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return "no error";
  } catch (e) {
    if (e instanceof ApiError) return e.code;
    throw e;
  }
}

/** Guesses the next `count` rounds of `set`, in order, each answer's `next` the next round; returns the answers. */
async function play(db: Db, me: string, set: SetView, count: number, d: RoundDeps = deps(db)): Promise<GuessResult[]> {
  let next: SetView["next"] | null = set.next;
  const answers: GuessResult[] = [];
  for (let i = 0; i < count && next; i++) {
    const answer = await guess(me, next.puzzleId, YEARS[(next.round - 1) % YEARS.length], 1000, TODAY, d);
    answers.push(answer);
    next = answer.next ?? null;
  }
  return answers;
}

describe("newRandomSet", () => {
  test("writes the set and all five rounds at once, random puzzles of its player in places 1 to 5, and answers round 1 alone", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const set = await newRandomSet(me, deps(db));
      expect(Object.keys(set).sort()).toEqual(["era", "eras", "next", "played", "range"]);
      expect(set).toMatchObject({ era: "modern", range: { min: 1945, max: 1960 }, played: [] });
      expect(set.next.round).toBe(1);

      const sets = await db.select().from(randomSet);
      expect(sets).toHaveLength(1);
      expect(sets[0]).toMatchObject({ playerId: me, era: "modern" });
      const rows = await db.select().from(puzzle).orderBy(puzzle.roundNo);
      expect(rows.map((r) => [r.kind, r.roundNo, r.setId, r.playerId, r.era])).toEqual(
        [1, 2, 3, 4, 5].map((k) => ["random", k, sets[0].id, me, "modern"]),
      );
      expect(rows[0].id).toBe(set.next.puzzleId);
      // three maps in the fixture: each shown before any twice, every year inside its map's spans
      const counts = new Map<string, number>();
      for (const r of rows) counts.set(r.mapId, (counts.get(r.mapId) ?? 0) + 1);
      expect(counts.size).toBe(3);
      for (const r of rows) {
        const spans = catalogue.maps.filter((m) => m.id === r.mapId);
        expect(spans.some((m) => m.startYear <= r.year && r.year <= m.endYear)).toBe(true);
      }
    });
  });

  test("an older era's set: its own maps, years and views", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const set = await newRandomSet(me, deps(db), "medieval");
      expect(set.era).toBe("medieval");
      expect(set.range).toEqual({ min: 500, max: 529 });
      const rows = await db.select().from(puzzle);
      expect(rows.every((r) => r.era === "medieval" && r.mapId.startsWith("mb") && r.year >= 500 && r.year <= 529)).toBe(true);
      expect(await codeOf(() => newRandomSet(me, deps(db), "early-modern"))).toBe("not_found");
    });
  });

  test("a modern set's five maps are 8 places apart, an older era's 5, as their dailies' days (Peter, 10 December 2026)", async () => {
    // 105 one-year modern maps, as data release v0.4.0 has from 1880, and 116 medieval spans, each map's play file a
    // copy of one of the fixture's (in a folder of their own), since a set's first round must have one
    const idOf = (prefix: string, i: number) => `m${prefix}${(i + 1).toString(16).padStart(11, "0")}`;
    const modern: Catalogue = {
      era: "modern",
      firstYear: 1880,
      lastYear: 1984,
      maps: Array.from({ length: 105 }, (_, i) => ({ id: idOf("c", i), startYear: 1880 + i, endYear: 1880 + i, clues: [] })),
    };
    const older: Catalogue = {
      era: "medieval",
      firstYear: 500,
      lastYear: 500 + 3 * 116 - 1,
      maps: Array.from({ length: 116 }, (_, i) => ({ id: idOf("d", i), startYear: 500 + 3 * i, endYear: 502 + 3 * i, clues: [] })),
    };
    const dir = await mkdtemp(join(tmpdir(), "globeyear-sets-"));
    try {
      await mkdir(join(dir, "maps"));
      await mkdir(join(dir, "eras", "medieval", "maps"), { recursive: true });
      for (const m of modern.maps) await copyFile(join(FIXTURE, "maps", "m0f3a5c7e9b1d.play.json"), join(dir, "maps", `${m.id}.play.json`));
      for (const m of older.maps) await copyFile(join(FIXTURE, "eras", "medieval", "maps", "mb00000000001.play.json"), join(dir, "eras", "medieval", "maps", `${m.id}.play.json`));
      await withDb(async (db) => {
        const me = await newPlayer(db);
        /** The closest two maps of 40 new sets of the era, in places of its list. */
        const closestOf = async (era: "modern" | "medieval", c: Catalogue): Promise<number> => {
          let closest = Infinity;
          for (let i = 0; i < 40; i++) {
            await newRandomSet(me, deps(db, { catalogue: modern, eras: { medieval: older }, dataDir: dir, rng: seeded(100 + i) }), era);
            const [latest] = await db.select().from(randomSet).where(eq(randomSet.era, era)).orderBy(desc(randomSet.createdAt)).limit(1);
            const rows = await db.select().from(puzzle).where(eq(puzzle.setId, latest.id));
            expect(rows).toHaveLength(5);
            const places = rows.map((r) => c.maps.findIndex((m) => m.id === r.mapId));
            for (const p of places) for (const q of places) if (p !== q) closest = Math.min(closest, Math.abs(p - q));
          }
          return closest;
        };
        expect(await closestOf("modern", modern)).toBe(MODERN_DAY_GAP);
        const closestOlder = await closestOf("medieval", older);
        expect(closestOlder).toBeGreaterThanOrEqual(DAY_GAP);
        expect(closestOlder).toBeLessThan(MODERN_DAY_GAP);
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("nothing in a new set, or a resumed one, holds a year, a span, a clue or a map id", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const set = await newRandomSet(me, deps(db));
      const resumed = await getRandomSet(me, deps(db));
      for (const text of [JSON.stringify(set), JSON.stringify(resumed)]) {
        expect(text).not.toMatch(MAP_ID_ANYWHERE);
        // `range` is the era's, as on every puzzle; the round itself names nothing
        expect(JSON.stringify(set.next)).not.toMatch(ANSWER_WORDS);
        expect(yearsIn(JSON.stringify(set.next), 1945, 1960)).toEqual([]);
      }
    });
  });
});

describe("where a set's maps open", () => {
  // Peter's phone test, 5 December 2026: maps of a set opened facing the sea. Each round's view is on land of its map.
  test("every round of a set, and a single random round, opens with land in the middle", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      for (let seed = 1; seed <= 4; seed++) await newRandomSet(me, deps(db, { rng: seeded(seed) }));
      await newRandom(me, deps(db));
      const rows = await db.select().from(puzzle);
      expect(rows).toHaveLength(21);
      for (const r of rows) {
        const land = landShapes(JSON.parse(readFileSync(join(FIXTURE, "maps", `${r.mapId}.play.json`), "utf8")), "modern");
        expect(onLand(land, { lon: r.viewLon, lat: r.viewLat }), `${r.mapId} at ${r.viewLon}, ${r.viewLat}`).toBe(true);
      }
    });
  });
});

describe("the rounds of a set", () => {
  test("ids one at a time: each next round only in the answer to the guess before, and null after the fifth", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const set = await newRandomSet(me, deps(db));
      const rows = await db.select().from(puzzle).orderBy(puzzle.roundNo);
      const answers = await play(db, me, set, 5);
      expect(answers.map((a) => a.next?.round ?? null)).toEqual([2, 3, 4, 5, null]);
      expect(answers.slice(0, 4).map((a) => a.next?.puzzleId)).toEqual(rows.slice(1).map((r) => r.id));
      for (const a of answers) expect(Object.keys(a).sort()).toEqual(["clues", "distance", "guess", "next", "score", "span"]);
      expect(await db.select().from(result)).toHaveLength(5);
    });
  });

  test("a guess out of order is bad_request and stores nothing", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      await newRandomSet(me, deps(db));
      const rows = await db.select().from(puzzle).orderBy(puzzle.roundNo);
      expect(await codeOf(() => guess(me, rows[2].id, 1950, 0, TODAY, deps(db)))).toBe("bad_request");
      await guess(me, rows[0].id, 1950, 0, TODAY, deps(db));
      expect(await codeOf(() => guess(me, rows[2].id, 1950, 0, TODAY, deps(db)))).toBe("bad_request");
      expect(await db.select().from(result)).toHaveLength(1);
    });
  });

  test("one result per round: a second guess answers the first, with the same next round", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const set = await newRandomSet(me, deps(db));
      const first = await guess(me, set.next.puzzleId, 1950, 0, TODAY, deps(db));
      const again = await guess(me, set.next.puzzleId, 1960, 0, TODAY, deps(db));
      expect(again).toEqual(first);
      expect(await db.select().from(result)).toHaveLength(1);
    });
  });

  test("another player's set is not_found, to guess on, and is not theirs to resume; its map and names are anyone's", async () => {
    await withDb(async (db) => {
      const a = await newPlayer(db);
      const b = await newPlayer(db);
      const set = await newRandomSet(a, deps(db));
      expect(await codeOf(() => guess(b, set.next.puzzleId, 1950, 0, TODAY, deps(db)))).toBe("not_found");
      expect(await db.select().from(result)).toEqual([]);
      expect(await getRandomSet(b, deps(db))).toEqual({ maps: 5, set: null });
      // as for any puzzle, its id is the key to its map and names
      expect((await getMap(set.next.puzzleId, deps(db))).length).toBeGreaterThan(0);
      expect((await getNames(set.next.puzzleId, deps(db))).names.length).toBeGreaterThan(0);
    });
  });

  test("a single random round plays as before: any player may guess it, and its answer has no next", async () => {
    await withDb(async (db) => {
      const a = await newPlayer(db);
      const b = await newPlayer(db);
      const one = await newRandom(a, deps(db));
      const answer = await guess(b, one.puzzleId, 1950, 0, TODAY, deps(db));
      expect(Object.keys(answer).sort()).toEqual(["clues", "distance", "guess", "score", "span"]);
      expect((await db.select().from(puzzle))[0]).toMatchObject({ setId: null, roundNo: null });
    });
  });
});

describe("getRandomSet", () => {
  test("resumes the latest unfinished set: its played rounds with their results, and the next", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const set = await newRandomSet(me, deps(db));
      expect(await getRandomSet(me, deps(db))).toEqual({ maps: 5, set });
      const answers = await play(db, me, set, 2);
      const resumed = (await getRandomSet(me, deps(db))).set!;
      expect(resumed.played.map((p) => p.round)).toEqual([1, 2]);
      expect(resumed.played.map((p) => p.result)).toEqual(answers.map(({ guess, distance, score, span, clues }) => ({ guess, distance, score, span, clues })));
      expect(resumed.next).toEqual(answers[1].next);
    });
  });

  test("a new set replaces the open one; a finished set is not resumed; each era has its own", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const old = await newRandomSet(me, deps(db));
      await play(db, me, old, 2);
      const fresh = await newRandomSet(me, deps(db));
      expect((await getRandomSet(me, deps(db))).set).toEqual(fresh);
      const medieval = await newRandomSet(me, deps(db), "medieval");
      expect((await getRandomSet(me, deps(db), "medieval")).set).toEqual(medieval);
      expect((await getRandomSet(me, deps(db))).set).toEqual(fresh);
      await play(db, me, fresh, 5);
      expect(await getRandomSet(me, deps(db))).toEqual({ maps: 5, set: null });
      expect((await getStats(me, TODAY, deps(db))).random.played).toBe(1);
    });
  });

  test("a set a new one replaced is dropped: a tab still holding it cannot guess on it, so it can never be finished and count", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const old = await newRandomSet(me, deps(db));
      await play(db, me, old, 2);
      const [{ setId }] = await db.select({ setId: puzzle.setId }).from(puzzle).where(eq(puzzle.id, old.next.puzzleId));
      const oldRounds = await db.select().from(puzzle).where(eq(puzzle.setId, setId!)).orderBy(puzzle.roundNo);
      await newRandomSet(me, deps(db));
      // a round not yet guessed, and one already guessed: both not_found now, and nothing stored
      expect(await codeOf(() => guess(me, oldRounds[2].id, 1950, 0, TODAY, deps(db)))).toBe("not_found");
      expect(await codeOf(() => guess(me, oldRounds[0].id, 1950, 0, TODAY, deps(db)))).toBe("not_found");
      expect(await db.select().from(result)).toHaveLength(2);
      expect((await getStats(me, TODAY, deps(db))).random).toEqual({ played: 0, average: null });
      // another era's new set does not drop it: each era keeps its own open set
      const kept = await newRandomSet(me, deps(db));
      await newRandomSet(me, deps(db), "medieval");
      expect(await codeOf(() => guess(me, kept.next.puzzleId, 1950, 0, TODAY, deps(db)))).toBe("no error");
      // a finished set a new one replaced still counts: it was finished while it was the open one
      const [{ keptId }] = await db.select({ keptId: puzzle.setId }).from(puzzle).where(eq(puzzle.id, kept.next.puzzleId));
      for (const r of (await db.select().from(puzzle).where(eq(puzzle.setId, keptId!)).orderBy(puzzle.roundNo)).slice(1)) {
        await guess(me, r.id, 1950, 0, TODAY, deps(db));
      }
      await newRandomSet(me, deps(db));
      expect((await getStats(me, TODAY, deps(db))).random.played).toBe(1);
    });
  });

  test("a set whose map a data update took away is not resumed: the page starts a new one", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      await newRandomSet(me, deps(db));
      const [first] = await db.select().from(puzzle).where(eq(puzzle.roundNo, 1));
      const without = { ...catalogue, maps: catalogue.maps.filter((m) => m.id !== first.mapId) };
      expect(await getRandomSet(me, deps(db, { catalogue: without }))).toEqual({ maps: 5, set: null });
    });
  });
});

describe("the switch", () => {
  test("sets start once the server's UTC date reaches FIVE_MAP_FROM's day; before it, or off, random play is one map", async () => {
    expect(setsOn({ now: () => NOW, epoch: EPOCH, fiveMapFrom: 10 })).toBe(true);
    expect(setsOn({ now: () => NOW, epoch: EPOCH, fiveMapFrom: 11 })).toBe(false);
    // the server's date, not a player's: 23:59 UTC on day 10 is still day 10
    expect(setsOn({ now: () => new Date("2027-01-10T23:59:59Z"), epoch: EPOCH, fiveMapFrom: 11 })).toBe(false);
    expect(setsOn({ now: () => new Date("2027-01-11T00:00:00Z"), epoch: EPOCH, fiveMapFrom: 11 })).toBe(true);
    expect(setsOn({ now: () => NOW, epoch: EPOCH, fiveMapFrom: null })).toBe(false);
    // a server clock before the epoch numbers no day yet
    expect(setsOn({ now: () => NOW, epoch: "2027-02-01", fiveMapFrom: 1 })).toBe(false);
    await withDb(async (db) => {
      const me = await newPlayer(db);
      expect(await getRandomSet(me, deps(db, { fiveMapFrom: 11 }))).toEqual({ maps: 1, set: null });
      expect(await getRandomSet(me, deps(db, { fiveMapFrom: null }))).toEqual({ maps: 1, set: null });
    });
  });

  test("read from FIVE_MAP_FROM in the environment when the deps leave it out", async () => {
    vi.stubEnv("DAILY_EPOCH", EPOCH);
    vi.stubEnv("FIVE_MAP_FROM", "2027-01-10");
    expect(setsOn({ now: () => NOW })).toBe(true);
    vi.stubEnv("FIVE_MAP_FROM", "2027-01-11");
    expect(setsOn({ now: () => NOW })).toBe(false);
    // unset: five maps, and sets, from DAILY_EPOCH's day; `off`: one map at a time
    vi.stubEnv("FIVE_MAP_FROM", "");
    expect(setsOn({ now: () => NOW })).toBe(true);
    vi.stubEnv("FIVE_MAP_FROM", "off");
    expect(setsOn({ now: () => NOW })).toBe(false);
  });
});

describe("POST and GET /api/random/set", () => {
  const get = (path: string, ip = "203.0.113.10") => new Request(`${SITE}${path}`, { headers: { host: "localhost:3000", "x-forwarded-for": viaRailway(ip) } });
  const post = (body: string, ip = "203.0.113.10") =>
    new Request(`${SITE}/api/random/set`, {
      method: "POST",
      body,
      headers: { host: "localhost:3000", "x-forwarded-for": viaRailway(ip), "content-type": "application/json", origin: SITE },
    });
  const base = (db: Db, extra: Partial<ApiDeps> = {}): ApiDeps => ({ ...deps(db), secret: SECRET, limiter: createLimiter(), cookies: cookieJar().jar, ...extra });

  test("POST makes a set and GET resumes it for the cookie's player, no-store; another browser's GET has none", async () => {
    await withDb(async (db) => {
      const { jar, set: cookies } = cookieJar();
      const made = await randomSetPost(post("{}"), base(db, { cookies: jar }));
      expect(made.status).toBe(200);
      expect(made.headers.get("cache-control")).toBe("private, no-store");
      const set = (await made.json()) as SetView;
      expect(set.next.round).toBe(1);
      const cookie = cookies.find((c) => c.name === PLAYER_COOKIE)!.value;
      const back = cookieJar({ [PLAYER_COOKIE]: cookie });
      const resumed = (await (await randomSetGet(get("/api/random/set"), base(db, { cookies: back.jar }))).json()) as SetState;
      expect(resumed).toEqual({ maps: 5, set });
      const other = (await (await randomSetGet(get("/api/random/set"), base(db))).json()) as SetState;
      expect(other).toEqual({ maps: 5, set: null });
    });
  });

  test("an era by name; a bad body or era is bad_request, an era the data lacks not_found, before a player is made", async () => {
    await withDb(async (db) => {
      const medieval = await randomSetPost(post(`{"era":"medieval"}`), base(db));
      expect(((await medieval.json()) as SetView).era).toBe("medieval");
      expect((await randomSetGet(get("/api/random/set?era=medieval"), base(db))).status).toBe(200);
      expect(await db.select().from(player)).toHaveLength(2);
      const refused: Array<[Promise<Response>, number, string]> = [
        [randomSetPost(post(`{"era":"renaissance"}`), base(db)), 400, "bad_request"],
        [randomSetPost(post(`{"era":"modern","x":1}`), base(db)), 400, "bad_request"],
        [randomSetPost(post(`{"era":"early-modern"}`), base(db)), 404, "not_found"],
        [randomSetGet(get("/api/random/set?era=renaissance"), base(db)), 400, "bad_request"],
        [randomSetGet(get("/api/random/set?era=medieval&era=modern"), base(db)), 400, "bad_request"],
        [randomSetGet(get("/api/random/set?era=early-modern"), base(db)), 404, "not_found"],
      ];
      for (const [answer, status, code] of refused) {
        const r = await answer;
        expect(r.status).toBe(status);
        expect((await r.json()).code).toBe(code);
      }
      expect(await db.select().from(player)).toHaveLength(2);
    });
  });

  test("before the switch: GET says one map and makes no player, POST is not_found, and POST /api/random still makes a single round", async () => {
    await withDb(async (db) => {
      const off = (extra: Partial<ApiDeps> = {}) => base(db, { fiveMapFrom: null, ...extra });
      const r = await randomSetGet(get("/api/random/set"), off());
      expect(await r.json()).toEqual({ maps: 1, set: null });
      expect(await db.select().from(player)).toEqual([]);
      const refused = await randomSetPost(post("{}"), off());
      expect(refused.status).toBe(404);
      expect(await db.select().from(randomSet)).toEqual([]);
      const single = await randomPost(new Request(`${SITE}/api/random`, { method: "POST", body: "{}", headers: { host: "localhost:3000", "content-type": "application/json", origin: SITE } }), off());
      expect(single.status).toBe(200);
      // with sets on too, an old tab's POST /api/random makes a single round, a one-map set
      const onToo = await randomPost(new Request(`${SITE}/api/random`, { method: "POST", body: "{}", headers: { host: "localhost:3000", "content-type": "application/json", origin: SITE } }), base(db));
      expect(onToo.status).toBe(200);
      const rows = await db.select().from(puzzle);
      expect(rows).toHaveLength(2);
      expect(rows.every((p) => p.setId === null && p.roundNo === null)).toBe(true);
    });
  });

  // 321 requests: 30 seconds, for slower machines (here well under one)
  test("a POST while sets are off is not_found and costs the address nothing", async () => {
    await withDb(async (db) => {
      const limiter = createLimiter();
      const off = base(db, { fiveMapFrom: null, limiter });
      for (let i = 0; i < 20; i++) expect((await randomSetPost(post("{}", "203.0.113.99"), off)).status).toBe(404);
      // all 300 of the address's minute are still there: 20 refused sets charged 5 each would have taken 100
      const statuses: number[] = [];
      for (let i = 0; i < 301; i++) statuses.push((await randomSetGet(get("/api/random/set", "203.0.113.99"), off)).status);
      expect(statuses.slice(0, 300).every((s) => s === 200)).toBe(true);
      expect(statuses[300]).toBe(429);
    });
  }, 30_000);

  test("a set counts five against a player's 60 new puzzles a minute: 12 sets, then too_many, which writes nothing; a classmate on the address still gets one", async () => {
    await withDb(async (db) => {
      const limiter = createLimiter();
      const first = cookieJar();
      expect((await randomSetPost(post("{}", "203.0.113.77"), base(db, { limiter, cookies: first.jar }))).status).toBe(200);
      const mine = cookieJar({ [PLAYER_COOKIE]: first.set.find((c) => c.name === PLAYER_COOKIE)!.value }).jar;
      const statuses: number[] = [];
      for (let i = 0; i < 12; i++) statuses.push((await randomSetPost(post("{}", "203.0.113.77"), base(db, { limiter, cookies: mine }))).status);
      expect(statuses.slice(0, 11).every((s) => s === 200)).toBe(true);
      expect(statuses[11]).toBe(429);
      expect(await db.select().from(randomSet)).toHaveLength(12);
      // the player's single calls share the count
      expect((await randomSetGet(get("/api/random/set", "203.0.113.77"), base(db, { limiter, cookies: mine }))).status).toBe(429);
      // the address has room for 300: another player there still gets a set
      expect((await randomSetPost(post("{}", "203.0.113.77"), base(db, { limiter }))).status).toBe(200);
    });
  });

  // 61 sets of five puzzles: 30 seconds, for slower machines (here under a second)
  test("a set counts five against an address's 300 new puzzles a minute: 60 sets from a class, then too_many, which writes nothing", async () => {
    await withDb(async (db) => {
      const limiter = createLimiter();
      const statuses: number[] = [];
      // each a new player (no cookie), so only the address's count is reached
      for (let i = 0; i < 61; i++) statuses.push((await randomSetPost(post("{}", "203.0.113.77"), base(db, { limiter }))).status);
      expect(statuses.slice(0, 60).every((s) => s === 200)).toBe(true);
      expect(statuses[60]).toBe(429);
      expect(await db.select().from(randomSet)).toHaveLength(60);
      // the address's single calls share the count
      expect((await randomSetGet(get("/api/random/set", "203.0.113.77"), base(db, { limiter }))).status).toBe(429);
      // with 297 taken, a set does not fit but a single call still does
      const other = createLimiter();
      for (let i = 0; i < 297; i++) other.limit("puzzle:ip:203.0.113.88", 300, 60_000);
      expect((await randomSetPost(post("{}", "203.0.113.88"), base(db, { limiter: other }))).status).toBe(429);
      expect((await randomSetGet(get("/api/random/set", "203.0.113.88"), base(db, { limiter: other }))).status).toBe(200);
    });
  }, 30_000);
});

describe("the random line of the stats", () => {
  test("only finished sets and single rounds count: a set by its rounded mean, a single round by its score", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      expect((await getStats(me, TODAY, deps(db))).random).toEqual({ played: 0, average: null });
      const done = await newRandomSet(me, deps(db));
      const answers = await play(db, me, done, 5);
      const setScore = Math.round(answers.reduce((a, b) => a + b.score, 0) / 5);
      // an unfinished set never counts
      await play(db, me, await newRandomSet(me, deps(db)), 4);
      expect((await getStats(me, TODAY, deps(db))).random).toEqual({ played: 1, average: setScore });
      // a single round from before is a one-map set
      const one = await newRandom(me, deps(db));
      const single = await guess(me, one.puzzleId, 1950, 0, TODAY, deps(db));
      expect((await getStats(me, TODAY, deps(db))).random).toEqual({ played: 2, average: Math.round((setScore + single.score) / 2) });
      // each era on its own, and each player's own results only
      expect((await getStats(me, TODAY, deps(db), "medieval")).random).toEqual({ played: 0, average: null });
      expect((await getStats(await newPlayer(db), TODAY, deps(db))).random).toEqual({ played: 0, average: null });
      // the daily's stats are untouched
      expect((await getStats(me, TODAY, deps(db))).daily.played).toBe(0);
    });
  });

  test("deleting a player deletes their sets, the sets' rounds and results, and nobody else's", async () => {
    await withDb(async (db) => {
      const a = await newPlayer(db);
      const b = await newPlayer(db);
      await play(db, a, await newRandomSet(a, deps(db)), 3);
      await play(db, b, await newRandomSet(b, deps(db)), 2);
      await db.delete(player).where(eq(player.id, a));
      expect((await db.select().from(randomSet)).map((s) => s.playerId)).toEqual([b]);
      expect(await db.select().from(puzzle)).toHaveLength(5);
      expect((await db.select().from(result)).map((r) => r.playerId)).toEqual([b, b]);
    });
  });
});
