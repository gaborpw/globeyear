// The referral count (src/server/referral.ts) and its route's handler (refPost in src/server/api.ts), called with real
// Request objects against Postgres. Needs Postgres: `docker compose up -d --wait` in site/.
//
// What it must hold to: one row per UTC day and tag with a total, and nothing else stored; no cookie read or set and no
// player made; anything but a tag refused; one address limited to 10 a minute; at most 200 tags a day, exactly, even
// when new tags arrive at once. The page's side (taking `ref` out, sending it once) is in e2e/referral.spec.ts.
import { asc, sql } from "drizzle-orm";
import { beforeAll, describe, expect, test } from "vitest";
import { refPost } from "../../src/server/api";
import type { ApiDeps } from "../../src/server/api";
import type { Db } from "../../src/server/db/client";
import { referralCount } from "../../src/server/db/schema";
import { PLAYER_COOKIE } from "../../src/server/player";
import { REF_ADDRESS_LIMIT, createLimiter } from "../../src/server/ratelimit";
import { REF_TAGS_PER_DAY, countReferral, referralDay } from "../../src/server/referral";
import { cookieJar } from "../cookie-jar";
import { viaRailway } from "../forwarded-for";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);

const SITE = "http://localhost:3000";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// 23:30 UTC on 9 January 2027, already the 10th east of UTC: the day counted is the server's UTC date.
const NOW = new Date("2027-01-09T23:30:00Z");

