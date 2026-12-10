// The game API's handlers (src/server/api.ts), the code each route file in src/app/api/ hands its request to, called
// here with real Request objects against Postgres and the fixture catalogue in test/fixtures/data/ (1945 to 1960).
// Needs Postgres: `docker compose up -d --wait` in site/.
//
// Each call gets a stand-in for Next.js's cookie store (test/cookie-jar.ts) holding the cookie a browser would send,
// and the cookie it sets is kept for the next call, as a browser keeps it; a browser with cookies blocked sends none.
// What this leaves out of the real request path (Next.js's own cookie store and Set-Cookie header, the params
// Promise, the Node.js HTTP server, the headers Next.js adds) is covered by e2e/api.spec.ts against `next start`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { dailyGet, guessPost, mapGet, namesGet, randomPost, spreadGet } from "../../src/server/api";
import type { ApiDeps } from "../../src/server/api";
import { loadCatalogue } from "../../src/server/catalogue";
import type { Db } from "../../src/server/db/client";
import { account, allErasRound, player, puzzle, result, session } from "../../src/server/db/schema";
import { MAX_BODY_BYTES } from "../../src/server/http";
import { PLAYER_COOKIE } from "../../src/server/player";
import { createLimiter } from "../../src/server/ratelimit";
import { SESSION_COOKIE, createSession, sessionId } from "../../src/server/session";
import type { PuzzleView, RoundResult } from "../../src/server/rounds";
import { cookieJar } from "../cookie-jar";
import { viaRailway } from "../forwarded-for";
import { ANSWER_WORDS, MAP_ID_ANYWHERE, headerText, yearsIn } from "../leaks";
import { seeded } from "../seeded";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);

afterEach(() => {
  vi.restoreAllMocks();
});

const FIXTURE = fileURLToPath(new URL("../fixtures/data", import.meta.url));
const catalogue = loadCatalogue(FIXTURE);
const NOW = new Date("2027-01-10T12:00:00Z");
const TODAY = "2027-01-10";
// A test secret, made up for these tests: 40 characters.
const SECRET = "test-secret-for-the-game-api-db-tests!!!";
const SITE = "http://localhost:3000";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A browser: the player cookie it holds, or none, and whether it sends it (cookies blocked: it never keeps one). */
type Browser = { cookie?: string; blocked?: boolean; ip?: string };

function setup(db: Db, extra: Partial<ApiDeps> = {}) {
  const base: ApiDeps = {
    db,
    catalogue,
    dataDir: FIXTURE,
    now: () => NOW,
    epoch: "2027-01-01",
    rng: seeded(1),
    secret: SECRET,
    limiter: createLimiter(),
    ...extra,
  };
  /** Runs one handler as `browser`, then keeps the cookie it set, as a browser that accepts cookies would. */
  async function as(browser: Browser, run: (deps: ApiDeps) => Promise<Response>): Promise<Response> {
    const { jar, set } = cookieJar(browser.cookie && !browser.blocked ? { [PLAYER_COOKIE]: browser.cookie } : {});
    const answer = await run({ ...base, cookies: jar });
    if (!browser.blocked && set.length > 0) browser.cookie = set[set.length - 1].value;
    lastSet = set.map((s) => s.name);
    return answer;
  }
  let lastSet: string[] = [];
  return { as, setCookies: () => lastSet, base };
}

function headersFor(browser: Browser, extra: Record<string, string> = {}): Record<string, string> {
  return { host: "localhost:3000", "x-forwarded-for": viaRailway(browser.ip ?? "203.0.113.10"), ...extra };
}

function get(browser: Browser, path: string, extra: Record<string, string> = {}): Request {
  return new Request(`${SITE}${path}`, { headers: headersFor(browser, extra) });
}

function post(browser: Browser, path: string, body: unknown, extra: Record<string, string> = {}): Request {
  const text = typeof body === "string" || body instanceof ReadableStream || body === null ? body : JSON.stringify(body);
  return new Request(`${SITE}${path}`, {
    method: "POST",
    headers: headersFor(browser, { "content-type": "application/json", origin: SITE, ...extra }),
    body: text,
    duplex: "half",
  } as RequestInit);
}

async function counts(db: Db): Promise<{ players: number; puzzles: number; results: number }> {
  const [row] = await db.execute<{ players: number; puzzles: number; results: number }>(sql`
    select (select count(*)::int from ${player}) as players, (select count(*)::int from ${puzzle}) as puzzles,
           (select count(*)::int from ${result}) as results`);
  return row;
}

async function expectError(answer: Response, status: number, code: string): Promise<void> {
  expect(answer.status, code).toBe(status);
  expect(answer.headers.get("cache-control")).toBe("private, no-store");
  const body = await answer.json();
  expect(body).toEqual({ error: expect.any(String), code, requestId: expect.stringMatching(UUID) });
  expect(body.error).toMatch(/^[A-Z].*\.$/);
}

/** A guess body for `puzzleId`, with any field changed. */
function guessBody(puzzleId: string, change: Record<string, unknown> = {}) {
  return { puzzleId, year: 1950, tookMs: 4200, localDate: TODAY, ...change };
}

