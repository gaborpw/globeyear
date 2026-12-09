// GET /api/auth/me (src/server/auth-api.ts, meGet), against the database: the address signed in on this browser, for
// the account page, and nothing for anyone else. Each test has a database of its own (test/db/helpers.ts). Needs
// Postgres: `docker compose up -d --wait` in site/.
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, test } from "vitest";
import { meGet } from "../../src/server/auth-api";
import type { AuthDeps } from "../../src/server/auth-api";
import type { Db } from "../../src/server/db/client";
import { account, player, session } from "../../src/server/db/schema";
import { createLimiter } from "../../src/server/ratelimit";
import { SESSION_COOKIE, SESSION_IDLE_MS, createSession } from "../../src/server/session";
import { cookieJar } from "../cookie-jar";
import { viaRailway } from "../forwarded-for";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);

// A test secret, made up for these tests: 40 characters.
const SECRET = "test-secret-for-the-account-me-db-tests!";
const NOW = new Date("2027-03-01T12:00:00Z");

async function newAccount(db: Db, email: string): Promise<{ accountId: string; token: string }> {
  const [p] = await db.insert(player).values({}).returning({ id: player.id });
  const [a] = await db.insert(account).values({ playerId: p.id, email }).returning({ id: account.id });
  const { token } = await createSession(a.id, { db, now: () => NOW });
  return { accountId: a.id, token };
}

const get = () => new Request("https://globeyear.example/api/auth/me", { headers: { "x-forwarded-for": viaRailway("203.0.113.9") } });

function as(db: Db, cookies: Record<string, string>, over: Partial<AuthDeps> = {}, now = NOW) {
  const { jar, set } = cookieJar(cookies);
  const deps: AuthDeps = { db, secret: SECRET, cookies: jar, now: () => now, limiter: createLimiter(), signIn: true, ...over };
  return { deps, set };
}

describe("GET /api/auth/me", () => {
  test("answers the address of the account signed in on this browser, and sets no cookie", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "a@example.com");
      await newAccount(db, "b@example.com");
      const { deps, set } = as(db, { [SESSION_COOKIE]: a.token });
      const answer = await meGet(get(), deps);
      expect(answer.status).toBe(200);
      expect(await answer.json()).toEqual({ email: "a@example.com" });
      expect(answer.headers.get("cache-control")).toBe("private, no-store");
      expect(set).toEqual([]);
    });
  });

  test("answers null without a session, with a made-up one, an ended one or a deleted one, and makes no player", async () => {
    await withDb(async (db) => {
      await newAccount(db, "a@example.com");
      const ended = await newAccount(db, "c@example.com");
      const gone = await newAccount(db, "d@example.com");
      await db.delete(session).where(eq(session.accountId, gone.accountId));
      const players = (await db.select().from(player)).length;
      const later = new Date(NOW.getTime() + SESSION_IDLE_MS + 60_000);
      for (const [cookies, now] of [
        [{}, NOW],
        [{ [SESSION_COOKIE]: "x".repeat(43) }, NOW],
        [{ [SESSION_COOKIE]: "not a token" }, NOW],
        [{ [SESSION_COOKIE]: ended.token }, later],
        [{ [SESSION_COOKIE]: gone.token }, NOW],
      ] as [Record<string, string>, Date][]) {
        const { deps } = as(db, cookies, {}, now);
        const answer = await meGet(get(), deps);
        expect(answer.status).toBe(200);
        expect(await answer.json()).toEqual({ email: null });
      }
      expect((await db.select().from(player)).length).toBe(players);
    });
  });

  test("answers 404 with no body while sign-in is dark, even signed in", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "a@example.com");
      const { deps } = as(db, { [SESSION_COOKIE]: a.token }, { signIn: false });
      const answer = await meGet(get(), deps);
      expect(answer.status).toBe(404);
      expect(await answer.text()).toBe("");
    });
  });

  test("counts against the sign-in routes' limit per address", async () => {
    await withDb(async (db) => {
      const limiter = createLimiter();
      const { deps } = as(db, {}, { limiter });
      for (let i = 0; i < 30; i++) expect((await meGet(get(), deps)).status).toBe(200);
      const answer = await meGet(get(), deps);
      expect(answer.status).toBe(429);
      expect((await answer.json()).code).toBe("too_many");
    });
  });
});
