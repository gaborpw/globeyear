// Accounts and sessions against the database (docs/sign-in-design.md, sections 2, 4 and 8.1): the account and session
// tables' own rules, a session's life (src/server/session.ts), and how a request finds its player, from a session or
// the anonymous cookie (src/server/identity.ts). Several tests are a second account, or an old cookie, trying what it
// must not. Each test has a database of its own (test/db/helpers.ts). Needs Postgres: `docker compose up -d --wait`
// in site/.
import { inspect } from "node:util";
import { eq, sql } from "drizzle-orm";
import postgres from "postgres";
import { beforeAll, describe, expect, test, vi } from "vitest";
import type { Db } from "../../src/server/db/client";
import { account, player, session } from "../../src/server/db/schema";
import { getPlayer } from "../../src/server/identity";
import { PLAYER_COOKIE, getOrCreatePlayer, readPlayer, signPlayer } from "../../src/server/player";
import {
  SESSION_COOKIE,
  SESSION_IDLE_MS,
  SessionStoreError,
  createSession,
  deleteExpiredSessions,
  expiredSessionCookie,
  invalidateAccountSessions,
  invalidateSession,
  sessionId,
  validateSession,
} from "../../src/server/session";
import { cookieJar } from "../cookie-jar";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);

// A test secret, made up for these tests: 40 characters.
const SECRET = "test-secret-for-the-session-db-tests!!!!";
const DAY = 86_400_000;
const T0 = new Date("2027-03-01T12:00:00Z");
const at = (days: number) => new Date(T0.getTime() + days * DAY);

/** An account for `email` with a player of its own, made as sign-up will make one (step 3). */
async function newAccount(db: Db, email: string): Promise<{ accountId: string; playerId: string }> {
  const [p] = await db.insert(player).values({}).returning({ id: player.id });
  const [a] = await db.insert(account).values({ playerId: p.id, email }).returning({ id: account.id });
  return { accountId: a.id, playerId: p.id };
}

/**
 * `db`, but `between` runs once, right after the first SELECT answers and before anything else is sent: another
 * request's write landing between this request's read and its own write.
 */
function afterFirstRead(db: Db, between: () => Promise<void>): Db {
  let fired = false;
  const wrap = (target: object): object =>
    new Proxy(target, {
      get(t, key, receiver) {
        const value: unknown = Reflect.get(t, key, receiver);
        if (typeof value !== "function") return value;
        if (key === "then") {
          return (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) =>
            (value as (...a: unknown[]) => Promise<unknown>)
              .call(t, async (rows: unknown) => {
                if (!fired) {
                  fired = true;
                  await between();
                }
                return rows;
              })
              .then(ok, ko);
        }
        return (...args: unknown[]) => {
          const out: unknown = (value as (...a: unknown[]) => unknown).apply(t, args);
          return typeof out === "object" && out !== null ? wrap(out) : out;
        };
      },
    });
  return new Proxy(db, {
    get(t, key, receiver) {
      const value: unknown = Reflect.get(t, key, receiver);
      if (key === "select") return (...args: unknown[]) => wrap((value as (...a: unknown[]) => object).apply(t, args));
      return value;
    },
  });
}

/** Expects `query` to be refused by Postgres with this SQLSTATE `code` and this constraint's name. */
async function refused(query: PromiseLike<unknown>, code: string, constraint: string): Promise<void> {
  const error = await Promise.resolve(query).then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error, `expected ${constraint} to refuse it`).toBeInstanceOf(Error);
  const cause = (error as Error).cause;
  expect(cause).toBeInstanceOf(postgres.PostgresError);
  expect(cause).toMatchObject({ code, constraint_name: constraint });
}
const UNIQUE = "23505";
const CHECK = "23514";
const FOREIGN_KEY = "23503";

