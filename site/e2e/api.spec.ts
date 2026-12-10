// The game API through the real request path: `next start` on the production build, with the real maps in data/ and
// the database in DATABASE_URL (playwright.config.ts). The database tests (test/db/api.db.test.ts) cover each rule
// with the fixture maps and a fixed clock; these check what only a running server shows: Next.js's own cookie store
// and Set-Cookie header, the headers Next.js adds, the params of a dynamic segment, and bodies read from a socket.
//
// Requests go through Node's fetch, which keeps no cookies: a test that wants the player kept sends the cookie itself,
// and every other request is a new player, as with cookies blocked. They carry the test's own client address in
// X-Forwarded-For (e2e/fixtures.ts). The one exception is a body the server refuses without reading it all
// (postOnItsOwnConnection, below), which goes over node:http with no X-Forwarded-For, so the server counts it under the
// one key every request without a client address shares.
import { request } from "node:http";
import { expect, modernRange, test } from "./fixtures";

const MAP_ID_ANYWHERE = /m[0-9a-f]{12}/;
const ANSWER_WORDS = /year|span|map_?id|clue/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A puzzle's map or names one address may ask for in a minute: PUZZLE_FILE_ADDRESS_LIMIT.max in src/server/ratelimit.ts. */
const PUZZLE_FILE_ADDRESS_LIMIT = 600;

type PuzzleView = {
  puzzleId: string;
  kind: "daily" | "random";
  number: number | null;
  range: { min: number; max: number };
  view: { lon: number; lat: number };
  result: unknown;
};
type RoundResult = { guess: number; distance: number; score: number; span: { startYear: number; endYear: number }; clues: string[] };

/** Today's date in UTC as YYYY-MM-DD: the server takes it whatever the test machine's zone. */
const today = () => new Date().toISOString().slice(0, 10);

/** The years from `min` to `max` written as numbers of their own in `text`, uuids taken out first (they are random). */
function yearsIn(text: string, min: number, max: number): number[] {
  const cleaned = text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, " ").replace(/\.[A-Za-z0-9_-]{43}/g, " ");
  return [...cleaned.matchAll(/(?<![0-9A-Za-z])([0-9]{4})(?![0-9A-Za-z])/g)].map((m) => Number(m[1])).filter((y) => y >= min && y <= max);
}

/**
 * Every header as "name: value" lines, without Date (the server's clock) and Content-Length (the body's size, which
 * the body itself already gives away): both are numbers that are not the answer but could equal a year by chance.
 */
function headerText(headers: Headers): string {
  return [...headers.entries()]
    .filter(([name]) => name !== "date" && name !== "content-length")
    .map(([name, value]) => `${name}: ${value}`)
    .join("\n");
}

/** The player cookie a response set, as "__Host-gy_anon=<value>", ready to send back. */
function playerCookie(response: Response): string {
  const header = response.headers.getSetCookie().find((c) => c.startsWith("__Host-gy_anon="));
  expect(header, "a __Host-gy_anon cookie").toBeDefined();
  return header!.split(";")[0];
}

function postJson(url: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
}

/**
 * POSTs `chunks` to `url` as a chunked body (no Content-Length) over a connection no other request uses, and gives the
 * answer as a Response, its body read in full.
 *
 * Not through fetch, because of what the server does with a body it refuses part way. It stops reading at 2 KB and
 * answers 400 at once, with Connection: keep-alive, but it never reads that connection again: the rest of the body
 * stays unread, a next request sent on it is never answered, and the server resets the connection when its keep-alive
 * timeout (5 s) ends. fetch keeps every connection in one pool shared by the whole worker process, so once this answer
 * was in, the connection went back to the pool and the next request on it, often the next test's first, waited 5 s
 * and failed with "fetch failed" (read ECONNRESET), as on the CI runner. Here `agent: false` gives the request a
 * connection of its own, closed as soon as the answer is read. The request asks for keep-alive so that the server
 * does not close first: closing with the body unread, it would send a reset, which can wipe out an answer the client
 * has not read yet.
 */
