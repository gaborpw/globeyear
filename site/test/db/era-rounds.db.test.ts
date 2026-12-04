// The older eras' rounds, stats and API (src/server/rounds.ts, stats.ts and api.ts) against Postgres, on the fixture's
// eras: classical-ancient (12 maps, 60 BC to AD 59, one span from 4 BC to AD 3) and medieval (3 maps, 500 to 529);
// it has no early-modern era. Each test has a database of its own and a fixed clock: day 10 of a schedule from
// 1 January 2027. Needs Postgres: `docker compose up -d --wait` in site/.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, test } from "vitest";
import { score as scoreOf } from "../../src/game/score";
import { dailyGet, randomPost, statsGet } from "../../src/server/api";
import type { ApiDeps } from "../../src/server/api";
import { loadCatalogue, loadEra, spanFor } from "../../src/server/catalogue";
import type { Db } from "../../src/server/db/client";
import { eraDaily, player, puzzle, result } from "../../src/server/db/schema";
import { ApiError } from "../../src/server/errors";
import { PLAYER_COOKIE } from "../../src/server/player";
import { createLimiter } from "../../src/server/ratelimit";
import { getDaily, getMap, getNames, guess, newRandom } from "../../src/server/rounds";
import type { PuzzleView, RoundDeps } from "../../src/server/rounds";
import { getStats } from "../../src/server/stats";
import { ERA_VIEW_OFFSET, heldCentre } from "../../src/server/era-view";
import { cookieJar } from "../cookie-jar";
import { viaRailway } from "../forwarded-for";
import { ANSWER_WORDS, MAP_ID_ANYWHERE } from "../leaks";
import { seeded } from "../seeded";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);

const FIXTURE = fileURLToPath(new URL("../fixtures/data", import.meta.url));
const catalogue = loadCatalogue(FIXTURE);
const ancient = loadEra("classical-ancient", FIXTURE)!;
const NOW = new Date("2027-01-10T12:00:00Z");
const EPOCH = "2027-01-01";
const TODAY = "2027-01-10";
const SECRET = "test-secret-for-the-older-era-db-tests!!";
const SITE = "http://localhost:3000";

function deps(db: Db, extra: Partial<RoundDeps> = {}): RoundDeps {
  return { db, catalogue, dataDir: FIXTURE, now: () => NOW, epoch: EPOCH, rng: seeded(1), ...extra };
}

async function newPlayer(db: Db): Promise<string> {
  const [row] = await db.insert(player).values({}).returning({ id: player.id });
  return row.id;
}

async function codeOf(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return "no error";
  } catch (e) {
    if (e instanceof ApiError) return e.code;
    throw e;
  }
}

/** The puzzle row behind a view, which the page never sees. */
async function rowOf(db: Db, view: PuzzleView) {
  const [row] = await db.select().from(puzzle).where(eq(puzzle.id, view.puzzleId));
  return row;
}