describe("before the guess", () => {
  test("the daily, map and names answers hold no year, span, clue or map id, in a body, a header or an address", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      const dailyRequest = get(me, `/api/daily?date=${TODAY}`);
      const dailyAnswer = await as(me, (d) => dailyGet(dailyRequest, d));
      expect(dailyAnswer.status).toBe(200);
      const view: PuzzleView = await dailyAnswer.json();
      expect(view.result).toBeNull();
      expect(Object.keys(view).sort()).toEqual(["era", "eras", "kind", "number", "puzzleId", "range", "result", "view"]);
      expect(view.range).toEqual({ min: 1945, max: 1960 });
      const text = JSON.stringify(view);
      expect(text).not.toMatch(ANSWER_WORDS);
      expect(text).not.toMatch(MAP_ID_ANYWHERE);
      // JSON.stringify leaves out a key whose value is undefined.
      expect(yearsIn(JSON.stringify({ ...view, range: undefined, eras: undefined }), 1945, 1960)).toEqual([]);

      const mapRequest = get(me, `/api/puzzle/${view.puzzleId}/map`);
      const namesRequest = get(me, `/api/puzzle/${view.puzzleId}/names`);
      const mapAnswer = await as(me, (d) => mapGet(mapRequest, view.puzzleId, d));
      const namesAnswer = await as(me, (d) => namesGet(namesRequest, view.puzzleId, d));
      expect([mapAnswer.status, namesAnswer.status]).toEqual([200, 200]);
      const names = await namesAnswer.json();
      expect(JSON.stringify(names)).not.toMatch(MAP_ID_ANYWHERE);
      for (const answer of [dailyAnswer, mapAnswer, namesAnswer]) {
        const headers = headerText(answer.headers);
        expect(headers).not.toMatch(MAP_ID_ANYWHERE);
        expect(yearsIn(headers, 1945, 1960)).toEqual([]);
        expect(headers).not.toMatch(/span|clue|map_?id/i);
      }
      for (const request of [dailyRequest, mapRequest, namesRequest]) expect(request.url).not.toMatch(MAP_ID_ANYWHERE);
    });
  });

  test("a random puzzle's answer holds nothing of the answer either", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      const answer = await as(me, (d) => randomPost(post(me, "/api/random", null), d));
      expect(answer.status).toBe(200);
      const view: PuzzleView = await answer.json();
      expect(view).toMatchObject({ kind: "random", number: null, result: null });
      expect(Object.keys(view).sort()).toEqual(["era", "eras", "kind", "number", "puzzleId", "range", "result", "view"]);
      expect(yearsIn(JSON.stringify({ ...view, range: undefined, eras: undefined }), 1945, 1960)).toEqual([]);
      expect(JSON.stringify(view)).not.toMatch(ANSWER_WORDS);
      expect(JSON.stringify(view)).not.toMatch(MAP_ID_ANYWHERE);
      expect(headerText(answer.headers)).not.toMatch(MAP_ID_ANYWHERE);
    });
  });

  test("the map answer is the play file byte for byte; the names answer lines up with it", async () => {
    await withDb(async (db) => {
      const { as } = setup(db, { rng: () => 0 });
      const me: Browser = {};
      const view: PuzzleView = await (await as(me, (d) => randomPost(post(me, "/api/random", {}), d))).json();
      const mapAnswer = await as(me, (d) => mapGet(get(me, `/api/puzzle/${view.puzzleId}/map`), view.puzzleId, d));
      expect(mapAnswer.headers.get("content-type")).toBe("application/json");
      const bytes = Buffer.from(await mapAnswer.arrayBuffer());
      const file = readFileSync(join(FIXTURE, "maps", "m0f3a5c7e9b1d.play.json"));
      expect(Buffer.compare(bytes, file)).toBe(0);
      const shapes = JSON.parse(file.toString("utf8")).objects.w.geometries as Array<{ properties: { c: number } }>;
      const { names } = (await (await as(me, (d) => namesGet(get(me, `/api/puzzle/${view.puzzleId}/names`), view.puzzleId, d))).json()) as {
        names: Array<{ name: string | null; ruler: string | null }>;
      };
      expect(names).toHaveLength(shapes.length);
      names.forEach((n, i) => expect(n.name === null).toBe(shapes[i].properties.c === 8));
      expect(names).toEqual(JSON.parse(readFileSync(join(FIXTURE, "maps", "m0f3a5c7e9b1d.reveal.json"), "utf8")).names);
    });
  });
});

