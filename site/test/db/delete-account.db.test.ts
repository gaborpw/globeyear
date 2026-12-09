// Deleting an account (src/server/delete-account.ts and the routes in src/server/auth-api.ts; docs/sign-in-design.md,
// section 9), against the database: what goes, what stays, and the fresh proof it needs. Most tests try what must not
// work: a stolen session alone, a sign-in code, another account's code, no DELETE, a sixth try, an expired code, another
// site, sign-in dark. Each test has a database of its own (test/db/helpers.ts). Needs Postgres: `docker compose up -d
// --wait` in site/.
import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { codePost, deleteAccountPost, deleteCodePost, verifyPost } from "../../src/server/auth-api";
import type { AuthDeps } from "../../src/server/auth-api";
import type { Db } from "../../src/server/db/client";
import { account, authLimit, loginCode, player, puzzle, randomSet, result, session } from "../../src/server/db/schema";
import { getPlayer } from "../../src/server/identity";
import { SIGN_IN_LIMITS, codeHash, limitKey } from "../../src/server/login-code";
import type { Mail } from "../../src/server/mail";
import { MailError } from "../../src/server/mail";
import { createLimiter } from "../../src/server/ratelimit";
import { SESSION_COOKIE, createSession, validateSession } from "../../src/server/session";
import { cookieJar } from "../cookie-jar";
import { viaRailway } from "../forwarded-for";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);
afterEach(() => vi.restoreAllMocks());

// A test secret, made up for these tests: 40 characters.
const SECRET = "test-secret-for-the-delete-db-tests!!!!!";
const T0 = new Date("2027-03-01T12:00:00Z");
const minutes = (n: number) => new Date(T0.getTime() + n * 60_000);
const SITE = { host: "globeyear.example", "content-type": "application/json", origin: "https://globeyear.example", "sec-fetch-site": "same-origin" };
const MAP = "m0f3a5c7e9b1d";

function post(path: string, body: unknown = {}, headers: Record<string, string> = SITE, ip = "203.0.113.9"): Request {
  return new Request(`https://globeyear.example${path}`, {
    method: "POST",
    headers: { "x-forwarded-for": viaRailway(ip), ...headers },
    body: JSON.stringify(body),
  });
}

/** A mailbox standing in for Resend: every email sent, and the code in the last one to each address. */
function mailbox() {
  const sent: Mail[] = [];
  const send = vi.fn(async (mail: Mail) => {
    sent.push(mail);
  });
  const codeFor = (to: string) => {
    const last = sent.filter((m) => m.to === to && /\b\d{6}\b/.test(m.text)).at(-1);
    const match = last?.text.match(/\b(\d{6})\b/);
    if (!match) throw new Error(`no code sent to ${to}`);
    return match[1];
  };
  return { sent, send, codeFor };
}

/** An account for `email` with a player, and a session on one browser. */
async function newAccount(db: Db, email: string): Promise<{ accountId: string; playerId: string; token: string }> {
  const [p] = await db.insert(player).values({}).returning({ id: player.id });
  const [a] = await db.insert(account).values({ playerId: p.id, email }).returning({ id: account.id });
  const { token } = await createSession(a.id, { db, now: () => T0 });
  return { accountId: a.id, playerId: p.id, token };
}

/** A random puzzle owned by `owner`, and `owner`'s result on it. */
async function randomGame(db: Db, owner: string): Promise<{ puzzleId: string; resultId: string }> {
  const [p] = await db.insert(puzzle).values({ kind: "random", mapId: MAP, year: 1962, viewLon: -40, viewLat: 5, playerId: owner }).returning({ id: puzzle.id });
  return { puzzleId: p.id, resultId: await resultOn(db, owner, p.id) };
}

async function resultOn(db: Db, playerId: string, puzzleId: string): Promise<string> {
  const [r] = await db
    .insert(result)
    .values({ playerId, puzzleId, guessYear: 1960, distance: 2, score: 90, localDate: "2027-02-28", tookMs: 4000 })
    .returning({ id: result.id });
  return r.id;
}