describe("an older era's daily", () => {
  test("comes from the era's own schedule, numbered as the modern day, and holds nothing of the answer", async () => {
    await withDb(async (db) => {
      const view = await getDaily(await newPlayer(db), TODAY, deps(db), "classical-ancient");
      expect(view).toEqual({
        puzzleId: expect.any(String),
        kind: "daily",
        era: "classical-ancient",
        number: 10,
        range: { min: -60, max: 59 },
        eras: [
          { era: "modern", min: 1945, max: 1960 },
          { era: "classical-ancient", min: -60, max: 59 },
          { era: "medieval", min: 500, max: 529 },
        ],
        view: { lon: expect.any(Number), lat: expect.any(Number) },
        result: null,
      });
      expect(JSON.stringify(view)).not.toMatch(ANSWER_WORDS);
      expect(JSON.stringify(view)).not.toMatch(MAP_ID_ANYWHERE);
      const row = await rowOf(db, view);
      expect(row).toMatchObject({ kind: "daily", era: "classical-ancient", eraDay: 10, dailyNumber: null, playerId: null });
      const [day] = await db
        .select()
        .from(eraDaily)
        .where(and(eq(eraDaily.era, "classical-ancient"), eq(eraDaily.number, 10)));
      expect(row).toMatchObject({ mapId: day.mapId, year: day.year });
      expect(spanFor(ancient, row.mapId, row.year)).toBeDefined();
    });
  });

  test("is the same for everyone, and is not the modern daily or another era's of the same day", async () => {
    await withDb(async (db) => {
      const players = await Promise.all(Array.from({ length: 6 }, () => newPlayer(db)));
      const views = await Promise.all(players.map((p) => getDaily(p, TODAY, deps(db), "classical-ancient")));
      expect(new Set(views.map((v) => v.puzzleId)).size).toBe(1);
      const modern = await getDaily(players[0], TODAY, deps(db));
      const medieval = await getDaily(players[0], TODAY, deps(db), "medieval");
      expect(new Set([views[0].puzzleId, modern.puzzleId, medieval.puzzleId]).size).toBe(3);
      expect([modern.number, medieval.number]).toEqual([10, 10]);
      expect(await db.select().from(puzzle).where(eq(puzzle.kind, "daily"))).toHaveLength(3);
    });
  });

  test("an era the data does not hold is not_found, and stores nothing", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      expect(await codeOf(() => getDaily(me, TODAY, deps(db), "early-modern"))).toBe("not_found");
      expect(await codeOf(() => newRandom(me, deps(db), "early-modern"))).toBe("not_found");
      expect(await db.select().from(puzzle)).toEqual([]);
    });
  });

  test("its map and names are the era's own files", async () => {
    await withDb(async (db) => {
      const view = await getDaily(await newPlayer(db), TODAY, deps(db), "classical-ancient");
      const row = await rowOf(db, view);
      const folder = join(FIXTURE, "eras", "classical-ancient", "maps");
      expect((await getMap(view.puzzleId, deps(db))).equals(readFileSync(join(folder, `${row.mapId}.play.json`)))).toBe(true);
      const names = JSON.parse(readFileSync(join(folder, `${row.mapId}.reveal.json`), "utf8"));
      expect(await getNames(view.puzzleId, deps(db))).toEqual(names);
    });
  });

  test("is retired when the data no longer holds its era", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const view = await getDaily(me, TODAY, deps(db), "medieval");
      const gone = deps(db, { eras: { medieval: null } });
      expect(await codeOf(() => getMap(view.puzzleId, gone))).toBe("puzzle_retired");
      expect(await codeOf(() => getNames(view.puzzleId, gone))).toBe("puzzle_retired");
      // A guess is checked first against the ranges of the eras the data holds, before any puzzle is read, so a year
      // of the era that went is refused as no year of the game.
      expect(await codeOf(() => guess(me, view.puzzleId, 505, 1000, TODAY, gone))).toBe("bad_request");
    });
  });
});

describe("an older era's starting view", () => {
  /** True when `view` is within the offset of the middle of the largest polity on the puzzle's map. */
  async function facesItsLargestPolity(db: Db, view: PuzzleView): Promise<boolean> {
    const play = JSON.parse((await getMap(view.puzzleId, deps(db))).toString("utf8"));
    const centre = heldCentre(play)!;
    const dLon = Math.abs(((view.view.lon - centre.lon + 540) % 360) - 180);
    const lat = Math.min(60, Math.max(-50, centre.lat));
    return dLon <= ERA_VIEW_OFFSET.lon + 0.01 && Math.abs(view.view.lat - lat) <= ERA_VIEW_OFFSET.lat + 0.01;
  }

  test("every scheduled day and every random puzzle faces the largest polity of its map", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const daily = await getDaily(me, TODAY, deps(db), "classical-ancient");
      expect(await facesItsLargestPolity(db, daily)).toBe(true);
      for (let i = 0; i < 8; i++) {
        const random = await newRandom(me, deps(db, { rng: seeded(100 + i) }), i % 2 ? "medieval" : "classical-ancient");
        expect(await facesItsLargestPolity(db, random), `random ${i}`).toBe(true);
      }
      // every stored day of the ancient schedule, not only today's
      const days = await db.select().from(eraDaily).where(eq(eraDaily.era, "classical-ancient"));
      expect(days.length).toBeGreaterThan(1);
      for (const day of days) {
        const play = JSON.parse(readFileSync(join(FIXTURE, "eras", "classical-ancient", "maps", `${day.mapId}.play.json`), "utf8"));
        const centre = heldCentre(play)!;
        expect(Math.abs(((day.viewLon - centre.lon + 540) % 360) - 180), `day ${day.number}`).toBeLessThanOrEqual(ERA_VIEW_OFFSET.lon + 0.01);
      }
    });
  });
});

