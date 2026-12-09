// Signing out (src/server/auth-api.ts; docs/sign-in-design.md, sections 7 and 8.2), against the database: one browser,
// every browser of the account, the dark switch, the cross-site refusals, and a guess still in flight when its session
// ends (whileSignedIn in src/server/session.ts). Several tests are a second account, or another site, trying what it
// must not. Each test has a database of its own (test/db/helpers.ts). Needs Postgres: `docker compose up -d --wait`.
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, test } from "vitest";
import { signOutEverywherePost, signOutPost } from "../../src/server/auth-api";
import type { AuthDeps } from "../../src/server/auth-api";
import type { Db } from "../../src/server/db/client";
import { account, player, result, session } from "../../src/server/db/schema";
import { getPlayer } from "../../src/server/identity";
import { createLimiter } from "../../src/server/ratelimit";
import { SESSION_COOKIE, SignedOutError, createSession, sessionId, validateSession, whileSignedIn } from "../../src/server/session";
import { cookieJar } from "../cookie-jar";
import { viaRailway } from "../forwarded-for";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);

// A test secret, made up for these tests: 40 characters.
const SECRET = "test-secret-for-the-sign-out-db-tests!!!";
const NOW = new Date("2027-03-01T12:00:00Z");
const SITE = { host: "globeyear.example", "content-type": "application/json", origin: "https://globeyear.example", "sec-fetch-site": "same-origin" };

async function newAccount(db: Db, email: string): Promise<{ accountId: string; playerId: string }> {
  const [p] = await db.insert(player).values({}).returning({ id: player.id });
  const [a] = await db.insert(account).values({ playerId: p.id, email }).returning({ id: account.id });
  return { accountId: a.id, playerId: p.id };
}

function post(path: string, headers: Record<string, string> = SITE, body = "{}"): Request {
  return new Request(`https://globeyear.example${path}`, { method: "POST", headers: { "x-forwarded-for": viaRailway("203.0.113.9"), ...headers }, body });
}

/** The handlers' deps for a browser holding `cookies`, with sign-in on unless said otherwise. */
function as(db: Db, cookies: Record<string, string>, over: Partial<AuthDeps> = {}) {
  const { jar, set } = cookieJar(cookies);
  const deps: AuthDeps = { db, secret: SECRET, cookies: jar, now: () => NOW, limiter: createLimiter(), signIn: true, ...over };
  return { deps, set };
}

async function sessionsOf(db: Db, accountId: string): Promise<number> {
  return (await db.select({ id: session.id }).from(session).where(eq(session.accountId, accountId))).length;
}