/** A browser holding `cookies`; its deps have this database, the mailbox, sign-in on and the clock at `now`. */
function browser(db: Db, box: ReturnType<typeof mailbox>, cookies: Record<string, string> = {}, over: Partial<AuthDeps> = {}, now: () => Date = () => T0) {
  const { jar, set } = cookieJar(cookies);
  const deps: AuthDeps = { db, secret: SECRET, cookies: jar, now, limiter: createLimiter(), signIn: true, send: box.send, ...over };
  return { deps, set };
}

const askDeleteCode = (deps: AuthDeps, headers = SITE) => deleteCodePost(post("/api/auth/delete-code", {}, headers), deps);
const remove = (deps: AuthDeps, code: string, confirm: unknown = "DELETE", headers = SITE) =>
  deleteAccountPost(post("/api/auth/delete", { code, confirm }, headers), deps);

async function accountExists(db: Db, id: string): Promise<boolean> {
  return (await db.select({ id: account.id }).from(account).where(eq(account.id, id))).length === 1;
}

/** A wrong code for `right`: the same length, never equal to it. */
const wrong = (right: string) => (right === "000000" ? "000001" : "000000");

describe("the deletion code", () => {
  test("is bound to its purpose: the same address and digits hash differently for sign-in and for deletion", () => {
    expect(codeHash("a@example.com", "123456", SECRET, "delete")).not.toBe(codeHash("a@example.com", "123456", SECRET, "sign-in"));
    // and the sign-in hash is the one codes were first stored under
    expect(codeHash("a@example.com", "123456", SECRET)).toBe(codeHash("a@example.com", "123456", SECRET, "sign-in"));
  });

  test("goes only to the signed-in account's own address, whatever the request's body says", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      const { deps } = browser(db, box, { [SESSION_COOKIE]: a.token });

      const answer = await deleteCodePost(post("/api/auth/delete-code", { email: "b@example.com" }), deps);

      expect(answer.status).toBe(200);
      expect(await answer.json()).toEqual({ sent: true });
      expect(box.sent.map((m) => m.to)).toEqual(["a@example.com"]);
      expect(box.sent[0].subject).not.toMatch(/\d{6}/);
      expect(box.sent[0].text).toContain("DELETE");
    });
  });

  test("needs a good session: without one, or with an ended one, it is signed_out and sends nothing", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      await db.delete(session).where(eq(session.accountId, a.accountId));
      for (const cookies of [{}, { [SESSION_COOKIE]: a.token }, { [SESSION_COOKIE]: "x".repeat(43) }] as Record<string, string>[]) {
        const { deps } = browser(db, box, cookies);
        const answer = await askDeleteCode(deps);
        expect(answer.status).toBe(401);
        expect((await answer.json()).code).toBe("signed_out");
      }
      expect(box.sent).toEqual([]);
    });
  });

  test("is counted under the account: past 3 in 15 minutes, too_many and no email", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      const { deps } = browser(db, box, { [SESSION_COOKIE]: a.token });
      for (let i = 0; i < SIGN_IN_LIMITS.addressShort.max; i++) expect((await askDeleteCode(deps)).status).toBe(200);
      const answer = await askDeleteCode(deps);
      expect(answer.status).toBe(429);
      expect(box.sent).toHaveLength(SIGN_IN_LIMITS.addressShort.max);
    });
  });
});