describe("every answer", () => {
  test("says Cache-Control: private, no-store, the errors too", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      const answers: Response[] = [];
      answers.push(await as(me, (d) => dailyGet(get(me, `/api/daily?date=${TODAY}`), d)));
      const view: PuzzleView = await answers[0].clone().json();
      answers.push(await as(me, (d) => randomPost(post(me, "/api/random", null), d)));
      answers.push(await as(me, (d) => mapGet(get(me, `/api/puzzle/${view.puzzleId}/map`), view.puzzleId, d)));
      answers.push(await as(me, (d) => namesGet(get(me, `/api/puzzle/${view.puzzleId}/names`), view.puzzleId, d)));
      answers.push(await as(me, (d) => guessPost(post(me, "/api/guess", guessBody(view.puzzleId)), d)));
      answers.push(await as(me, (d) => dailyGet(get(me, "/api/daily?date=2027-01-12"), d)));
      answers.push(await as(me, (d) => mapGet(get(me, `/api/puzzle/3f2504e0-4f89-41d3-9a0c-0305e82c3301/map`), "3f2504e0-4f89-41d3-9a0c-0305e82c3301", d)));
      answers.push(await as(me, (d) => guessPost(post(me, "/api/guess", "{"), d)));
      expect(answers.map((a) => a.status)).toEqual([200, 200, 200, 200, 200, 400, 404, 400]);
      for (const a of answers) expect(a.headers.get("cache-control")).toBe("private, no-store");
    });
  });

  test("an error is { error, code, requestId } with a fresh request id each time", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      const one = await as(me, (d) => mapGet(get(me, `/api/puzzle/nope/map`), "nope", d));
      const two = await as(me, (d) => mapGet(get(me, `/api/puzzle/nope/map`), "nope", d));
      const a = await one.json();
      const b = await two.json();
      expect(a).toEqual({ error: expect.any(String), code: "not_found", requestId: expect.stringMatching(UUID) });
      expect(a.requestId).not.toBe(b.requestId);
    });
  });
});

describe("a round", () => {
  test("with cookies blocked, making a random puzzle, fetching its map and names and guessing all work", async () => {
    await withDb(async (db) => {
      const { as, setCookies } = setup(db);
      const blocked: Browser = { blocked: true };
      const view: PuzzleView = await (await as(blocked, (d) => randomPost(post(blocked, "/api/random", null), d))).json();
      expect((await as(blocked, (d) => mapGet(get(blocked, `/api/puzzle/${view.puzzleId}/map`), view.puzzleId, d))).status).toBe(200);
      // Map and names need no player, so they make none and set no cookie.
      expect(setCookies()).toEqual([]);
      expect((await as(blocked, (d) => namesGet(get(blocked, `/api/puzzle/${view.puzzleId}/names`), view.puzzleId, d))).status).toBe(200);
      expect(setCookies()).toEqual([]);
      const answer = await as(blocked, (d) => guessPost(post(blocked, "/api/guess", guessBody(view.puzzleId)), d));
      expect(answer.status).toBe(200);
      const scored: RoundResult = await answer.json();
      expect(scored).toMatchObject({ guess: 1950, span: expect.any(Object), clues: expect.any(Array) });
      // Two players: the one the random puzzle was made for and the one the guess was stored under.
      expect(await counts(db)).toEqual({ players: 2, puzzles: 1, results: 1 });
      const [stored] = await db.select().from(result);
      const [made] = await db.select().from(puzzle);
      expect(stored.playerId).not.toBe(made.playerId);
    });
  });

  test("a player who keeps the cookie gets one result: a second guess with another year answers the first", async () => {
    await withDb(async (db) => {
      const { as, setCookies } = setup(db);
      const me: Browser = {};
      const view: PuzzleView = await (await as(me, (d) => dailyGet(get(me, `/api/daily?date=${TODAY}`), d))).json();
      expect(setCookies()).toEqual([PLAYER_COOKIE]);
      const first = await (await as(me, (d) => guessPost(post(me, "/api/guess", guessBody(view.puzzleId, { year: 1945 })), d))).json();
      // The cookie is set again on every visit, so its expiry slides.
      expect(setCookies()).toEqual([PLAYER_COOKIE]);
      const second = await (await as(me, (d) => guessPost(post(me, "/api/guess", guessBody(view.puzzleId, { year: 1960 })), d))).json();
      expect(second).toEqual(first);
      expect(first.guess).toBe(1945);
      expect(await counts(db)).toEqual({ players: 1, puzzles: 1, results: 1 });
      // The daily now opens on its reveal for this player.
      const again: PuzzleView = await (await as(me, (d) => dailyGet(get(me, `/api/daily?date=${TODAY}`), d))).json();
      expect(again.result).toEqual(first);
    });
  });

  test("twenty guesses at once from one player leave one row and twenty identical answers", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      const view: PuzzleView = await (await as(me, (d) => randomPost(post(me, "/api/random", null), d))).json();
      const answers = await Promise.all(
        Array.from({ length: 20 }, async (_, i) => {
          const tab: Browser = { cookie: me.cookie, ip: "203.0.113.10" };
          const answer = await as(tab, (d) => guessPost(post(tab, "/api/guess", guessBody(view.puzzleId, { year: 1945 + (i % 16) })), d));
          expect(answer.status).toBe(200);
          return answer.json();
        }),
      );
      for (const a of answers) expect(a).toEqual(answers[0]);
      expect(await counts(db)).toEqual({ players: 1, puzzles: 1, results: 1 });
    });
  });

  test("a guess on another player's random puzzle is stored as the guesser's own", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const a: Browser = {};
      const b: Browser = { ip: "198.51.100.20" };
      const view: PuzzleView = await (await as(a, (d) => randomPost(post(a, "/api/random", null), d))).json();
      await as(a, (d) => guessPost(post(a, "/api/guess", guessBody(view.puzzleId, { year: 1945 })), d));
      expect((await as(b, (d) => mapGet(get(b, `/api/puzzle/${view.puzzleId}/map`), view.puzzleId, d))).status).toBe(200);
      expect((await as(b, (d) => namesGet(get(b, `/api/puzzle/${view.puzzleId}/names`), view.puzzleId, d))).status).toBe(200);
      const theirs = await (await as(b, (d) => guessPost(post(b, "/api/guess", guessBody(view.puzzleId, { year: 1960 })), d))).json();
      expect(theirs.guess).toBe(1960);
      const rows = await db.select().from(result);
      expect(rows.map((r) => r.guessYear).sort()).toEqual([1945, 1960]);
      expect(new Set(rows.map((r) => r.playerId)).size).toBe(2);
    });
  });
});