describe("POST /api/auth/sign-out", () => {
  test("ends this browser's session and expires its cookie; the browser then plays as a new, empty anonymous player", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "a@example.com");
      const here = await createSession(a.accountId, { db, now: () => NOW });
      const there = await createSession(a.accountId, { db, now: () => NOW });
      const { deps, set } = as(db, { [SESSION_COOKIE]: here.token });

      const answer = await signOutPost(post("/api/auth/sign-out"), deps);

      expect(answer.status).toBe(200);
      expect(await answer.json()).toEqual({ signedIn: false });
      expect(answer.headers.get("cache-control")).toBe("private, no-store");
      expect(await validateSession(here.token, { db, now: () => NOW })).toBeNull();
      // only this browser's: the account's other browser stays signed in
      expect(await validateSession(there.token, { db, now: () => NOW })).not.toBeNull();
      expect(set).toContainEqual(expect.objectContaining({ name: SESSION_COOKIE, value: "", options: expect.objectContaining({ maxAge: 0 }) }));

      const { jar } = cookieJar({ [SESSION_COOKIE]: here.token });
      const next = await getPlayer({ db, secret: SECRET, cookies: jar, now: () => NOW });
      expect(next).toMatchObject({ isNew: true, accountId: null });
      expect(next.id).not.toBe(a.playerId);
    });
  });

  test("without a session, or with an unknown one, still answers signed out and expires the cookie", async () => {
    await withDb(async (db) => {
      for (const cookies of [{}, { [SESSION_COOKIE]: "x".repeat(43) }, { [SESSION_COOKIE]: "not a token" }] as Record<string, string>[]) {
        const { deps, set } = as(db, cookies);
        const answer = await signOutPost(post("/api/auth/sign-out"), deps);
        expect(answer.status).toBe(200);
        expect(set.map((s) => s.name)).toEqual([SESSION_COOKIE]);
      }
    });
  });

  test("is refused from another site, over http, without JSON, or cross-site by Sec-Fetch-Site; the session stays", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "a@example.com");
      const here = await createSession(a.accountId, { db, now: () => NOW });
      for (const headers of [
        { ...SITE, origin: "https://evil.example" },
        { ...SITE, origin: "http://globeyear.example" },
        { ...SITE, "content-type": "text/plain" },
        { ...SITE, "sec-fetch-site": "cross-site" },
      ]) {
        const { deps, set } = as(db, { [SESSION_COOKIE]: here.token });
        const answer = await signOutPost(post("/api/auth/sign-out", headers), deps);
        expect(answer.status, JSON.stringify(headers)).toBe(400);
        expect(set).toEqual([]);
      }
      expect(await validateSession(here.token, { db, now: () => NOW })).not.toBeNull();
    });
  });

  test("refuses a body over 2 KB, as every sign-in POST does, and keeps the session", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "a@example.com");
      const here = await createSession(a.accountId, { db, now: () => NOW });
      for (const handler of [signOutPost, signOutEverywherePost]) {
        const { deps, set } = as(db, { [SESSION_COOKIE]: here.token });
        const answer = await handler(post("/api/auth/sign-out", SITE, JSON.stringify({ pad: "x".repeat(2100) })), deps);
        expect(answer.status).toBe(400);
        expect(set).toEqual([]);
      }
      expect(await validateSession(here.token, { db, now: () => NOW })).not.toBeNull();
    });
  });

  test("answers 404 and does nothing while sign-in is dark", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "a@example.com");
      const here = await createSession(a.accountId, { db, now: () => NOW });
      const { deps, set } = as(db, { [SESSION_COOKIE]: here.token }, { signIn: false });
      const answer = await signOutPost(post("/api/auth/sign-out"), deps);
      expect(answer.status).toBe(404);
      expect(await answer.text()).toBe("");
      expect(set).toEqual([]);
      expect(await validateSession(here.token, { db, now: () => NOW })).not.toBeNull();
    });
  });
});

describe("POST /api/auth/sign-out-everywhere", () => {
  test("ends every session of this browser's account, and no other account's", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "a@example.com");
      const b = await newAccount(db, "b@example.com");
      const here = await createSession(a.accountId, { db, now: () => NOW });
      await createSession(a.accountId, { db, now: () => NOW });
      await createSession(b.accountId, { db, now: () => NOW });
      const { deps, set } = as(db, { [SESSION_COOKIE]: here.token });

      const answer = await signOutEverywherePost(post("/api/auth/sign-out-everywhere"), deps);

      expect(answer.status).toBe(200);
      expect(await answer.json()).toEqual({ signedIn: false });
      expect(await sessionsOf(db, a.accountId)).toBe(0);
      expect(await sessionsOf(db, b.accountId)).toBe(1);
      expect(set).toContainEqual(expect.objectContaining({ name: SESSION_COOKIE, value: "", options: expect.objectContaining({ maxAge: 0 }) }));
    });
  });

  test("needs a good session: without one it is signed_out (401) and ends nobody's", async () => {
    await withDb(async (db) => {
      const b = await newAccount(db, "b@example.com");
      await createSession(b.accountId, { db, now: () => NOW });
      for (const cookies of [{}, { [SESSION_COOKIE]: "x".repeat(43) }] as Record<string, string>[]) {
        const { deps } = as(db, cookies);
        const answer = await signOutEverywherePost(post("/api/auth/sign-out-everywhere"), deps);
        expect(answer.status).toBe(401);
        expect((await answer.json()).code).toBe("signed_out");
      }
      expect(await sessionsOf(db, b.accountId)).toBe(1);
    });
  });

  test("is refused from another site and while dark", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "a@example.com");
      const here = await createSession(a.accountId, { db, now: () => NOW });
      const cross = as(db, { [SESSION_COOKIE]: here.token });
      expect((await signOutEverywherePost(post("/api/auth/sign-out-everywhere", { ...SITE, origin: "https://evil.example" }), cross.deps)).status).toBe(400);
      const dark = as(db, { [SESSION_COOKIE]: here.token }, { signIn: false });
      expect((await signOutEverywherePost(post("/api/auth/sign-out-everywhere"), dark.deps)).status).toBe(404);
      expect(await sessionsOf(db, a.accountId)).toBe(1);
    });
  });
});