describe("nobody else can block a deletion", () => {
  test("sign-in codes asked for the address, up to its limit, neither stop a deletion code nor end one on its way", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      const { deps } = browser(db, box, { [SESSION_COOKIE]: a.token });
      expect((await askDeleteCode(deps)).status).toBe(200);
      const deleteCode = box.codeFor("a@example.com");

      // someone else, signed out, asks for every sign-in code the address may have today, from many client addresses
      for (let i = 0; i < SIGN_IN_LIMITS.addressDay.max + 2; i++) {
        const stranger = browser(db, box);
        const answer = await codePost(post("/api/auth/code", { email: "a@example.com" }, SITE, `198.51.100.${i + 1}`), stranger.deps);
        expect(answer.status).toBe(200);
      }

      // the deletion code sent before is still good: the sign-in codes did not end it
      expect((await remove(deps, deleteCode)).status).toBe(200);
      expect(await accountExists(db, a.accountId)).toBe(false);
    });
  });

  test("wrong sign-in codes tried against the address use none of the deletion code's tries", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      const { deps } = browser(db, box, { [SESSION_COOKIE]: a.token });
      expect((await askDeleteCode(deps)).status).toBe(200);
      const deleteCode = box.codeFor("a@example.com");
      // a stranger asks for a sign-in code for the address, then guesses it wrong until it is used up
      expect((await codePost(post("/api/auth/code", { email: "a@example.com" }, SITE, "198.51.100.1"), browser(db, box).deps)).status).toBe(200);
      for (let i = 0; i < 6; i++) {
        await verifyPost(post("/api/auth/verify", { email: "a@example.com", code: wrong(deleteCode) }, SITE, "198.51.100.2"), browser(db, box).deps);
      }
      const [row] = await db.select({ attempts: loginCode.attempts }).from(loginCode).where(and(eq(loginCode.email, "a@example.com"), eq(loginCode.purpose, "delete")));
      expect(row.attempts).toBe(0);
      expect((await remove(deps, deleteCode)).status).toBe(200);
    });
  });

  test("an address flooded with sign-in code requests can still be sent a deletion code", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const b = await newAccount(db, "b@example.com");
      for (let i = 0; i < SIGN_IN_LIMITS.addressDay.max + 2; i++) {
        await codePost(post("/api/auth/code", { email: "b@example.com" }, SITE, `198.51.100.${i + 1}`), browser(db, box).deps);
      }
      const before = box.sent.length;
      const answer = await askDeleteCode(browser(db, box, { [SESSION_COOKIE]: b.token }).deps);
      expect(answer.status).toBe(200);
      expect(box.sent).toHaveLength(before + 1);
      expect(box.sent.at(-1)!.subject).toMatch(/delete/i);
    });
  });
});