describe("refused requests", () => {
  test("a POST from another site's page is bad_request and stores nothing, not even a player", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      const view: PuzzleView = await (await as(me, (d) => randomPost(post(me, "/api/random", null), d))).json();
      const before = await counts(db);
      for (const origin of ["https://evil.example", "null", "http://localhost:3001"]) {
        const stranger: Browser = {};
        await expectError(await as(stranger, (d) => randomPost(post(stranger, "/api/random", null, { origin }), d)), 400, "bad_request");
        await expectError(
          await as(stranger, (d) => guessPost(post(stranger, "/api/guess", guessBody(view.puzzleId), { origin }), d)),
          400,
          "bad_request",
        );
        // The player who holds a cookie is refused the same way.
        await expectError(await as(me, (d) => guessPost(post(me, "/api/guess", guessBody(view.puzzleId), { origin }), d)), 400, "bad_request");
      }
      expect(await counts(db)).toEqual(before);
    });
  });

  test("a POST that is not application/json is bad_request and stores nothing", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      const view: PuzzleView = await (await as(me, (d) => randomPost(post(me, "/api/random", null), d))).json();
      const before = await counts(db);
      const form = { "content-type": "application/x-www-form-urlencoded" };
      await expectError(await as(me, (d) => randomPost(post(me, "/api/random", "a=1", form), d)), 400, "bad_request");
      await expectError(await as(me, (d) => guessPost(post(me, "/api/guess", `puzzleId=${view.puzzleId}&year=1950`, form), d)), 400, "bad_request");
      for (const type of ["text/plain", "multipart/form-data; boundary=x"]) {
        await expectError(await as(me, (d) => guessPost(post(me, "/api/guess", guessBody(view.puzzleId), { "content-type": type }), d)), 400, "bad_request");
      }
      expect(await counts(db)).toEqual(before);
      // A charset parameter is fine.
      const ok = await as(me, (d) =>
        guessPost(post(me, "/api/guess", guessBody(view.puzzleId), { "content-type": "application/json; charset=utf-8" }), d),
      );
      expect(ok.status).toBe(200);
    });
  });

  test("a POST from the site itself behind a proxy is taken: Origin matches X-Forwarded-Host, scheme aside", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      const behindProxy = { host: "10.0.0.7:8080", "x-forwarded-host": "globeyear.example", "x-forwarded-proto": "https", origin: "https://globeyear.example" };
      const answer = await as(me, (d) => randomPost(post(me, "/api/random", null, behindProxy), d));
      expect(answer.status).toBe(200);
      // A POST with no Origin at all (not from a browser page) is taken too.
      const plain = new Request(`${SITE}/api/random`, { method: "POST", headers: { host: "localhost:3000", "content-type": "application/json" } });
      expect((await as(me, (d) => randomPost(plain, d))).status).toBe(200);
    });
  });

  test("a body over 2 KB is bad_request, read no further; a body of exactly 2 KB is read", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      const view: PuzzleView = await (await as(me, (d) => randomPost(post(me, "/api/random", null), d))).json();
      const json = JSON.stringify(guessBody(view.puzzleId));
      const over = json + " ".repeat(MAX_BODY_BYTES + 1 - json.length);
      await expectError(await as(me, (d) => guessPost(post(me, "/api/guess", over), d)), 400, "bad_request");
      // Streamed with no Content-Length, as a chunked upload: refused once past 2 KB, without reading the megabyte.
      let pulled = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (pulled >= 1_000_000) return controller.close();
          pulled += 1000;
          controller.enqueue(new Uint8Array(1000).fill(0x20));
        },
      });
      await expectError(await as(me, (d) => guessPost(post(me, "/api/guess", stream), d)), 400, "bad_request");
      expect(pulled).toBeLessThanOrEqual(5000);
      expect(await counts(db)).toMatchObject({ results: 0 });
      const exact = json + " ".repeat(MAX_BODY_BYTES - json.length);
      expect(Buffer.byteLength(exact)).toBe(2048);
      expect((await as(me, (d) => guessPost(post(me, "/api/guess", exact), d))).status).toBe(200);
    });
  });

  test("a year or tookMs that is not a whole number in range, a missing year, or an extra key is bad_request and stores nothing", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      const view: PuzzleView = await (await as(me, (d) => randomPost(post(me, "/api/random", null), d))).json();
      const noYear: Record<string, unknown> = guessBody(view.puzzleId);
      delete noYear.year;
      const bodies: unknown[] = [
        guessBody(view.puzzleId, { year: 19.5 }),
        guessBody(view.puzzleId, { year: "1960" }),
        guessBody(view.puzzleId, { year: 1e9 }),
        guessBody(view.puzzleId, { year: 1944 }),
        noYear,
        guessBody(view.puzzleId, { tookMs: 86_400_001 }),
        guessBody(view.puzzleId, { tookMs: -1 }),
        guessBody(view.puzzleId, { extra: true }),
        guessBody("not-a-uuid"),
        "not json",
        "[]",
        "",
      ];
      for (const body of bodies) {
        await expectError(await as(me, (d) => guessPost(post(me, "/api/guess", body), d)), 400, "bad_request");
      }
      // The same raw text that JSON.stringify would write as 1e9 or 19.5 is refused when sent as written.
      await expectError(await as(me, (d) => guessPost(post(me, "/api/guess", JSON.stringify(guessBody(view.puzzleId)).replace('"year":1950', '"year":1e3')), d)), 400, "bad_request");
      expect(await counts(db)).toMatchObject({ results: 0 });
      // /api/random takes no body or {} only.
      await expectError(await as(me, (d) => randomPost(post(me, "/api/random", { kind: "daily" }), d)), 400, "bad_request");
    });
  });

  test("a guess whose local date is two days off is bad_date and stores nothing", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      const view: PuzzleView = await (await as(me, (d) => randomPost(post(me, "/api/random", null), d))).json();
      for (const localDate of ["2027-01-12", "2027-01-08", "2027-02-30"]) {
        await expectError(await as(me, (d) => guessPost(post(me, "/api/guess", guessBody(view.puzzleId, { localDate })), d)), 400, "bad_date");
      }
      expect(await counts(db)).toMatchObject({ results: 0 });
      expect((await as(me, (d) => guessPost(post(me, "/api/guess", guessBody(view.puzzleId, { localDate: "2027-01-09" })), d))).status).toBe(200);
      const [stored] = await db.select().from(result);
      expect(stored.localDate).toBe("2027-01-09");
    });
  });

  test("a daily date two days off, missing, given twice or not a date is bad_date, and makes no player", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      for (const query of ["?date=2027-01-12", "?date=2027-01-08", "", "?date=", `?date=${TODAY}&date=${TODAY}`, "?date=10-01-2027"]) {
        const me: Browser = {};
        await expectError(await as(me, (d) => dailyGet(get(me, `/api/daily${query}`), d)), 400, "bad_date");
      }
      expect(await counts(db)).toEqual({ players: 0, puzzles: 0, results: 0 });
      const me: Browser = {};
      for (const date of ["2027-01-09", "2027-01-11"]) {
        expect((await as(me, (d) => dailyGet(get(me, `/api/daily?date=${date}`), d))).status).toBe(200);
      }
    });
  });

  test("an unknown or malformed puzzle id is not_found; a retired puzzle is puzzle_retired", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      for (const id of ["3f2504e0-4f89-41d3-9a0c-0305e82c3301", "nope", "m0f3a5c7e9b1d"]) {
        await expectError(await as(me, (d) => mapGet(get(me, `/api/puzzle/${id}/map`), id, d)), 404, "not_found");
        await expectError(await as(me, (d) => namesGet(get(me, `/api/puzzle/${id}/names`), id, d)), 404, "not_found");
      }
      await expectError(
        await as(me, (d) => guessPost(post(me, "/api/guess", guessBody("3f2504e0-4f89-41d3-9a0c-0305e82c3301")), d)),
        404,
        "not_found",
      );
      // A random puzzle on a map the catalogue no longer has.
      const [owner] = await db.insert(player).values({}).returning({ id: player.id });
      const [gone] = await db
        .insert(puzzle)
        .values({ kind: "random", mapId: "m0000000000aa", year: 1950, viewLon: 0, viewLat: 0, playerId: owner.id })
        .returning({ id: puzzle.id });
      for (const answer of [
        await as(me, (d) => mapGet(get(me, `/api/puzzle/${gone.id}/map`), gone.id, d)),
        await as(me, (d) => namesGet(get(me, `/api/puzzle/${gone.id}/names`), gone.id, d)),
        await as(me, (d) => guessPost(post(me, "/api/guess", guessBody(gone.id)), d)),
      ]) {
        await expectError(answer.clone(), 410, "puzzle_retired");
        expect((await answer.json()).error).toBe("This puzzle was retired.");
      }
      expect(await counts(db)).toMatchObject({ results: 0 });
    });
  });

  // docs/all-eras-daily.md, section 3, "Who may load a round's map and names, at every version": this code serves only
  // the kinds it knows (SERVED_KINDS in rounds.ts), so a round of the All eras daily, whose rule comes with the next
  // pull request, is not_found to everyone, though its map is in the data and its day is today.
  test("a puzzle of a kind this code does not serve (an All eras round) is not_found for its map, names, guess and spread, to everyone", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      // today's daily: its map is in the data and served
      const daily: PuzzleView = await (await as(me, (d) => dailyGet(get(me, `/api/daily?date=${TODAY}`), d))).json();
      expect((await as(me, (d) => mapGet(get(me, `/api/puzzle/${daily.puzzleId}/map`), daily.puzzleId, d))).status).toBe(200);
      const [{ mapId, year }] = await db.select({ mapId: puzzle.mapId, year: puzzle.year }).from(puzzle).where(eq(puzzle.id, daily.puzzleId));
      // an All eras round of today (day 10) on the same map
      await db.insert(allErasRound).values({ number: 10, roundNo: 1, era: "modern", mapId, year, viewLon: 0, viewLat: 0 });
      const [round] = await db
        .insert(puzzle)
        .values({ kind: "all_eras_round", era: "modern", mapId, year, viewLon: 0, viewLat: 0, allErasDay: 10, roundNo: 1 })
        .returning({ id: puzzle.id });
      const before = await counts(db);
      // a browser with its cookie (a player of the day), and one with none
      for (const who of [me, {} as Browser, { blocked: true } as Browser]) {
        await expectError(await as(who, (d) => mapGet(get(who, `/api/puzzle/${round.id}/map`), round.id, d)), 404, "not_found");
        await expectError(await as(who, (d) => namesGet(get(who, `/api/puzzle/${round.id}/names`), round.id, d)), 404, "not_found");
        await expectError(await as(who, (d) => guessPost(post(who, "/api/guess", guessBody(round.id, { year })), d)), 404, "not_found");
        await expectError(await as(who, (d) => spreadGet(get(who, `/api/puzzle/${round.id}/spread`), round.id, d)), 404, "not_found");
      }
      // no result was stored on it
      expect((await counts(db)).results).toBe(before.results);
      // and the kinds it serves are served as before: the daily's names, and its guess
      expect((await as(me, (d) => namesGet(get(me, `/api/puzzle/${daily.puzzleId}/names`), daily.puzzleId, d))).status).toBe(200);
      expect((await as(me, (d) => guessPost(post(me, "/api/guess", guessBody(daily.puzzleId, { year })), d))).status).toBe(200);
    });
  });
});