describe("the account table", () => {
  test("one account per player, and one per address", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      await refused(db.insert(account).values({ playerId: a.playerId, email: "other@example.com" }), UNIQUE, "account_player_id_unique");
      const [p] = await db.insert(player).values({}).returning({ id: player.id });
      await refused(db.insert(account).values({ playerId: p.id, email: "ann@example.com" }), UNIQUE, "account_email_unique");
    });
  });

  test("an address is stored lower-cased, with one @ and no spaces, at most 254 characters", async () => {
    await withDb(async (db) => {
      for (const email of ["Ann@example.com", "ann", "@example.com", "ann@", "a nn@example.com", "a@b@c", `${"a".repeat(250)}@b.cd`]) {
        const [p] = await db.insert(player).values({}).returning({ id: player.id });
        await refused(db.insert(account).values({ playerId: p.id, email }), CHECK, "account_email_check");
      }
      await newAccount(db, `${"a".repeat(248)}@b.cd`);
    });
  });

  test("a player that has an account cannot be deleted before the account", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      await refused(db.delete(player).where(eq(player.id, a.playerId)), FOREIGN_KEY, "account_player_id_player_id_fk");
      await db.delete(account).where(eq(account.id, a.accountId));
      await db.delete(player).where(eq(player.id, a.playerId));
    });
  });
});

describe("the session table", () => {
  test("holds a SHA-256 in hex as its id, never anything else", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      for (const id of ["not-a-hash", "A".repeat(64), "a".repeat(63), "a".repeat(43)]) {
        await refused(db.insert(session).values({ id, accountId: a.accountId, createdAt: T0, lastUsedAt: T0, expiresAt: at(1) }), CHECK, "session_id_check");
      }
    });
  });

  test("ends after it starts, and at most 400 days after", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const row = (expiresAt: Date) => ({ id: "b".repeat(64), accountId: a.accountId, createdAt: T0, lastUsedAt: T0, expiresAt });
      await refused(db.insert(session).values(row(T0)), CHECK, "session_expires_check");
      await refused(db.insert(session).values(row(at(400.01))), CHECK, "session_expires_check");
      await db.insert(session).values(row(at(400)));
    });
  });

  test("deleting an account deletes its sessions, and nobody else's", async () => {
    await withDb(async (db) => {
      const ann = await newAccount(db, "ann@example.com");
      const bob = await newAccount(db, "bob@example.com");
      await createSession(ann.accountId, { db, now: () => T0 });
      const kept = await createSession(bob.accountId, { db, now: () => T0 });
      await db.delete(account).where(eq(account.id, ann.accountId));
      expect((await db.select({ id: session.id }).from(session)).map((r) => r.id)).toEqual([sessionId(kept.token)]);
    });
  });
});

