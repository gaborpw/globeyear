// All eras random sets (Peter, 16 December 2026: docs/all-eras-daily.md, section 7; random-set.ts, rounds.ts,
// stats.ts and api.ts), each test in a database of its own, on the fixture's data: the modern era (3 maps, 1945 to
// 1960), the ancient one (12 maps, 60 BC to AD 59) and the medieval one (3 maps, 500 to 529). The draw itself is
// allErasDay's, tested in all-eras-day.test.ts; these check what a set adds: five rounds of mixed eras, each answered
// with its era and range, played in order, a set of its own beside each era's, and counted in the All eras stats only.
// Needs Postgres: `docker compose up -d --wait` in site/.
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { Era } from "../../src/game/eras";
import { dayScore } from "../../src/game/score";
import { randomPost, randomSetGet, randomSetPost } from "../../src/server/api";
import type { ApiDeps } from "../../src/server/api";
import { loadCatalogue } from "../../src/server/catalogue";
import type { Db } from "../../src/server/db/client";
import { player, puzzle, randomSet } from "../../src/server/db/schema";
import { ApiError } from "../../src/server/errors";
import { createLimiter } from "../../src/server/ratelimit";
import { getRandomSet, newRandomSet } from "../../src/server/random-set";
import type { SetState, SetView } from "../../src/server/random-set";
import { guess } from "../../src/server/rounds";
import type { DayRound, RoundDeps } from "../../src/server/rounds";
import { getStats } from "../../src/server/stats";
import { cookieJar } from "../cookie-jar";
import { viaRailway } from "../forwarded-for";
import { seeded } from "../seeded";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);
afterEach(() => {
  vi.restoreAllMocks();
});

const FIXTURE = fileURLToPath(new URL("../fixtures/data", import.meta.url));
const catalogue = loadCatalogue(FIXTURE);

/** The server's clock: noon UTC on 10 January 2027, day 10 of a schedule that starts on 1 January; sets from day 9. */
const NOW = new Date("2027-01-10T12:00:00Z");
const EPOCH = "2027-01-01";
const TODAY = "2027-01-10";
const SECRET = "test-secret-for-the-all-eras-set-tests!!";
const SITE = "http://localhost:3000";

/** The fixture's eras and their years. */
const RANGES: Partial<Record<Era, { min: number; max: number }>> = {
  modern: { min: 1945, max: 1960 },
  "classical-ancient": { min: -60, max: 59 },
  medieval: { min: 500, max: 529 },
};

function deps(db: Db, extra: Partial<RoundDeps> = {}): RoundDeps {
  return { db, catalogue, dataDir: FIXTURE, now: () => NOW, epoch: EPOCH, rng: seeded(1), fiveMapFrom: 9, ...extra };
}

async function newPlayer(db: Db): Promise<string> {
  const [row] = await db.insert(player).values({}).returning({ id: player.id });
  return row.id;
}

/** A year inside a round's own era: its first year, or AD 1 when that would be year 0. */
const yearIn = (round: DayRound) => round.range!.min || 1;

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

/** Plays a set's rounds from `next` on, each with a year in its own era; the scores, in order. */
async function playOut(db: Db, me: string, next: DayRound | null): Promise<number[]> {
  const scores: number[] = [];
  while (next !== null) {
    const answer = await guess(me, next.puzzleId, yearIn(next), 1000, TODAY, deps(db));
    scores.push(answer.score);
    next = answer.next ?? null;
    // every next round of an All eras set names its own era and range
    if (next !== null) expect(next.range).toEqual(RANGES[next.era!]);
  }
  return scores;
}