// Per address (network) the limits are five times a player's (Peter, 10 December 2026), so a classroom on one network
// can play together; per player they are as before. The tests that spend an address's whole budget make hundreds of
// requests, so they get 30 seconds, for slower machines: here each takes under a second.
const SLOW = 30_000;

/** `n` browsers that keep their cookies, all on one network: a class. */
const classOf = (n: number): Browser[] => Array.from({ length: n }, () => ({}));

describe("rate limits", () => {
  test("guesses: 150 a minute from one address, so a class of 30 can each make a five-map day's five; the 151st is too_many, whatever the client puts on the left of X-Forwarded-For", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      const view: PuzzleView = await (await as(me, (d) => randomPost(post(me, "/api/random", null), d))).json();
      const pupils = classOf(30);
      let sent = 0;
      for (const pupil of pupils) {
        for (let i = 0; i < 5; i++) {
          // From the same address as the platform's proxy saw it, whatever the client put on the left.
          const spoofed = { "x-forwarded-for": viaRailway(`10.0.${sent}.1, 203.0.113.10`) };
          const answer = await as(pupil, (d) => guessPost(post(pupil, "/api/guess", guessBody(view.puzzleId), spoofed), d));
          expect(answer.status, `guess ${sent + 1}`).toBe(200);
          sent += 1;
        }
      }
      // Five times the 30 one address used to be allowed.
      expect(sent).toBe(150);
      const before = await counts(db);
      const tab: Browser = { blocked: true };
      await expectError(await as(tab, (d) => guessPost(post(tab, "/api/guess", guessBody(view.puzzleId)), d)), 429, "too_many");
      // Refused before a player is made.
      expect(await counts(db)).toEqual(before);
      // A pupil with 25 of their own 30 left is refused too: it is the address that is spent.
      const first = pupils[0];
      await expectError(await as(first, (d) => guessPost(post(first, "/api/guess", guessBody(view.puzzleId)), d)), 429, "too_many");
      // Another address is still served.
      const other: Browser = { blocked: true, ip: "198.51.100.7" };
      expect((await as(other, (d) => guessPost(post(other, "/api/guess", guessBody(view.puzzleId)), d))).status).toBe(200);
    });
  }, SLOW);

  test("guesses: 30 a minute from one player, from any address", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      const view: PuzzleView = await (await as(me, (d) => randomPost(post(me, "/api/random", null), d))).json();
      for (let i = 0; i < 30; i++) {
        const tab: Browser = { cookie: me.cookie, ip: `198.51.100.${i + 1}` };
        expect((await as(tab, (d) => guessPost(post(tab, "/api/guess", guessBody(view.puzzleId)), d))).status).toBe(200);
      }
      const tab: Browser = { cookie: me.cookie, ip: "198.51.100.200" };
      await expectError(await as(tab, (d) => guessPost(post(tab, "/api/guess", guessBody(view.puzzleId)), d)), 429, "too_many");
    });
  });

  test("guesses: one player alone is still stopped at 30 on an address with room for 150, and the others there are not", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      const view: PuzzleView = await (await as(me, (d) => randomPost(post(me, "/api/random", null), d))).json();
      for (let i = 0; i < 30; i++) {
        expect((await as(me, (d) => guessPost(post(me, "/api/guess", guessBody(view.puzzleId)), d))).status, `guess ${i + 1}`).toBe(200);
      }
      await expectError(await as(me, (d) => guessPost(post(me, "/api/guess", guessBody(view.puzzleId)), d)), 429, "too_many");
      const classmate: Browser = {};
      expect((await as(classmate, (d) => guessPost(post(classmate, "/api/guess", guessBody(view.puzzleId)), d))).status).toBe(200);
    });
  });

  test("new puzzles: 300 a minute from one address, random and daily together, so a class of 30 can each ask for ten; the 301st is too_many", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const pupils = classOf(30);
      let sent = 0;
      for (const pupil of pupils) {
        expect((await as(pupil, (d) => randomPost(post(pupil, "/api/random", null), d))).status, `puzzle ${++sent}`).toBe(200);
        for (let i = 0; i < 9; i++) {
          expect((await as(pupil, (d) => dailyGet(get(pupil, `/api/daily?date=${TODAY}`), d))).status, `puzzle ${++sent}`).toBe(200);
        }
      }
      // Five times the 60 one address used to be allowed.
      expect(sent).toBe(300);
      const before = await counts(db);
      const late: Browser = { blocked: true };
      await expectError(await as(late, (d) => randomPost(post(late, "/api/random", null), d)), 429, "too_many");
      await expectError(await as(late, (d) => dailyGet(get(late, `/api/daily?date=${TODAY}`), d)), 429, "too_many");
      expect(await counts(db)).toEqual(before);
      // A pupil with 50 of their own 60 left is refused too: it is the address that is spent.
      const first = pupils[0];
      await expectError(await as(first, (d) => dailyGet(get(first, `/api/daily?date=${TODAY}`), d)), 429, "too_many");
      // Fetching a map or names is not counted with the new puzzles: each has a limit of its own.
      const view = (await db.select({ id: puzzle.id }).from(puzzle).limit(1))[0];
      expect((await as(late, (d) => mapGet(get(late, `/api/puzzle/${view.id}/map`), view.id, d))).status).toBe(200);
      expect((await as(late, (d) => namesGet(get(late, `/api/puzzle/${view.id}/names`), view.id, d))).status).toBe(200);
      // Another address is still served.
      const other: Browser = { blocked: true, ip: "198.51.100.7" };
      expect((await as(other, (d) => randomPost(post(other, "/api/random", null), d))).status).toBe(200);
    });
  }, SLOW);

  for (const [route, handler] of [["map", mapGet], ["names", namesGet]] as const) {
    test(`a puzzle's ${route}: 600 a minute from one address, unknown ids included; the 601st is too_many, the ${route === "map" ? "names" : "map"} and other addresses still served`, async () => {
      await withDb(async (db) => {
        const { as, setCookies } = setup(db);
        const me: Browser = {};
        const view: PuzzleView = await (await as(me, (d) => randomPost(post(me, "/api/random", null), d))).json();
        const unknown = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
        const ask = (browser: Browser, id: string, extra: Record<string, string> = {}) =>
          as(browser, (d) => handler(get(browser, `/api/puzzle/${id}/${route}`, extra), id, d));
        for (let i = 0; i < 600; i++) {
          // Whatever the client puts on the left of X-Forwarded-For, the address is the one the proxy saw.
          const spoofed = { "x-forwarded-for": viaRailway(`10.${i >> 8}.${i & 255}.1, 203.0.113.10`) };
          const answer = await ask(me, i % 2 === 0 ? view.puzzleId : unknown, spoofed);
          expect(answer.status, `${route} ${i + 1}`).toBe(i % 2 === 0 ? 200 : 404);
        }
        await expectError(await ask(me, view.puzzleId), 429, "too_many");
        await expectError(await ask(me, unknown), 429, "too_many");
        // Still no player made and no cookie set: the limit is per address.
        expect(setCookies()).toEqual([]);
        const other = route === "map" ? namesGet : mapGet;
        const otherRoute = route === "map" ? "names" : "map";
        expect((await as(me, (d) => other(get(me, `/api/puzzle/${view.puzzleId}/${otherRoute}`), view.puzzleId, d))).status).toBe(200);
        const elsewhere: Browser = { ip: "198.51.100.7" };
        expect((await ask(elsewhere, view.puzzleId)).status).toBe(200);
      });
    }, SLOW);
  }

  test("new puzzles: 60 a minute from one player, from any address", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      for (let i = 0; i < 60; i++) {
        const tab: Browser = { cookie: me.cookie, ip: `198.51.100.${i + 1}` };
        expect((await as(tab, (d) => randomPost(post(tab, "/api/random", null), d))).status).toBe(200);
        if (!me.cookie) me.cookie = tab.cookie;
      }
      const tab: Browser = { cookie: me.cookie, ip: "198.51.100.250" };
      await expectError(await as(tab, (d) => randomPost(post(tab, "/api/random", null), d)), 429, "too_many");
    });
  });

  test("new puzzles: one player alone is still stopped at 60 on an address with room for 300, and the others there are not", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      for (let i = 0; i < 60; i++) {
        expect((await as(me, (d) => randomPost(post(me, "/api/random", null), d))).status, `puzzle ${i + 1}`).toBe(200);
      }
      await expectError(await as(me, (d) => randomPost(post(me, "/api/random", null), d)), 429, "too_many");
      await expectError(await as(me, (d) => dailyGet(get(me, `/api/daily?date=${TODAY}`), d)), 429, "too_many");
      const classmate: Browser = {};
      expect((await as(classmate, (d) => randomPost(post(classmate, "/api/random", null), d))).status).toBe(200);
    });
  });
});