describe("rate limit", () => {
  test("30 sign-out requests a minute from one address, then too_many", async () => {
    await withDb(async (db) => {
      const limiter = createLimiter();
      for (let i = 0; i < 30; i++) expect((await signOutPost(post("/api/auth/sign-out"), as(db, {}, { limiter }).deps)).status).toBe(200);
      const answer = await signOutPost(post("/api/auth/sign-out"), as(db, {}, { limiter }).deps);
      expect(answer.status).toBe(429);
    });
  });
});

describe("whileSignedIn: a write still in flight when its session ends (section 7)", () => {
  test("runs the write while the session is good", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "a@example.com");
      const here = await createSession(a.accountId, { db, now: () => NOW });
      expect(await whileSignedIn(here.token, { db, now: () => NOW }, async () => "written")).toBe("written");
    });
  });

  test("refuses the write once the session has been signed out, or has ended", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "a@example.com");
      const gone = await createSession(a.accountId, { db, now: () => NOW });
      await db.delete(session).where(eq(session.id, sessionId(gone.token)));
      let ran = false;
      await expect(
        whileSignedIn(gone.token, { db, now: () => NOW }, async () => {
          ran = true;
        }),
      ).rejects.toBeInstanceOf(SignedOutError);
      const ended = await createSession(a.accountId, { db, now: () => NOW });
      const later = new Date(NOW.getTime() + 91 * 86_400_000);
      await expect(whileSignedIn(ended.token, { db, now: () => later }, async () => "late")).rejects.toBeInstanceOf(SignedOutError);
      expect(ran).toBe(false);
    });
  });

  test("a sign-out that comes while the write runs waits for it: the write lands before the session ends, never after", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "a@example.com");
      const here = await createSession(a.accountId, { db, now: () => NOW });
      const order: string[] = [];
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      let started!: () => void;
      const inside = new Promise<void>((r) => (started = r));

      const write = whileSignedIn(here.token, { db, now: () => NOW }, async (tx) => {
        started();
        await held;
        await tx.insert(player).values({});
        order.push("write");
      });
      await inside;
      const { deps } = as(db, { [SESSION_COOKIE]: here.token });
      const signOut = signOutPost(post("/api/auth/sign-out"), deps).then(() => order.push("sign-out"));
      await new Promise((r) => setTimeout(r, 100));
      expect(order).toEqual([]);
      release();
      await Promise.all([write, signOut]);
      expect(order).toEqual(["write", "sign-out"]);
      expect(await validateSession(here.token, { db, now: () => NOW })).toBeNull();
    });
  });

  test("the transaction it gives holds the write: a refusal inside leaves nothing written", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "a@example.com");
      const here = await createSession(a.accountId, { db, now: () => NOW });
      const before = (await db.select({ id: result.id }).from(result)).length;
      await expect(
        whileSignedIn(here.token, { db, now: () => NOW }, async (tx) => {
          await tx.insert(player).values({});
          throw new Error("refused inside");
        }),
      ).rejects.toThrow("refused inside");
      expect((await db.select({ id: player.id }).from(player)).length).toBe(1);
      expect((await db.select({ id: result.id }).from(result)).length).toBe(before);
    });
  });
});