describe("an All eras set", () => {
  test("five rounds of the held eras, at most two of one, each answered with its own era and range", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const set = await newRandomSet(me, deps(db), "all");
      expect(set.era).toBe("all");
      expect(set.range).toEqual({ min: -60, max: 1960 });
      expect(set.played).toEqual([]);
      expect(set.next.round).toBe(1);
      expect(set.next.range).toEqual(RANGES[set.next.era!]);

      const [made] = await db.select().from(randomSet).where(eq(randomSet.playerId, me));
      expect(made.era).toBe("all");
      const rows = await db.select().from(puzzle).where(eq(puzzle.setId, made.id));
      expect(rows.map((r) => r.roundNo).sort()).toEqual([1, 2, 3, 4, 5]);
      expect(rows.every((r) => r.kind === "random" && r.playerId === me)).toBe(true);
      const perEra = new Map<string, number>();
      for (const r of rows) perEra.set(r.era, (perEra.get(r.era) ?? 0) + 1);
      expect([...perEra.keys()].every((e) => e in RANGES)).toBe(true);
      expect(Math.max(...perEra.values())).toBeLessThanOrEqual(2);
      // no map twice: a world that comes back is one map
      expect(new Set(rows.map((r) => r.mapId)).size).toBe(5);
      // each round's year is in its own era
      for (const r of rows) {
        const range = RANGES[r.era]!;
        expect(r.year).toBeGreaterThanOrEqual(range.min);
        expect(r.year).toBeLessThanOrEqual(range.max);
      }
    });
  });

  test("played through in order, it resumes with each round's era, and counts once in the All eras stats only", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const set = await newRandomSet(me, deps(db), "all");
      const first = await guess(me, set.next.puzzleId, yearIn(set.next), 1000, TODAY, deps(db));
      // a guess outside the round's own era is refused, as on the All eras daily
      const second = first.next!;
      const elsewhere = second.era === "modern" ? 500 : 1950;
      expect(await codeOf(() => guess(me, second.puzzleId, elsewhere, 1000, TODAY, deps(db)))).toBe("bad_request");

      const resumed = (await getRandomSet(me, deps(db), "all")).set!;
      expect(resumed.era).toBe("all");
      expect(resumed.played).toHaveLength(1);
      expect(resumed.played[0].era).toBe(set.next.era);
      expect(resumed.played[0].range).toEqual(RANGES[set.next.era!]);
      expect(resumed.next).toEqual(second);

      const scores = [first.score, ...(await playOut(db, me, second))];
      expect(await getRandomSet(me, deps(db), "all")).toEqual({ maps: 5, set: null });
      const all = await getStats(me, TODAY, deps(db), "all");
      expect(all.random).toEqual({ played: 1, average: dayScore(scores) });
      // none of its rounds counts in an era's own random line, whatever their maps' eras
      for (const era of Object.keys(RANGES) as Era[]) expect((await getStats(me, TODAY, deps(db), era)).random).toEqual({ played: 0, average: null });
    });
  });

  test("a set of its own: an era's set does not replace it, nor it an era's", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const all = await newRandomSet(me, deps(db), "all");
      const modern = await newRandomSet(me, deps(db), "modern");
      // both still open, each resumed under its own era
      expect((await getRandomSet(me, deps(db), "all")).set?.next).toEqual(all.next);
      expect((await getRandomSet(me, deps(db), "modern")).set?.next).toEqual(modern.next);
      expect(await codeOf(() => guess(me, all.next.puzzleId, yearIn(all.next), 1000, TODAY, deps(db)))).toBe("no error");
      expect(await codeOf(() => guess(me, modern.next.puzzleId, 1950, 1000, TODAY, deps(db)))).toBe("no error");
      // an era's set answers no era on its rounds, as before
      expect(modern.next.era).toBeUndefined();

      // a newer All eras set replaces the open one: its rounds take no more guesses
      const again = await newRandomSet(me, deps(db), "all");
      // round 2 of the old set, its next round: refused for the set, not for its order
      const old = await db.select().from(puzzle).where(eq(puzzle.setId, (await setIdOf(db, all.next.puzzleId))!));
      const round2 = old.find((r) => r.roundNo === 2)!;
      const range = RANGES[round2.era]!;
      expect(await codeOf(() => guess(me, round2.id, range.min || 1, 1000, TODAY, deps(db)))).toBe("not_found");
      expect((await getRandomSet(me, deps(db), "all")).set?.next).toEqual(again.next);
    });
  });

  test("with fewer than two eras there is none", async () => {
    await withDb(async (db) => {
      const me = await newPlayer(db);
      const one = deps(db, { eras: { "classical-ancient": null, medieval: null } });
      expect(await codeOf(() => newRandomSet(me, one, "all"))).toBe("not_found");
      expect(await codeOf(() => getRandomSet(me, one, "all"))).toBe("not_found");
    });
  });
});

/** The set a round belongs to. */
async function setIdOf(db: Db, puzzleId: string): Promise<string | null> {
  const [row] = await db.select({ setId: puzzle.setId }).from(puzzle).where(eq(puzzle.id, puzzleId));
  return row?.setId ?? null;
}

describe("POST and GET /api/random/set with era all", () => {
  const get = (path: string) => new Request(`${SITE}${path}`, { headers: { host: "localhost:3000", "x-forwarded-for": viaRailway("203.0.113.10") } });
  const post = (url: string, body: string) =>
    new Request(`${SITE}${url}`, {
      method: "POST",
      body,
      headers: { host: "localhost:3000", "x-forwarded-for": viaRailway("203.0.113.10"), "content-type": "application/json", origin: SITE },
    });
  const base = (db: Db, extra: Partial<ApiDeps> = {}): ApiDeps => ({ ...deps(db), secret: SECRET, limiter: createLimiter(), cookies: cookieJar().jar, ...extra });

  test("POST makes an All eras set and GET resumes it; a single random round takes no era all", async () => {
    await withDb(async (db) => {
      const { jar, set: cookies } = cookieJar();
      const made = await randomSetPost(post("/api/random/set", `{"era":"all"}`), base(db, { cookies: jar }));
      expect(made.status).toBe(200);
      const set = (await made.json()) as SetView;
      expect(set.era).toBe("all");
      const back = cookieJar(Object.fromEntries(cookies.map((c) => [c.name, c.value])));
      const resumed = (await (await randomSetGet(get("/api/random/set?era=all"), base(db, { cookies: back.jar }))).json()) as SetState;
      expect(resumed).toEqual({ maps: 5, set });

      const single = await randomPost(post("/api/random", `{"era":"all"}`), base(db));
      expect(single.status).toBe(400);
    });
  });

  test("with fewer than two eras, not_found before any player is made", async () => {
    await withDb(async (db) => {
      const one = { eras: { "classical-ancient": null, medieval: null } } as Partial<ApiDeps>;
      for (const answer of [randomSetPost(post("/api/random/set", `{"era":"all"}`), base(db, one)), randomSetGet(get("/api/random/set?era=all"), base(db, one))]) {
        const r = await answer;
        expect(r.status).toBe(404);
        expect((await r.json()).code).toBe("not_found");
      }
      expect(await db.select().from(player)).toHaveLength(0);
    });
  });
});