describe("a failure on the server", () => {
  test("is internal: the log has the request id and the database's error code, and no player id or cookie value", async () => {
    await withDb(async (db) => {
      const { as } = setup(db);
      const me: Browser = {};
      const view: PuzzleView = await (await as(me, (d) => randomPost(post(me, "/api/random", null), d))).json();
      const [{ id: playerId }] = await db.select({ id: player.id }).from(player);
      await db.execute(sql`drop table ${result}`);
      const lines: string[] = [];
      for (const level of ["error", "warn", "log", "info"] as const) {
        vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(" ")));
      }
      const answer = await as(me, (d) => guessPost(post(me, "/api/guess", guessBody(view.puzzleId)), d));
      await expectError(answer.clone(), 500, "internal");
      const { requestId } = await answer.json();
      const text = lines.join("\n");
      expect(text).toContain(requestId);
      expect(text).toContain("POST /api/guess");
      expect(text).toContain("42P01"); // undefined_table
      expect(text).not.toContain(playerId);
      expect(text).not.toContain(me.cookie!.split(".")[1]);
      expect(text).not.toContain(view.puzzleId);
      expect(text).not.toMatch(/Failed query|params/);
    });
  });
});

describe("a signed-in guess (docs/sign-in-design.md, section 7)", () => {
  /** An account with a player of its own, and a session for it. */
  async function signedIn(db: Db, email: string): Promise<{ playerId: string; token: string }> {
    const [p] = await db.insert(player).values({}).returning({ id: player.id });
    const [a] = await db.insert(account).values({ playerId: p.id, email }).returning({ id: account.id });
    return { playerId: p.id, token: (await createSession(a.id, { db, now: () => NOW })).token };
  }

  test("is stored on the account's player while its session holds", async () => {
    await withDb(async (db) => {
      const { as, base } = setup(db);
      const view: PuzzleView = await (await as({}, (d) => dailyGet(get({}, `/api/daily?date=${TODAY}`), d))).json();
      const me = await signedIn(db, "ann@example.com");
      const { jar } = cookieJar({ [SESSION_COOKIE]: me.token });
      const answer = await guessPost(post({}, "/api/guess", guessBody(view.puzzleId)), { ...base, cookies: jar });
      expect(answer.status).toBe(200);
      expect(await db.select({ playerId: result.playerId }).from(result)).toEqual([{ playerId: me.playerId }]);
    });
  });

  test("is refused, signed_out, and stores nothing, when the browser signs out after its session was read", async () => {
    await withDb(async (db) => {
      const { as, base } = setup(db);
      const view: PuzzleView = await (await as({}, (d) => dailyGet(get({}, `/api/daily?date=${TODAY}`), d))).json();
      const me = await signedIn(db, "ann@example.com");
      // The sign-out lands between the request's session check (getPlayer) and its write: the write opens its
      // transaction (whileSignedIn) only after this has deleted the session.
      const signingOut = new Proxy(db, {
        get(target, key, receiver) {
          const value: unknown = Reflect.get(target, key, receiver);
          if (typeof value !== "function") return value;
          if (key !== "transaction") return value.bind(target);
          return async (...args: unknown[]) => {
            await db.delete(session).where(eq(session.id, sessionId(me.token)));
            return (value as (...a: unknown[]) => unknown).apply(target, args);
          };
        },
      });
      const { jar } = cookieJar({ [SESSION_COOKIE]: me.token });
      const answer = await guessPost(post({}, "/api/guess", guessBody(view.puzzleId)), { ...base, db: signingOut, cookies: jar });
      await expectError(answer, 401, "signed_out");
      expect(await db.select().from(result)).toEqual([]);
    });
  });
});