describe("a guess in an older era", () => {
  /** A random puzzle on the ancient span from 4 BC to AD 3, made directly so the test knows its answer. */
  async function acrossYearZero(db: Db, owner: string): Promise<string> {
    const [row] = await db
      .insert(puzzle)
      .values({ kind: "random", era: "classical-ancient", mapId: "ma00000000007", year: -1, viewLon: 0, viewLat: 0, playerId: owner })
      .returning({ id: puzzle.id });
    return row.id;
  }

  test("counts across 1 BC and AD 1 without a year 0, and scores at the era's pace", async () => {
    await withDb(async (db) => {
      const cases: Array<[number, number]> = [[-1, 0], [3, 0], [-5, 1], [4, 1], [-60, 56], [59, 56]];
      for (const [year, distance] of cases) {
        const me = await newPlayer(db);
        const id = await acrossYearZero(db, me);
        const scored = await guess(me, id, year, 1000, TODAY, deps(db));
        expect(scored, `a guess of ${year}`).toEqual({
          guess: year,
          distance,
          score: scoreOf(distance, { min: -60, max: 59 }, "classical-ancient"),
          span: { startYear: -4, endYear: 3 },
          clues: ["Fixture realm 7"],
        });
      }
      // 56 years off at the ancient pace of 228 years: 100 * e^(-56/228)
      expect(scoreOf(56, { min: -60, max: 59 }, "classical-ancient")).toBe(78);
    });
  });

  test("a year outside the puzzle's own era, or year 0, is bad_request and stores nothing", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const id = await acrossYearZero(db, me);
      // 1950 is a modern year, in another era the data holds; 0 is no year; -61 is in no era
      for (const year of [1950, 0, -61, 60]) expect(await codeOf(() => guess(me, id, year, 1000, TODAY, deps(db))), String(year)).toBe("bad_request");
      // and a modern puzzle takes no ancient year
      const modern = await newRandom(me, deps(db));
      expect(await codeOf(() => guess(me, modern.puzzleId, -10, 1000, TODAY, deps(db)))).toBe("bad_request");
      expect(await db.select().from(result)).toEqual([]);
    });
  });

  test("an older era's daily takes a guess only on its own day", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const view = await getDaily(me, TODAY, deps(db), "medieval");
      expect(await codeOf(() => guess(me, view.puzzleId, 505, 1000, "2027-01-09", deps(db)))).toBe("bad_date");
      const scored = await guess(me, view.puzzleId, 505, 1000, TODAY, deps(db));
      expect(scored.guess).toBe(505);
      // the daily now opens on its result
      expect((await getDaily(me, TODAY, deps(db), "medieval")).result).toEqual(scored);
    });
  });
});

describe("stats per era", () => {
  test("each era counts only its own rounds, and the modern stats are as before", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      for (const day of ["2027-01-09", TODAY]) {
        const at = new Date(`${day}T12:00:00Z`);
        const view = await getDaily(me, day, deps(db, { now: () => at }), "medieval");
        await guess(me, view.puzzleId, 529, 1000, day, deps(db, { now: () => at }));
      }
      const random = await newRandom(me, deps(db), "classical-ancient");
      await guess(me, random.puzzleId, -10, 1000, TODAY, deps(db));

      const medieval = await getStats(me, TODAY, deps(db), "medieval");
      expect(medieval.daily).toMatchObject({ played: 2, current: 2, best: 2 });
      expect(medieval.daily.days.map((d) => d.date)).toEqual(["2027-01-09", TODAY]);
      expect(medieval.random.played).toBe(0);
      const old = await getStats(me, TODAY, deps(db), "classical-ancient");
      expect(old.daily.played).toBe(0);
      expect(old.random.played).toBe(1);
      const modern = await getStats(me, TODAY, deps(db));
      expect(modern.daily.played).toBe(0);
      expect(modern.random.played).toBe(0);
    });
  });
});