describe("a session", () => {
  test("is stored under the SHA-256 of its token: no column of the table holds the token", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const { token, expiresAt } = await createSession(a.accountId, { db, now: () => T0 });
      expect(expiresAt).toEqual(at(90));
      const rows = await db.execute(sql`select * from session`);
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows)).not.toContain(token);
      expect(rows[0]).toMatchObject({ id: sessionId(token), account_id: a.accountId });
    });
  });

  test("a new token every time, even for the same account", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const one = await createSession(a.accountId, { db, now: () => T0 });
      const two = await createSession(a.accountId, { db, now: () => T0 });
      expect(one.token).not.toBe(two.token);
    });
  });

  test("its token names its account and the account's player", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const { token } = await createSession(a.accountId, { db, now: () => T0 });
      expect(await validateSession(token, { db, now: () => at(1) })).toEqual({
        accountId: a.accountId,
        playerId: a.playerId,
        expiresAt: at(91),
      });
    });
  });

  test("an unknown, malformed or missing token names nobody", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const { token } = await createSession(a.accountId, { db, now: () => T0 });
      const flipped = (token[0] === "A" ? "B" : "A") + token.slice(1);
      for (const bad of [undefined, "", flipped, `${token}x`, token.slice(1), sessionId(token), ` ${token}`]) {
        expect(await validateSession(bad, { db, now: () => T0 })).toBeNull();
      }
    });
  });

  test("ends after 90 days unused: the row is deleted when it is next seen", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const { token } = await createSession(a.accountId, { db, now: () => T0 });
      expect(await validateSession(token, { db, now: () => at(90) })).toBeNull();
      expect(await db.select().from(session)).toEqual([]);
      expect(await validateSession(token, { db, now: () => at(1) })).toBeNull();
    });
  });

  test("each day it is used moves its end to 90 days later, written at most once a day", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const { token } = await createSession(a.accountId, { db, now: () => T0 });
      expect((await validateSession(token, { db, now: () => at(0.5) }))?.expiresAt).toEqual(at(90));
      expect((await validateSession(token, { db, now: () => at(60) }))?.expiresAt).toEqual(at(150));
      const [row] = await db.select().from(session);
      expect(row.lastUsedAt).toEqual(at(60));
      expect(row.expiresAt).toEqual(at(150));
      expect(await validateSession(token, { db, now: () => at(149) })).not.toBeNull();
    });
  });

  test("ends 400 days after sign-in however often it is used", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const { token } = await createSession(a.accountId, { db, now: () => T0 });
      for (let day = 30; day < 400; day += 30) {
        expect(await validateSession(token, { db, now: () => at(day) }), `day ${day}`).not.toBeNull();
      }
      expect((await validateSession(token, { db, now: () => at(399) }))?.expiresAt).toEqual(at(400));
      expect(await validateSession(token, { db, now: () => at(400) })).toBeNull();
    });
  });

  test("a deleted account's session names nobody", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const { token } = await createSession(a.accountId, { db, now: () => T0 });
      await db.delete(account).where(eq(account.id, a.accountId));
      expect(await validateSession(token, { db, now: () => T0 })).toBeNull();
    });
  });

  test("once invalidated it names nobody; another session of the same account is kept", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const gone = await createSession(a.accountId, { db, now: () => T0 });
      const kept = await createSession(a.accountId, { db, now: () => T0 });
      await invalidateSession(gone.token, { db });
      expect(await validateSession(gone.token, { db, now: () => T0 })).toBeNull();
      expect(await validateSession(kept.token, { db, now: () => T0 })).not.toBeNull();
    });
  });

  test("invalidating every session of one account leaves another account's sessions alone", async () => {
    await withDb(async (db) => {
      const ann = await newAccount(db, "ann@example.com");
      const bob = await newAccount(db, "bob@example.com");
      const annOne = await createSession(ann.accountId, { db, now: () => T0 });
      const annTwo = await createSession(ann.accountId, { db, now: () => T0 });
      const bobs = await createSession(bob.accountId, { db, now: () => T0 });
      await invalidateAccountSessions(ann.accountId, { db });
      expect(await validateSession(annOne.token, { db, now: () => T0 })).toBeNull();
      expect(await validateSession(annTwo.token, { db, now: () => T0 })).toBeNull();
      expect(await validateSession(bobs.token, { db, now: () => T0 })).toMatchObject({ accountId: bob.accountId });
    });
  });

  test("a session another request just moved forward is not deleted by a request that read its old end", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const { token } = await createSession(a.accountId, { db, now: () => T0 });
      // This request reads the session at its end (day 90); another one, a moment earlier, moved it to day 150.
      const racing = afterFirstRead(db, async () => {
        await db.update(session).set({ expiresAt: at(150) }).where(eq(session.id, sessionId(token)));
      });
      // still good, and as it is used today its end moves on to day 180
      expect(await validateSession(token, { db: racing, now: () => at(90) })).toMatchObject({ accountId: a.accountId, expiresAt: at(180) });
      expect(await db.$count(session)).toBe(1);
    });
  });

  test("overlapping requests move the end once, and never back", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const { token } = await createSession(a.accountId, { db, now: () => T0 });
      // This request (day 2) read the end as day 90; another (day 2.5) moved it to day 92.5 before it wrote.
      const racing = afterFirstRead(db, async () => {
        await db.update(session).set({ lastUsedAt: at(2.5), expiresAt: at(92.5) }).where(eq(session.id, sessionId(token)));
      });
      expect(await validateSession(token, { db: racing, now: () => at(2) })).not.toBeNull();
      const [row] = await db.select().from(session);
      expect(row.expiresAt).toEqual(at(92.5));
      expect(row.lastUsedAt).toEqual(at(2.5));
    });
  });

  test("a database failure is a SessionStoreError that holds neither the token nor its hash, and keeps Postgres's code", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const { token } = await createSession(a.accountId, { db, now: () => T0 });
      await db.execute(sql`drop table session`);
      for (const run of [
        () => validateSession(token, { db, now: () => T0 }),
        () => invalidateSession(token, { db }),
        () => createSession(a.accountId, { db, now: () => T0 }),
      ]) {
        const error = await run().then(
          () => undefined,
          (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(SessionStoreError);
        const shown = `${String(error)} ${JSON.stringify(error)} ${inspect(error, { depth: 10 })}`;
        expect(shown).not.toContain(sessionId(token));
        expect(shown).not.toContain(token);
        expect(shown).not.toContain("params");
        // undefined_table, from the cause chain: what src/server/errors.ts logs
        expect(shown).toContain("42P01");
      }
    });
  });

  test("deleteExpiredSessions removes only the sessions that have ended", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      await createSession(a.accountId, { db, now: () => T0 });
      const fresh = await createSession(a.accountId, { db, now: () => at(50) });
      expect(await deleteExpiredSessions({ db, now: () => at(100) })).toBe(1);
      expect((await db.select({ id: session.id }).from(session)).map((r) => r.id)).toEqual([sessionId(fresh.token)]);
    });
  });
});