function postOnItsOwnConnection(url: string, chunks: Uint8Array[], headers: Record<string, string>): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = request(url, { method: "POST", agent: false, headers: { ...headers, connection: "keep-alive" } }, (res) => {
      const parts: Buffer[] = [];
      res.on("data", (part: Buffer) => parts.push(part));
      res.on("error", reject);
      res.on("end", () => {
        req.destroy();
        const answerHeaders = new Headers();
        for (let i = 0; i < res.rawHeaders.length; i += 2) answerHeaders.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
        resolve(new Response(Buffer.concat(parts), { status: res.statusCode, headers: answerHeaders }));
      });
    });
    req.on("error", reject);
    for (const chunk of chunks) req.write(chunk);
    req.end();
  });
}

test.describe("the game API", () => {
  test("a fresh daily, its map and its names hold no year, span, clue or map id before the guess", async ({ baseURL }) => {
    const dailyUrl = `${baseURL}/api/daily?date=${today()}`;
    const daily = await fetch(dailyUrl);
    expect(daily.status).toBe(200);
    const view: PuzzleView = await daily.json();
    expect(view).toMatchObject({ kind: "daily", result: null, range: modernRange() });
    expect(view.puzzleId).toMatch(UUID);
    expect(view.number).toBeGreaterThan(0);
    const text = JSON.stringify(view);
    expect(text).not.toMatch(ANSWER_WORDS);
    expect(text).not.toMatch(MAP_ID_ANYWHERE);

    // The player cookie, as Next.js's cookie store sets it.
    const setCookie = daily.headers.getSetCookie().find((c) => c.startsWith("__Host-gy_anon="));
    // The __Host- prefix holds only with Secure, Path=/ and no Domain.
    expect(setCookie).not.toMatch(/Domain=/i);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/Secure/i);
    // SameSite=None and Partitioned: kept in a frame on petergabor.com, per top-level site
    expect(setCookie).toMatch(/SameSite=none/i);
    expect(setCookie).toMatch(/Partitioned/i);
    expect(setCookie).toMatch(/Path=\//i);

    const mapUrl = `${baseURL}/api/puzzle/${view.puzzleId}/map`;
    const namesUrl = `${baseURL}/api/puzzle/${view.puzzleId}/names`;
    const map = await fetch(mapUrl);
    const names = await fetch(namesUrl);
    expect([map.status, names.status]).toEqual([200, 200]);
    expect(map.headers.get("content-type")).toBe("application/json");
    const topology = await map.json();
    const { names: list } = (await names.json()) as { names: Array<{ name: string | null; ruler: string | null }> };
    expect(JSON.stringify(list)).not.toMatch(MAP_ID_ANYWHERE);
    // The names line up with the map's shapes: one each, in order, and no name exactly where the shape is unclaimed.
    const shapes = topology.objects.w.geometries as Array<{ properties: { c: number } }>;
    expect(list).toHaveLength(shapes.length);
    list.forEach((n, i) => expect(n.name === null).toBe(shapes[i].properties.c === 8));

    for (const answer of [daily, map, names]) {
      expect(answer.headers.get("cache-control")).toBe("private, no-store");
      expect(headerText(answer.headers)).not.toMatch(MAP_ID_ANYWHERE);
      expect([...answer.headers.entries()].map(([n, v]) => `${n}: ${v}`).join("\n")).not.toMatch(MAP_ID_ANYWHERE);
    }
    for (const url of [dailyUrl, mapUrl, namesUrl, `${baseURL}/api/random`]) expect(url).not.toMatch(MAP_ID_ANYWHERE);

    // Now guess, as the same player, and check that nothing sent before held a year of the answer's span.
    const guess = await postJson(`${baseURL}/api/guess`, { puzzleId: view.puzzleId, year: 1990, tookMs: 1000, localDate: today() }, { cookie: playerCookie(daily) });
    expect(guess.status).toBe(200);
    const scored: RoundResult = await guess.json();
    expect(scored.guess).toBe(1990);
    const { startYear, endYear } = scored.span;
    // JSON.stringify leaves out a key whose value is undefined. The era's own first and last years (its range, and the
    // eras the picker offers) are the same for every puzzle, so they say nothing even when the answer's span reaches one.
    const bounds = (y: number) => y !== view.range.min && y !== view.range.max;
    expect(yearsIn(JSON.stringify({ ...view, range: undefined, eras: undefined }), startYear, endYear).filter(bounds)).toEqual([]);
    for (const answer of [daily, map, names]) expect(yearsIn(headerText(answer.headers), startYear, endYear)).toEqual([]);

    // The daily now opens on its reveal for this player, and is still fresh for anyone else.
    const again: PuzzleView = await (await fetch(dailyUrl, { headers: { cookie: playerCookie(daily) } })).json();
    expect(again.result).toEqual(scored);
    expect((await (await fetch(dailyUrl)).json()).result).toBeNull();
  });

  test("GET /api/day with FIVE_MAP_FROM off: the day's daily as its one round, then played with its result", async ({ baseURL }) => {
    const first = await fetch(`${baseURL}/api/daily?date=${today()}`);
    const view: PuzzleView = await first.json();
    const cookie = playerCookie(first);
    const dayUrl = `${baseURL}/api/day?date=${today()}`;
    const fresh = await fetch(dayUrl, { headers: { cookie } });
    expect(fresh.status).toBe(200);
    expect(fresh.headers.get("cache-control")).toBe("private, no-store");
    const day = await fresh.json();
    expect(day).toMatchObject({ number: view.number, maps: 1, played: [], score: null, next: { round: 1, puzzleId: view.puzzleId, view: view.view } });
    expect(JSON.stringify(day)).not.toMatch(ANSWER_WORDS);
    expect(JSON.stringify(day)).not.toMatch(MAP_ID_ANYWHERE);
    const guess = await postJson(`${baseURL}/api/guess`, { puzzleId: view.puzzleId, year: 1990, tookMs: 1000, localDate: today() }, { cookie });
    const scored: RoundResult = await guess.json();
    // a one-map daily's answer is as it was: no next round
    expect(Object.keys(scored).sort()).toEqual(["clues", "distance", "guess", "score", "span"]);
    const played = await (await fetch(dayUrl, { headers: { cookie } })).json();
    expect(played).toMatchObject({ maps: 1, next: null, score: scored.score, played: [{ round: 1, puzzleId: view.puzzleId, result: scored }] });
  });

  test("with no cookie on any request, a random round plays through, and a guess is kept once per player", async ({ baseURL }) => {
    const made = await fetch(`${baseURL}/api/random`, { method: "POST", headers: { "content-type": "application/json" } });
    expect(made.status).toBe(200);
    const view: PuzzleView = await made.json();
    expect(view).toMatchObject({ kind: "random", number: null, result: null });
    expect(JSON.stringify(view)).not.toMatch(MAP_ID_ANYWHERE);
    expect((await fetch(`${baseURL}/api/puzzle/${view.puzzleId}/map`)).status).toBe(200);
    expect((await fetch(`${baseURL}/api/puzzle/${view.puzzleId}/names`)).status).toBe(200);

    const body = (year: number) => ({ puzzleId: view.puzzleId, year, tookMs: 2500, localDate: today() });
    const first = await postJson(`${baseURL}/api/guess`, body(1960));
    expect(first.status).toBe(200);
    const kept: RoundResult = await first.json();
    expect(kept.guess).toBe(1960);
    expect(kept.span.startYear).toBeLessThanOrEqual(kept.span.endYear);

    // The same player (the cookie sent back) guessing again with another year gets the first result.
    const cookie = playerCookie(first);
    const repeat: RoundResult = await (await postJson(`${baseURL}/api/guess`, body(2001), { cookie })).json();
    expect(repeat).toEqual(kept);
    // Another request with no cookie is another player, with a result of its own.
    const stranger: RoundResult = await (await postJson(`${baseURL}/api/guess`, body(2001))).json();
    expect(stranger.guess).toBe(2001);
  });

  test("a POST from another site, or not JSON, or over 2 KB is refused", async ({ baseURL }) => {
    // Every request here is one player's, so a refused guess stored by mistake would be the result kept for it.
    const madeAnswer = await fetch(`${baseURL}/api/random`, { method: "POST", headers: { "content-type": "application/json" } });
    const cookie = playerCookie(madeAnswer);
    const made: PuzzleView = await madeAnswer.json();
    // Each refused guess is of 1975; the guess at the end, which is kept, is of another year.
    const refused = { puzzleId: made.puzzleId, year: 1975, tookMs: 0, localDate: today() };
    const evil = { origin: "https://evil.example", cookie };
    // A body streamed with no Content-Length (chunked) is refused once it passes 2 KB: the refused guess, then spaces,
    // so it is still that guess in JSON. The server leaves the rest unread, so this goes over a connection of its own,
    // never back into fetch's pool (postOnItsOwnConnection).
    const big = [new TextEncoder().encode(JSON.stringify(refused)), ...Array.from({ length: 100 }, () => new Uint8Array(1024).fill(0x20))];
    for (const answer of [
      await fetch(`${baseURL}/api/random`, { method: "POST", headers: { "content-type": "application/json", ...evil } }),
      await postJson(`${baseURL}/api/guess`, refused, evil),
      await fetch(`${baseURL}/api/guess`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", cookie },
        body: `puzzleId=${made.puzzleId}&year=1975&tookMs=0&localDate=${today()}`,
      }),
      await postOnItsOwnConnection(`${baseURL}/api/guess`, big, { "content-type": "application/json", cookie }),
    ]) {
      expect(answer.status).toBe(400);
      expect(answer.headers.get("cache-control")).toBe("private, no-store");
      expect(await answer.json()).toEqual({ error: expect.any(String), code: "bad_request", requestId: expect.stringMatching(UUID) });
    }

    // Nothing above was stored: the same player's guess from the site's own origin, of 1980 in exactly 2 KB, is the one
    // kept. Had a refused guess been stored, this would answer it, with 1975.
    const json = JSON.stringify({ ...refused, year: 1980 });
    const exact = json + " ".repeat(2048 - Buffer.byteLength(json));
    const own = await postJson(`${baseURL}/api/guess`, exact, { origin: baseURL!, cookie });
    expect(own.status).toBe(200);
    expect((await own.json()).guess).toBe(1980);
  });

  test("an unknown puzzle is not_found, and a bad daily date is bad_date", async ({ baseURL }) => {
    const unknown = await fetch(`${baseURL}/api/puzzle/3f2504e0-4f89-41d3-9a0c-0305e82c3301/map`);
    expect(unknown.status).toBe(404);
    expect((await unknown.json()).code).toBe("not_found");
    const malformed = await fetch(`${baseURL}/api/puzzle/not-a-uuid/names`);
    expect(malformed.status).toBe(404);
    const twoDaysOn = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const bad = await fetch(`${baseURL}/api/daily?date=${twoDaysOn}`);
    expect(bad.status).toBe(400);
    expect((await bad.json()).code).toBe("bad_date");
  });

  // The map and the names are limited to PUZZLE_FILE_ADDRESS_LIMIT.max (src/server/ratelimit.ts, a server-only module)
  // a minute per address, each on its own; unknown ids count too. This test's address is its own (e2e/fixtures.ts), so
  // it can spend that budget, 100 requests at a time. The server log gets one not_found line per unknown id and two
  // too_many lines from here.
  test("a puzzle's map and names: 600 a minute from one address each, the 601st is too_many", async ({ baseURL }) => {
    const unknown = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
    for (const route of ["map", "names"]) {
      const url = `${baseURL}/api/puzzle/${unknown}/${route}`;
      const statuses: number[] = [];
      for (let sent = 0; sent < PUZZLE_FILE_ADDRESS_LIMIT; sent += 100) {
        statuses.push(...(await Promise.all(Array.from({ length: 100 }, () => fetch(url).then((r) => r.status)))));
      }
      expect(statuses.length).toBe(PUZZLE_FILE_ADDRESS_LIMIT);
      expect(statuses.every((s) => s === 404), `${route}: ${PUZZLE_FILE_ADDRESS_LIMIT} not_found`).toBe(true);
      const refused = await fetch(url);
      expect(refused.status, route).toBe(429);
      expect((await refused.json()).code).toBe("too_many");
    }
  });
});