describe("the API", () => {
  function setup(db: Db) {
    const base: ApiDeps = { ...deps(db), secret: SECRET, limiter: createLimiter() };
    let cookie: string | undefined;
    return async (run: (d: ApiDeps) => Promise<Response>): Promise<Response> => {
      const { jar, set } = cookieJar(cookie ? { [PLAYER_COOKIE]: cookie } : {});
      const answer = await run({ ...base, cookies: jar });
      if (set.length > 0) cookie = set[set.length - 1].value;
      return answer;
    };
  }
  const get = (path: string) => new Request(`${SITE}${path}`, { headers: { host: "localhost:3000", "x-forwarded-for": viaRailway("203.0.113.20") } });
  const post = (body: string) =>
    new Request(`${SITE}/api/random`, {
      method: "POST",
      headers: { host: "localhost:3000", "x-forwarded-for": viaRailway("203.0.113.20"), "content-type": "application/json", origin: SITE },
      body,
    });

  test("the daily and random puzzles take an era; none is the modern one", async () => {
    await withDb(async (db) => {
      const as = setup(db);
      const old: PuzzleView = await (await as((d) => dailyGet(get(`/api/daily?date=${TODAY}&era=classical-ancient`), d))).json();
      expect([old.era, old.number, old.range]).toEqual(["classical-ancient", 10, { min: -60, max: 59 }]);
      const modern: PuzzleView = await (await as((d) => dailyGet(get(`/api/daily?date=${TODAY}`), d))).json();
      expect(modern.era).toBe("modern");
      const random: PuzzleView = await (await as((d) => randomPost(post('{"era":"medieval"}'), d))).json();
      expect([random.era, random.kind, random.range]).toEqual(["medieval", "random", { min: 500, max: 529 }]);
      const plain: PuzzleView = await (await as((d) => randomPost(post("{}"), d))).json();
      expect(plain.era).toBe("modern");
    });
  });

  test("an era that is not one, or given twice, is bad_request; one the data lacks is not_found; neither makes a player", async () => {
    await withDb(async (db) => {
      const as = setup(db);
      const cases: Array<[() => Request, (r: Request, d: ApiDeps) => Promise<Response>, number, string]> = [
        [() => get(`/api/daily?date=${TODAY}&era=renaissance`), dailyGet, 400, "bad_request"],
        [() => get(`/api/daily?date=${TODAY}&era=medieval&era=medieval`), dailyGet, 400, "bad_request"],
        [() => get(`/api/stats?date=${TODAY}&era=Modern`), statsGet, 400, "bad_request"],
        [() => post('{"era":"renaissance"}'), randomPost, 400, "bad_request"],
        [() => post('{"era":"medieval","year":1}'), randomPost, 400, "bad_request"],
        [() => post('{"era":null}'), randomPost, 400, "bad_request"],
      ];
      for (const [request, handler, status, code] of cases) {
        const answer = await as((d) => handler(request(), d));
        expect(answer.status, request().url).toBe(status);
        expect((await answer.json()).code).toBe(code);
      }
      const lacking = await as((d) => dailyGet(get(`/api/daily?date=${TODAY}&era=early-modern`), d));
      expect([lacking.status, (await lacking.json()).code]).toEqual([404, "not_found"]);
      const lackingRandom = await as((d) => randomPost(post('{"era":"early-modern"}'), d));
      expect([lackingRandom.status, (await lackingRandom.json()).code]).toEqual([404, "not_found"]);
      // checked after every refused request: none of them made a player
      expect(await db.select().from(player)).toEqual([]);
    });
  });

  test("the stats take an era", async () => {
    await withDb(async (db) => {
      const as = setup(db);
      await as((d) => randomPost(post('{"era":"medieval"}'), d));
      const stats = await (await as((d) => statsGet(get(`/api/stats?date=${TODAY}&era=medieval`), d))).json();
      expect(stats.random.played).toBe(0); // made, not played
      expect(stats.daily.played).toBe(0);
    });
  });
});