describe("getPlayer: the player a request plays as", () => {
  test("with a valid session, the account's player; the session cookie is set again and no player cookie is set", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const { token } = await createSession(a.accountId, { db, now: () => T0 });
      const { jar, set } = cookieJar({ [SESSION_COOKIE]: token });
      expect(await getPlayer({ db, secret: SECRET, cookies: jar, now: () => at(1) })).toEqual({
        id: a.playerId,
        isNew: false,
        accountId: a.accountId,
        sessionToken: token,
      });
      // SameSite=Lax and not partitioned, unlike the player cookie: a session never signs in a frame under another site
      expect(set).toEqual([{ name: SESSION_COOKIE, value: token, options: { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 90 * 86_400 } }]);
    });
  });

  test("with a valid session, an anonymous cookie sent alongside is ignored and makes no player", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const { token } = await createSession(a.accountId, { db, now: () => T0 });
      const anon = await getOrCreatePlayer({ db, secret: SECRET, cookies: cookieJar().jar });
      const { jar } = cookieJar({ [SESSION_COOKIE]: token, [PLAYER_COOKIE]: signPlayer(anon.id, SECRET) });
      expect((await getPlayer({ db, secret: SECRET, cookies: jar, now: () => T0 })).id).toBe(a.playerId);
      expect(await db.$count(player)).toBe(2);
    });
  });

  test("while sign-in is off, a good session signs nobody in, and its cookie is left as it is", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const { token } = await createSession(a.accountId, { db, now: () => T0 });
      const { jar, set } = cookieJar({ [SESSION_COOKIE]: token });
      const found = await getPlayer({ db, secret: SECRET, cookies: jar, now: () => T0, signIn: false });
      expect(found).toMatchObject({ isNew: true, accountId: null, sessionToken: null });
      expect(found.id).not.toBe(a.playerId);
      expect(set.map((s) => s.name)).toEqual([PLAYER_COOKIE]);
      // and on again, the same cookie signs in
      const again = cookieJar({ [SESSION_COOKIE]: token });
      expect((await getPlayer({ db, secret: SECRET, cookies: again.jar, now: () => T0, signIn: true })).accountId).toBe(a.accountId);
    });
  });

  test("with no session, the anonymous player as before, and no account", async () => {
    await withDb(async (db) => {
      const { jar, set } = cookieJar();
      const found = await getPlayer({ db, secret: SECRET, cookies: jar, now: () => T0 });
      expect(found).toMatchObject({ isNew: true, accountId: null });
      expect(set.map((s) => s.name)).toEqual([PLAYER_COOKIE]);
      expect(readPlayer(set[0].value, SECRET)).toBe(found.id);
    });
  });

  test("a session cookie that names nobody is expired, and the request plays as the anonymous player", async () => {
    await withDb(async (db) => {
      const anon = await getOrCreatePlayer({ db, secret: SECRET, cookies: cookieJar().jar });
      const a = await newAccount(db, "ann@example.com");
      const { token } = await createSession(a.accountId, { db, now: () => T0 });
      await invalidateSession(token, { db });
      const { jar, set } = cookieJar({ [SESSION_COOKIE]: token, [PLAYER_COOKIE]: signPlayer(anon.id, SECRET) });
      expect(await getPlayer({ db, secret: SECRET, cookies: jar, now: () => T0 })).toEqual({ id: anon.id, isNew: false, accountId: null, sessionToken: null });
      expect(set[0]).toEqual({ name: SESSION_COOKIE, value: "", options: expiredSessionCookie() });
    });
  });

  test("an anonymous cookie that names an account's player is treated as no cookie: a new empty player, never the account's", async () => {
    await withDb(async (db) => {
      // An old copy of a device's anonymous cookie, kept from before sign-up (section 6.3), modelled by signing the
      // account's player id: it must never reach the account without a session.
      const a = await newAccount(db, "ann@example.com");
      const { jar, set } = cookieJar({ [PLAYER_COOKIE]: signPlayer(a.playerId, SECRET) });
      const found = await getPlayer({ db, secret: SECRET, cookies: jar, now: () => T0 });
      expect(found.id).not.toBe(a.playerId);
      expect(found).toMatchObject({ isNew: true, accountId: null });
      expect(readPlayer(set[set.length - 1].value, SECRET)).toBe(found.id);
    });
  });

  test("getOrCreatePlayer on its own refuses an account's player from the anonymous cookie too", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const { jar } = cookieJar({ [PLAYER_COOKIE]: signPlayer(a.playerId, SECRET) });
      const found = await getOrCreatePlayer({ db, secret: SECRET, cookies: jar });
      expect(found.id).not.toBe(a.playerId);
      expect(found.isNew).toBe(true);
    });
  });

  test("one account's session never yields another account's player", async () => {
    await withDb(async (db) => {
      const ann = await newAccount(db, "ann@example.com");
      const bob = await newAccount(db, "bob@example.com");
      const annToken = (await createSession(ann.accountId, { db, now: () => T0 })).token;
      // Bob's player id in the anonymous cookie, with Ann's session: Ann's player, and Bob's is never reached.
      const { jar } = cookieJar({ [SESSION_COOKIE]: annToken, [PLAYER_COOKIE]: signPlayer(bob.playerId, SECRET) });
      expect(await getPlayer({ db, secret: SECRET, cookies: jar, now: () => T0 })).toEqual({
        id: ann.playerId,
        isNew: false,
        accountId: ann.accountId,
        sessionToken: annToken,
      });
    });
  });

  test("a session past its end is expired and the request plays anonymously", async () => {
    await withDb(async (db) => {
      const a = await newAccount(db, "ann@example.com");
      const { token } = await createSession(a.accountId, { db, now: () => T0 });
      const { jar, set } = cookieJar({ [SESSION_COOKIE]: token });
      const found = await getPlayer({ db, secret: SECRET, cookies: jar, now: () => at(SESSION_IDLE_MS / DAY + 1) });
      expect(found.id).not.toBe(a.playerId);
      expect(found.accountId).toBeNull();
      expect(set[0]).toEqual({ name: SESSION_COOKIE, value: "", options: expiredSessionCookie() });
    });
  });

  test("checks the secret before reading a cookie or the database, as getOrCreatePlayer does", async () => {
    const { jar } = cookieJar();
    const read = vi.spyOn(jar, "get");
    const dbRead = vi.fn();
    const deps = { secret: "short", cookies: jar, get db(): Db | undefined {
      dbRead();
      return undefined;
    } };
    await expect(getPlayer(deps)).rejects.toThrow("PLAYER_COOKIE_SECRET is under 32 characters");
    expect(read).not.toHaveBeenCalled();
    expect(dbRead).not.toHaveBeenCalled();
  });
});