describe("deleting an account", () => {
  test("deletes the account, its sessions everywhere, its codes and limits, its player, results and sets; keeps the rest", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      const elsewhere = await createSession(a.accountId, { db, now: () => T0 });
      const b = await newAccount(db, "b@example.com");
      const mine = await randomGame(db, a.playerId);
      const theirs = await resultOn(db, b.playerId, mine.puzzleId); // b played a's random puzzle
      const bOwn = await randomGame(db, b.playerId);
      const [set] = await db.insert(randomSet).values({ playerId: a.playerId, era: "modern" }).returning({ id: randomSet.id });
      const { deps, set: cookiesSet } = browser(db, box, { [SESSION_COOKIE]: a.token });
      // both addresses ask for a sign-in code first, so each has a code and its address counters
      for (const email of ["a@example.com", "b@example.com"]) {
        expect((await codePost(post("/api/auth/code", { email }), browser(db, box).deps)).status).toBe(200);
      }
      const counters = async (email: string) =>
        (await Promise.all(["address-short", "address-day"].map((kind) => db.select().from(authLimit).where(eq(authLimit.key, limitKey(kind, email, SECRET)))))).flat();
      const codes = async (email: string) => db.select().from(loginCode).where(eq(loginCode.email, email));
      // there is something to delete, and something of b's that must stay
      for (const email of ["a@example.com", "b@example.com"]) {
        expect(await counters(email)).toHaveLength(2);
        expect(await codes(email)).toHaveLength(1);
      }

      expect((await askDeleteCode(deps)).status).toBe(200);
      const answer = await remove(deps, box.codeFor("a@example.com"));

      expect(answer.status).toBe(200);
      expect(await answer.json()).toEqual({ deleted: true });
      expect(answer.headers.get("cache-control")).toBe("private, no-store");
      expect(await accountExists(db, a.accountId)).toBe(false);
      expect(await db.select().from(player).where(eq(player.id, a.playerId))).toEqual([]);
      expect(await db.select().from(session).where(eq(session.accountId, a.accountId))).toEqual([]);
      expect(await validateSession(elsewhere.token, { db, now: () => T0 })).toBeNull();
      expect(await db.select().from(result).where(eq(result.playerId, a.playerId))).toEqual([]);
      expect(await db.select().from(randomSet).where(eq(randomSet.id, set.id))).toEqual([]);
      expect(await codes("a@example.com")).toEqual([]);
      expect(await counters("a@example.com")).toEqual([]);
      // b's code and counters stay
      expect(await codes("b@example.com")).toHaveLength(1);
      expect(await counters("b@example.com")).toHaveLength(2);
      for (const kind of ["delete-short", "delete-day"]) {
        expect(await db.select().from(authLimit).where(eq(authLimit.key, limitKey(kind, a.accountId, SECRET)))).toEqual([]);
      }
      // the random puzzle stays, with no owner, and so does b's result on it; b is untouched
      const [kept] = await db.select({ playerId: puzzle.playerId }).from(puzzle).where(eq(puzzle.id, mine.puzzleId));
      expect(kept).toEqual({ playerId: null });
      expect(await db.select({ id: result.id }).from(result).where(eq(result.playerId, b.playerId))).toEqual(
        expect.arrayContaining([{ id: theirs }, { id: bOwn.resultId }]),
      );
      expect(await accountExists(db, b.accountId)).toBe(true);
      expect(await validateSession(b.token, { db, now: () => T0 })).not.toBeNull();

      // this browser's cookie is expired, and the last email confirms it, without a code
      expect(cookiesSet).toContainEqual(expect.objectContaining({ name: SESSION_COOKIE, value: "", options: expect.objectContaining({ maxAge: 0 }) }));
      const last = box.sent.at(-1)!;
      expect(last.to).toBe("a@example.com");
      expect(last.subject).toMatch(/deleted/i);
      expect(last.text).not.toMatch(/\b\d{6}\b/);

      // the browser now plays as a new, empty anonymous player
      const { jar } = cookieJar({ [SESSION_COOKIE]: a.token });
      const next = await getPlayer({ db, secret: SECRET, cookies: jar, now: () => T0 });
      expect(next).toMatchObject({ isNew: true, accountId: null });
    });
  });

  test("a session alone cannot delete: a wrong code, no code asked for, or a sign-in code is wrong_code", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      const { deps } = browser(db, box, { [SESSION_COOKIE]: a.token });

      expect((await (await remove(deps, "123456")).json()).code).toBe("wrong_code");

      // a sign-in code for the same address, asked for in the open, cannot delete
      expect((await codePost(post("/api/auth/code", { email: "a@example.com" }), browser(db, box).deps)).status).toBe(200);
      const signInCode = box.codeFor("a@example.com");
      const answer = await remove(deps, signInCode);
      expect(answer.status).toBe(400);
      expect((await answer.json()).code).toBe("wrong_code");

      expect((await askDeleteCode(deps)).status).toBe(200);
      const deleteCode = box.codeFor("a@example.com");
      expect((await remove(deps, wrong(deleteCode))).status).toBe(400);
      expect(await accountExists(db, a.accountId)).toBe(true);
      expect(await validateSession(a.token, { db, now: () => T0 })).not.toBeNull();
    });
  });

  test("a deletion code cannot sign in", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      const { deps } = browser(db, box, { [SESSION_COOKIE]: a.token });
      expect((await askDeleteCode(deps)).status).toBe(200);

      const elsewhere = browser(db, box);
      const answer = await verifyPost(post("/api/auth/verify", { email: "a@example.com", code: box.codeFor("a@example.com") }), elsewhere.deps);
      expect(answer.status).toBe(400);
      expect((await answer.json()).code).toBe("wrong_code");
      expect(elsewhere.set).toEqual([]);
    });
  });

  test("needs DELETE typed exactly; without it nothing is checked or deleted, and the code still works", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      const { deps } = browser(db, box, { [SESSION_COOKIE]: a.token });
      expect((await askDeleteCode(deps)).status).toBe(200);
      const code = box.codeFor("a@example.com");
      // no confirm at all (the helper's default would fill one in, so the body is written here)
      const bare = await deleteAccountPost(post("/api/auth/delete", { code }), deps);
      expect(bare.status).toBe(400);
      expect((await bare.json()).code).toBe("bad_request");
      for (const confirm of ["", "delete", "Delete", " DELETE", "DELETE ", true, null]) {
        const answer = await remove(deps, code, confirm);
        expect(answer.status, String(confirm)).toBe(400);
        expect((await answer.json()).code).toBe("bad_request");
      }
      expect(await accountExists(db, a.accountId)).toBe(true);
      const [row] = await db.select({ attempts: loginCode.attempts }).from(loginCode).where(eq(loginCode.email, "a@example.com"));
      expect(row.attempts).toBe(0);
      expect((await remove(deps, code)).status).toBe(200);
    });
  });

  test("another account cannot delete it: b's session with a's code is wrong_code, and a stays", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      const b = await newAccount(db, "b@example.com");
      const asA = browser(db, box, { [SESSION_COOKIE]: a.token });
      const asB = browser(db, box, { [SESSION_COOKIE]: b.token });
      expect((await askDeleteCode(asA.deps)).status).toBe(200);

      const answer = await remove(asB.deps, box.codeFor("a@example.com"));
      expect(answer.status).toBe(400);
      expect((await answer.json()).code).toBe("wrong_code");
      expect(await accountExists(db, a.accountId)).toBe(true);
      expect(await accountExists(db, b.accountId)).toBe(true);
      // and a's code still deletes only a
      expect((await remove(asA.deps, box.codeFor("a@example.com"))).status).toBe(200);
      expect(await accountExists(db, a.accountId)).toBe(false);
      expect(await accountExists(db, b.accountId)).toBe(true);
    });
  });

  test("allows five tries: after five wrong codes the right one is wrong_code too", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      const { deps } = browser(db, box, { [SESSION_COOKIE]: a.token });
      expect((await askDeleteCode(deps)).status).toBe(200);
      const code = box.codeFor("a@example.com");
      for (let i = 0; i < 5; i++) expect((await remove(deps, wrong(code))).status).toBe(400);
      expect((await remove(deps, code)).status).toBe(400);
      expect(await accountExists(db, a.accountId)).toBe(true);
    });
  });

  test("a code over 10 minutes old is wrong_code", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      expect((await askDeleteCode(browser(db, box, { [SESSION_COOKIE]: a.token }).deps)).status).toBe(200);
      const later = browser(db, box, { [SESSION_COOKIE]: a.token }, {}, () => minutes(11));
      expect((await remove(later.deps, box.codeFor("a@example.com"))).status).toBe(400);
      expect(await accountExists(db, a.accountId)).toBe(true);
    });
  });

  test("without a good session it is signed_out, even with the right code", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      expect((await askDeleteCode(browser(db, box, { [SESSION_COOKIE]: a.token }).deps)).status).toBe(200);
      const answer = await remove(browser(db, box).deps, box.codeFor("a@example.com"));
      expect(answer.status).toBe(401);
      expect(await accountExists(db, a.accountId)).toBe(true);
    });
  });

  test("the address can sign up again afterwards, as a new, empty account", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      await randomGame(db, a.playerId);
      const { deps } = browser(db, box, { [SESSION_COOKIE]: a.token });
      expect((await askDeleteCode(deps)).status).toBe(200);
      expect((await remove(deps, box.codeFor("a@example.com"))).status).toBe(200);

      const fresh = browser(db, box);
      expect((await codePost(post("/api/auth/code", { email: "a@example.com" }), fresh.deps)).status).toBe(200);
      const answer = await verifyPost(post("/api/auth/verify", { email: "a@example.com", code: box.codeFor("a@example.com") }), fresh.deps);
      expect(await answer.json()).toEqual({ signedIn: true, created: true, joined: 0 });
      const [again] = await db.select().from(account).where(eq(account.email, "a@example.com"));
      expect(again.id).not.toBe(a.accountId);
      expect(await db.select().from(result).where(eq(result.playerId, again.playerId))).toEqual([]);
    });
  });

  test("still deletes when the confirmation email fails, and logs it without the address", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      const { deps } = browser(db, box, { [SESSION_COOKIE]: a.token });
      expect((await askDeleteCode(deps)).status).toBe(200);
      const code = box.codeFor("a@example.com");
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const failing = { ...deps, send: async () => Promise.reject(new MailError("unreachable")) };

      const answer = await remove(failing, code);

      expect(answer.status).toBe(200);
      expect(await accountExists(db, a.accountId)).toBe(false);
      expect(logged).toHaveBeenCalled();
      expect(JSON.stringify(logged.mock.calls)).not.toContain("a@example.com");
    });
  });

  test("is refused from another site, over http, without JSON, or cross-site by Sec-Fetch-Site", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      const { deps } = browser(db, box, { [SESSION_COOKIE]: a.token });
      expect((await askDeleteCode(deps)).status).toBe(200);
      const code = box.codeFor("a@example.com");
      for (const headers of [
        { ...SITE, origin: "https://evil.example" },
        { ...SITE, origin: "http://globeyear.example" },
        { ...SITE, "content-type": "text/plain" },
        { ...SITE, "sec-fetch-site": "cross-site" },
      ]) {
        expect((await askDeleteCode(deps, headers)).status, JSON.stringify(headers)).toBe(400);
        expect((await remove(deps, code, "DELETE", headers)).status, JSON.stringify(headers)).toBe(400);
      }
      expect(await accountExists(db, a.accountId)).toBe(true);
      expect(box.sent).toHaveLength(1);
    });
  });

  test("both routes refuse a body over 2 KB, though delete-code needs nothing in it, and send or delete nothing", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      const { deps } = browser(db, box, { [SESSION_COOKIE]: a.token });
      const big = { pad: "x".repeat(2100) };
      const askAnswer = await deleteCodePost(post("/api/auth/delete-code", big), deps);
      expect(askAnswer.status).toBe(400);
      expect((await askAnswer.json()).code).toBe("bad_request");
      expect(box.sent).toEqual([]);
      const removeAnswer = await deleteAccountPost(post("/api/auth/delete", { code: "123456", confirm: "DELETE", ...big }), deps);
      expect(removeAnswer.status).toBe(400);
      expect(await accountExists(db, a.accountId)).toBe(true);
    });
  });

  test("both routes answer 404 and do nothing while sign-in is dark", async () => {
    await withDb(async (db) => {
      const box = mailbox();
      const a = await newAccount(db, "a@example.com");
      const { deps, set } = browser(db, box, { [SESSION_COOKIE]: a.token }, { signIn: false });
      for (const answer of [await askDeleteCode(deps), await remove(deps, "123456")]) {
        expect(answer.status).toBe(404);
        expect(await answer.text()).toBe("");
      }
      expect(set).toEqual([]);
      expect(box.sent).toEqual([]);
      expect(await accountExists(db, a.accountId)).toBe(true);
    });
  });
});