/** A POST /api/ref as a browser on this site sends it, from `ip`, with any header changed. */
function refRequest(body: unknown, ip = "203.0.113.10", extra: Record<string, string> = {}): Request {
  return new Request(`${SITE}/api/ref`, {
    method: "POST",
    headers: {
      host: "localhost:3000",
      "x-forwarded-for": viaRailway(ip),
      "content-type": "application/json",
      origin: SITE,
      ...extra,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function deps(db: Db, extra: Partial<ApiDeps> = {}): ApiDeps {
  return { db, now: () => NOW, limiter: createLimiter(), ...extra };
}

/** Every row of referral_count, as "day tag visits". */
async function rows(db: Db): Promise<string[]> {
  const all = await db.select().from(referralCount).orderBy(asc(referralCount.day), asc(referralCount.tag));
  return all.map((r) => `${r.day} ${r.tag} ${r.visits}`);
}

async function playerCount(db: Db): Promise<number> {
  const [{ n }] = await db.execute<{ n: number }>(sql`select count(*)::int as n from player`);
  return n;
}

async function expectError(answer: Response, status: number, code: string): Promise<void> {
  expect(answer.status, code).toBe(status);
  expect(answer.headers.get("cache-control")).toBe("private, no-store");
  expect(await answer.json()).toEqual({ error: expect.any(String), code, requestId: expect.stringMatching(UUID) });
}

describe("POST /api/ref", () => {
  test("adds one visit to the tag's total for the server's UTC day, and answers 204 with no body", async () => {
    await withDb(async (db) => {
      const d = deps(db);
      for (const tag of ["hn", "hn", "reddit-geography", "hn"]) {
        const answer = await refPost(refRequest({ tag }), d);
        expect(answer.status).toBe(204);
        expect(answer.headers.get("cache-control")).toBe("private, no-store");
        expect(await answer.text()).toBe("");
      }
      expect(await rows(db)).toEqual(["2027-01-09 hn 3", "2027-01-09 reddit-geography 1"]);
      // the next UTC day starts its own totals
      await refPost(refRequest({ tag: "hn" }), deps(db, { now: () => new Date("2027-01-10T00:00:00Z") }));
      expect(await rows(db)).toEqual(["2027-01-09 hn 3", "2027-01-09 reddit-geography 1", "2027-01-10 hn 1"]);
    });
  });

  test("reads no cookie, sets none and makes no player: the count is never tied to a player", async () => {
    await withDb(async (db) => {
      const { jar, set } = cookieJar({ [PLAYER_COOKIE]: "a-cookie-the-browser-sent" });
      const read: string[] = [];
      const watched = { get: (name: string) => (read.push(name), jar.get(name)), set: jar.set };
      const answer = await refPost(refRequest({ tag: "hn" }, "203.0.113.10", { cookie: `${PLAYER_COOKIE}=x` }), deps(db, { cookies: watched }));
      expect(answer.status).toBe(204);
      expect(answer.headers.get("set-cookie")).toBeNull();
      expect(read).toEqual([]);
      expect(set).toEqual([]);
      expect(await playerCount(db)).toBe(0);
      // the table holds the day, the tag and the total, and no other column
      const [{ columns }] = await db.execute<{ columns: string }>(
        sql`select string_agg(column_name, ',' order by ordinal_position) as columns from information_schema.columns
            where table_schema = 'public' and table_name = 'referral_count'`,
      );
      expect(columns).toBe("day,tag,visits");
    });
  });

  test("refuses anything but exactly { tag } with a tag, and stores nothing for it", async () => {
    await withDb(async (db) => {
      // a fresh limiter for each body, so all twelve reach the body's check: the 10-a-minute limit is the quota test's
      for (const body of [
        { tag: "HN" },
        { tag: "hn!" },
        { tag: "" },
        { tag: "abcdefghijklmnopqrstuvwxy" },
        { tag: 1 },
        { tag: ["hn"] },
        { tag: "hn", extra: 1 },
        {},
        [],
        null,
        "hn",
        "not json",
      ]) {
        await expectError(await refPost(refRequest(body), deps(db)), 400, "bad_request");
      }
      expect(await rows(db)).toEqual([]);
    });
  });

  test("refuses a POST that is not JSON or comes from another site, as every POST of the API", async () => {
    await withDb(async (db) => {
      const d = deps(db);
      await expectError(await refPost(refRequest({ tag: "hn" }, "203.0.113.10", { "content-type": "text/plain" }), d), 400, "bad_request");
      await expectError(await refPost(refRequest({ tag: "hn" }, "203.0.113.10", { origin: "https://example.com" }), d), 400, "bad_request");
      expect(await rows(db)).toEqual([]);
    });
  });

  test("counts at most 10 a minute from one address; another address is not held back", async () => {
    await withDb(async (db) => {
      const d = deps(db);
      expect(REF_ADDRESS_LIMIT).toEqual({ max: 10, windowMs: 60_000 });
      for (let i = 0; i < 10; i++) expect((await refPost(refRequest({ tag: "hn" }, "203.0.113.10"), d)).status).toBe(204);
      await expectError(await refPost(refRequest({ tag: "hn" }, "203.0.113.10"), d), 429, "too_many");
      expect((await refPost(refRequest({ tag: "hn" }, "198.51.100.7"), d)).status).toBe(204);
      expect(await rows(db)).toEqual(["2027-01-09 hn 11"]);
    });
  });
});

describe("countReferral", () => {
  const ON = { now: () => NOW };
  const tagsOn = async (db: Db, day: string) =>
    (await rows(db)).filter((r) => r.startsWith(`${day} `)).length;

  test("counts the day by UTC", () => {
    expect(referralDay(new Date("2027-01-09T23:59:59.999Z"))).toBe("2027-01-09");
    expect(referralDay(new Date("2027-01-10T00:00:00Z"))).toBe("2027-01-10");
  });

  test("keeps at most 200 tags a day: past that a new tag is dropped and a known one still counts", async () => {
    await withDb(async (db) => {
      expect(REF_TAGS_PER_DAY).toBe(200);
      await db.insert(referralCount).values(Array.from({ length: 200 }, (_, i) => ({ day: "2027-01-09", tag: `t${i}`, visits: 1 })));
      expect(await countReferral("new-tag", { db, ...ON })).toBe(false);
      expect(await countReferral("t0", { db, ...ON })).toBe(true);
      expect(await tagsOn(db, "2027-01-09")).toBe(200);
      expect(await rows(db)).toContain("2027-01-09 t0 2");
      expect(await rows(db)).not.toContain("2027-01-09 new-tag 1");
      // another day has its own 200
      expect(await countReferral("new-tag", { db, now: () => new Date("2027-01-10T08:00:00Z") })).toBe(true);
    });
  });

  test("lets exactly one of many new tags arriving at once take the day's last place", async () => {
    await withDb(async (db) => {
      await db.insert(referralCount).values(Array.from({ length: 199 }, (_, i) => ({ day: "2027-01-09", tag: `t${i}`, visits: 1 })));
      const counted = await Promise.all(Array.from({ length: 8 }, (_, i) => countReferral(`late-${i}`, { db, ...ON })));
      expect(counted.filter(Boolean)).toHaveLength(1);
      expect(await tagsOn(db, "2027-01-09")).toBe(200);
    });
  });

  test("adds every visit when one new tag arrives many times at once", async () => {
    await withDb(async (db) => {
      const counted = await Promise.all(Array.from({ length: 12 }, () => countReferral("hn", { db, ...ON })));
      expect(counted.every(Boolean)).toBe(true);
      expect(await rows(db)).toEqual(["2027-01-09 hn 12"]);
    });
  });

  test("the database itself refuses a row that is not a tag or has no visit", async () => {
    await withDb(async (db) => {
      for (const [row, constraint] of [
        [{ day: "2027-01-09", tag: "HN", visits: 1 }, "referral_count_tag_check"],
        [{ day: "2027-01-09", tag: "a".repeat(25), visits: 1 }, "referral_count_tag_check"],
        [{ day: "2027-01-09", tag: "hn", visits: 0 }, "referral_count_visits_check"],
      ] as const) {
        // Drizzle wraps Postgres's error in its own, with Postgres's as the cause: 23514 is a check refused.
        await expect(db.insert(referralCount).values(row)).rejects.toMatchObject({ cause: { code: "23514", constraint_name: constraint } });
      }
    });
  });
});
