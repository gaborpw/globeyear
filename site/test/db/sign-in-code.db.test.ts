// The emailed sign-in code (src/server/login-code.ts and the routes in src/server/auth-api.ts; docs/sign-in-design.md,
// sections 3.1 and 5), against the database: asking for a code, checking it, its limits, and the answers that must not
// say anything about an address. Most tests try what must not work: another address's code, a sixth try, racing
// tries, a spent or expired code, a flood of requests. Each test has a database of its own (test/db/helpers.ts).
// Needs Postgres: `docker compose up -d --wait` in site/.
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { codePost, verifyPost } from "../../src/server/auth-api";
import type { AuthDeps } from "../../src/server/auth-api";
import type { Db } from "../../src/server/db/client";
import { account, authLimit, loginCode, player, session } from "../../src/server/db/schema";
import { CODE_TTL_MS, SIGN_IN_LIMITS, checkCode, codeHash, ipNetwork, issueCode, newCode, sweep } from "../../src/server/login-code";
import type { Mail } from "../../src/server/mail";
import { MailError } from "../../src/server/mail";
import { createLimiter } from "../../src/server/ratelimit";
import { SESSION_COOKIE, createSession, sessionId, validateSession } from "../../src/server/session";
import { cookieJar } from "../cookie-jar";
import { viaRailway } from "../forwarded-for";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);
afterEach(() => vi.restoreAllMocks());

// A test secret, made up for these tests: 40 characters.
const SECRET = "test-secret-for-the-login-code-db-tests!";
const T0 = new Date("2027-03-01T12:00:00Z");
const minutes = (n: number) => new Date(T0.getTime() + n * 60_000);
const SITE = { host: "globeyear.example", "content-type": "application/json", origin: "https://globeyear.example", "sec-fetch-site": "same-origin" };

/** A request from client address `ip`, as Railway's edge would forward it. */
function post(path: string, body: unknown, ip = "203.0.113.9", headers: Record<string, string> = SITE): Request {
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
    const last = sent.filter((m) => m.to === to).at(-1);
    const match = last?.text.match(/\b(\d{6})\b/);
    if (!match) throw new Error(`no code sent to ${to}`);
    return match[1];
  };
  return { sent, send, codeFor };
}

/** The handlers' deps: this database, a fresh in-memory limiter, sign-in on, the mailbox's sender, the clock at `now`. */
function setup(db: Db, box = mailbox(), now: () => Date = () => T0) {
  const browser = (cookies: Record<string, string> = {}, over: Partial<AuthDeps> = {}) => {
    const { jar, set } = cookieJar(cookies);
    const deps: AuthDeps = { db, secret: SECRET, cookies: jar, now, limiter: createLimiter(), signIn: true, send: box.send, ...over };
    return { deps, set };
  };
  return { box, browser };
}

async function askCode(db: Db, deps: AuthDeps, email: string, ip?: string): Promise<Response> {
  return codePost(post("/api/auth/code", { email }, ip), deps);
}

async function verify(deps: AuthDeps, email: string, code: string, ip?: string): Promise<Response> {
  return verifyPost(post("/api/auth/verify", { email, code }, ip), deps);
}

describe("the code", () => {
  test("is six digits from a cryptographic source, each one in turn", () => {
    const codes = Array.from({ length: 2000 }, newCode);
    for (const c of codes) expect(c).toMatch(/^\d{6}$/);
    // 2,000 draws from a million repeat about twice on average; 50 repeats would take a broken source, not bad luck
    expect(new Set(codes).size).toBeGreaterThan(1950);
    // leading zeros are kept: a code is text, not a number
    expect(codes.some((c) => c.startsWith("0"))).toBe(true);
  });

  test("is stored as an HMAC bound to the address it was sent to, never in plain text", () => {
    const h = codeHash("a@example.com", "123456", SECRET);
    expect(h).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(h).not.toContain("123456");
    expect(codeHash("b@example.com", "123456", SECRET)).not.toBe(h);
    expect(codeHash("a@example.com", "123457", SECRET)).not.toBe(h);
  });
});

describe("POST /api/auth/code", () => {
  test("emails a code to the address, lower-cased and trimmed, and stores only its HMAC", async () => {
    await withDb(async (db) => {
      const { box, browser } = setup(db);
      const answer = await askCode(db, browser().deps, "  Ann@Example.COM ");
      expect(answer.status).toBe(200);
      expect(await answer.json()).toEqual({ sent: true });
      expect(box.sent).toHaveLength(1);
      expect(box.sent[0].to).toBe("ann@example.com");
      expect(box.sent[0].subject).not.toMatch(/\d{6}/);
      const code = box.codeFor("ann@example.com");
      const [row] = await db.select().from(loginCode);
      expect(row.email).toBe("ann@example.com");
      expect(row.codeHash).toBe(codeHash("ann@example.com", code, SECRET));
      expect(JSON.stringify(row)).not.toContain(code);
      expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(CODE_TTL_MS);
    });
  });

  test("refuses what is not an address, before anything is counted or sent", async () => {
    await withDb(async (db) => {
      const { box, browser } = setup(db);
      for (const email of ["", "no-at-sign", "a@b@c", "a b@example.com", `${"a".repeat(250)}@example.com`, 42]) {
        const answer = await codePost(post("/api/auth/code", { email }), browser().deps);
        expect(answer.status, JSON.stringify(email)).toBe(400);
      }
      expect(box.sent).toEqual([]);
      expect(await db.select().from(authLimit)).toEqual([]);
    });
  });

  test("a new code for the same address ends the old one", async () => {
    await withDb(async (db) => {
      const { box, browser } = setup(db);
      await askCode(db, browser().deps, "ann@example.com");
      const first = box.codeFor("ann@example.com");
      await askCode(db, browser().deps, "ann@example.com");
      const second = box.codeFor("ann@example.com");
      if (first !== second) expect((await verify(browser().deps, "ann@example.com", first)).status).toBe(400);
      expect((await verify(browser().deps, "ann@example.com", second)).status).toBe(200);
    });
  });

  test("codes for sign-in and for deletion are kept apart: a new one of one kind leaves the other good", async () => {
    await withDb(async (db) => {
      const deps = { db, secret: SECRET, now: () => T0 };
      const forDelete = await issueCode("ann@example.com", deps, "delete");
      const forSignIn = await issueCode("ann@example.com", deps, "sign-in");
      // each checks only as its own kind
      if (forDelete !== forSignIn) expect(await checkCode("ann@example.com", forDelete, deps, "sign-in")).toBe(false);
      expect(await checkCode("ann@example.com", forDelete, deps, "delete")).toBe(true);
      expect(await checkCode("ann@example.com", forSignIn, deps, "sign-in")).toBe(true);
      const rows = await db.select({ purpose: loginCode.purpose }).from(loginCode).where(eq(loginCode.email, "ann@example.com"));
      expect(rows.map((r) => r.purpose).sort()).toEqual(["delete", "sign-in"]);
    });
  });

  test("an address gets 3 codes per 15 minutes; past that the answer is the same and nothing is sent", async () => {
    await withDb(async (db) => {
      const { box, browser } = setup(db);
      const answers = [];
      // from different client addresses, so only the per-address limit applies
      for (let i = 0; i < 5; i++) answers.push(await askCode(db, browser().deps, "ann@example.com", `203.0.113.${i + 1}`));
      for (const a of answers) {
        expect(a.status).toBe(200);
        expect(await a.json()).toEqual({ sent: true });
      }
      expect(box.sent).toHaveLength(3);
    });
  });

  test("an address gets 10 codes a day, even spread over 15-minute windows", async () => {
    await withDb(async (db) => {
      let now = T0;
      const { box, browser } = setup(db, mailbox(), () => now);
      for (let i = 0; i < 12; i++) {
        now = minutes(20 * i);
        await askCode(db, browser().deps, "ann@example.com", `203.0.113.${i + 1}`);
      }
      expect(box.sent).toHaveLength(10);
    });
  });

  test("one client address may ask 10 times an hour, then too_many; another address is unaffected", async () => {
    await withDb(async (db) => {
      const { box, browser } = setup(db);
      for (let i = 0; i < 10; i++) expect((await askCode(db, browser().deps, `p${i}@example.com`, "198.51.100.7")).status).toBe(200);
      expect((await askCode(db, browser().deps, "p10@example.com", "198.51.100.7")).status).toBe(429);
      expect((await askCode(db, browser().deps, "other@example.com", "198.51.100.8")).status).toBe(200);
      expect(box.sent).toHaveLength(11);
    });
  });

  test("one client network may ask for 20 codes a day, across hours; an IPv6 client counts by its /48", async () => {
    await withDb(async (db) => {
      let now = T0;
      const { box, browser } = setup(db, mailbox(), () => now);
      for (let i = 0; i < 20; i++) {
        now = minutes(Math.floor(i / 10) * 61);
        expect((await askCode(db, browser().deps, `v4-${i}@example.com`, "198.51.100.7")).status, String(i)).toBe(200);
      }
      now = minutes(130);
      expect((await askCode(db, browser().deps, "v4-20@example.com", "198.51.100.7")).status).toBe(429);

      // twenty /64s of one /48, each under its own hourly limit, share the /48's daily cap
      for (let i = 0; i < 20; i++) {
        expect((await askCode(db, browser().deps, `v6-${i}@example.com`, `2001:db8:1:${(i + 1).toString(16)}::5`)).status, String(i)).toBe(200);
      }
      expect((await askCode(db, browser().deps, "v6-20@example.com", "2001:db8:1:ff::5")).status).toBe(429);
      expect((await askCode(db, browser().deps, "v6-21@example.com", "2001:db8:2:1::5")).status).toBe(200);
      expect(box.sent).toHaveLength(41);
    });
  });

  test("ipNetwork counts IPv4 as it is and an IPv6 /64 by its /48", () => {
    expect(ipNetwork("198.51.100.7")).toBe("198.51.100.7");
    expect(ipNetwork("2001:db8:1:2::/64")).toBe("2001:db8:1::/48");
    expect(ipNetwork("2001:db8::/64")).toBe("2001:db8:0::/48");
    expect(ipNetwork("::/64")).toBe("0:0:0::/48");
    expect(ipNetwork("unknown")).toBe("unknown");
  });

  test("the whole site sends at most its daily cap, alerts the contact address once at the cap, then sends nothing", async () => {
    await withDb(async (db) => {
      const { box, browser } = setup(db);
      const limits = { ...SIGN_IN_LIMITS, siteDay: { max: 4, windowMs: 86_400_000 } };
      for (let i = 0; i < 7; i++) await askCode(db, browser({}, { limits }).deps, `p${i}@example.com`, `203.0.113.${i + 1}`);
      const codes = box.sent.filter((m) => m.to !== "privacy@globeyear.com");
      const alerts = box.sent.filter((m) => m.to === "privacy@globeyear.com");
      expect(codes).toHaveLength(4);
      expect(alerts).toHaveLength(1);
      expect(alerts[0].text).not.toMatch(/@example\.com/);
    });
  });

  test("the limits live in Postgres: a new limiter (a restart) does not reset them, and no address is stored", async () => {
    await withDb(async (db) => {
      const { box, browser } = setup(db);
      for (let i = 0; i < 4; i++) await askCode(db, browser({}, { limiter: createLimiter() }).deps, "ann@example.com", `203.0.113.${i + 1}`);
      expect(box.sent).toHaveLength(3);
      const rows = await db.select().from(authLimit);
      expect(rows.length).toBeGreaterThan(0);
      expect(JSON.stringify(rows)).not.toContain("ann@example.com");
      expect(JSON.stringify(rows)).not.toContain("203.0.113");
    });
  });

  test("a code that cannot be stored is an error, not `sent`, and no email goes", async () => {
    await withDb(async (db) => {
      const { box, browser } = setup(db);
      await db.execute(sql`drop table login_code`);
      vi.spyOn(console, "error").mockImplementation(() => {});
      const answer = await askCode(db, browser().deps, "ann@example.com");
      expect(answer.status).toBe(500);
      expect(box.sent).toEqual([]);
    });
  });

  test("a send that fails answers the same, and logs no address", async () => {
    await withDb(async (db) => {
      const { browser } = setup(db);
      const failing = vi.fn(async () => {
        throw new MailError("rejected", { status: 422 });
      });
      const logged: string[] = [];
      vi.spyOn(console, "error").mockImplementation((line: unknown) => void logged.push(String(line)));
      vi.spyOn(console, "warn").mockImplementation((line: unknown) => void logged.push(String(line)));
      const answer = await askCode(db, browser({}, { send: failing }).deps, "ann@example.com");
      expect(answer.status).toBe(200);
      expect(await answer.json()).toEqual({ sent: true });
      expect(failing).toHaveBeenCalledTimes(1);
      expect(logged.join("\n")).toContain("MailError");
      expect(logged.join("\n")).not.toContain("ann@example.com");
    });
  });

  test("is 404 while sign-in is dark, and refused from another site", async () => {
    await withDb(async (db) => {
      const { box, browser } = setup(db);
      expect((await askCode(db, browser({}, { signIn: false }).deps, "ann@example.com")).status).toBe(404);
      const cross = await codePost(post("/api/auth/code", { email: "ann@example.com" }, "203.0.113.9", { ...SITE, origin: "https://evil.example" }), browser().deps);
      expect(cross.status).toBe(400);
      expect(box.sent).toEqual([]);
    });
  });
});

describe("POST /api/auth/verify", () => {
  test("the right code signs the browser in, once: the session cookie is set and the code is spent", async () => {
    await withDb(async (db) => {
      const { box, browser } = setup(db);
      await askCode(db, browser().deps, "ann@example.com");
      const code = box.codeFor("ann@example.com");
      const me = browser();

      const answer = await verify(me.deps, "Ann@Example.com", code);

      expect(answer.status).toBe(200);
      expect(await answer.json()).toEqual({ signedIn: true, created: true, joined: 0 });
      const token = me.set.find((c) => c.name === SESSION_COOKIE)!.value;
      const [a] = await db.select().from(account);
      expect(await validateSession(token, { db, now: () => T0 })).toMatchObject({ accountId: a.id });
      expect(a.email).toBe("ann@example.com");
      // spent: the same code again is refused
      expect((await verify(browser().deps, "ann@example.com", code)).status).toBe(400);
    });
  });

  test("a code sent to one address never signs in another", async () => {
    await withDb(async (db) => {
      const { box, browser } = setup(db);
      await askCode(db, browser().deps, "ann@example.com");
      await askCode(db, browser().deps, "bob@example.com");
      const annsCode = box.codeFor("ann@example.com");
      // one in a million, Bob's code is the same six digits: a new one for Bob makes them differ
      for (let i = 0; i < 2 && box.codeFor("bob@example.com") === annsCode; i++) await askCode(db, browser().deps, "bob@example.com");
      expect(box.codeFor("bob@example.com")).not.toBe(annsCode);
      const answer = await verify(browser().deps, "bob@example.com", annsCode);
      expect(answer.status).toBe(400);
      expect((await answer.json()).code).toBe("wrong_code");
      expect(await db.select().from(account)).toEqual([]);
    });
  });

  test("five tries, then the code is spent: the right code on the sixth try is refused", async () => {
    await withDb(async (db) => {
      const { box, browser } = setup(db);
      await askCode(db, browser().deps, "ann@example.com");
      const code = box.codeFor("ann@example.com");
      const wrong = code === "000000" ? "111111" : "000000";
      for (let i = 0; i < 5; i++) expect((await verify(browser().deps, "ann@example.com", wrong)).status).toBe(400);
      expect((await verify(browser().deps, "ann@example.com", code)).status).toBe(400);
      expect(await db.select().from(session)).toEqual([]);
    });
  });

  test("racing tries are counted in the database: 12 wrong tries at once use up exactly 5", async () => {
    await withDb(async (db) => {
      const { box, browser } = setup(db);
      await askCode(db, browser().deps, "ann@example.com");
      const code = box.codeFor("ann@example.com");
      const wrong = code === "000000" ? "111111" : "000000";
      const answers = await Promise.all(Array.from({ length: 12 }, (_, i) => verify(browser().deps, "ann@example.com", wrong, `203.0.113.${i + 1}`)));
      expect(answers.every((a) => a.status === 400)).toBe(true);
      const [row] = await db.select().from(loginCode).where(eq(loginCode.email, "ann@example.com"));
      expect(row.attempts).toBe(5);
      expect((await verify(browser().deps, "ann@example.com", code)).status).toBe(400);
    });
  });

  test("the right code sent twice at once signs in once", async () => {
    await withDb(async (db) => {
      const { box, browser } = setup(db);
      await askCode(db, browser().deps, "ann@example.com");
      const code = box.codeFor("ann@example.com");
      const answers = await Promise.all([verify(browser().deps, "ann@example.com", code), verify(browser().deps, "ann@example.com", code, "203.0.113.2")]);
      expect(answers.map((a) => a.status).sort()).toEqual([200, 400]);
      expect(await db.select().from(session)).toHaveLength(1);
    });
  });

  test("a code is good for 10 minutes", async () => {
    await withDb(async (db) => {
      let now = T0;
      const { box, browser } = setup(db, mailbox(), () => now);
      await askCode(db, browser().deps, "ann@example.com");
      const code = box.codeFor("ann@example.com");
      now = minutes(10);
      expect((await verify(browser().deps, "ann@example.com", code)).status).toBe(400);
      await askCode(db, browser().deps, "ann@example.com");
      const fresh = box.codeFor("ann@example.com");
      now = minutes(19.9);
      expect((await verify(browser().deps, "ann@example.com", fresh)).status).toBe(200);
    });
  });

  test("a code that is not six digits, or no code for the address, is wrong_code and uses no try", async () => {
    await withDb(async (db) => {
      const { box, browser } = setup(db);
      for (const code of ["12345", "1234567", "12345a", " 123456"]) {
        const answer = await verify(browser().deps, "ann@example.com", code);
        expect(answer.status, code).toBe(400);
      }
      expect((await (await verify(browser().deps, "nobody@example.com", "123456")).json()).code).toBe("wrong_code");
      await askCode(db, browser().deps, "ann@example.com");
      await verify(browser().deps, "ann@example.com", "12345");
      const [row] = await db.select().from(loginCode);
      expect(row.attempts).toBe(0);
      expect(box.sent).toHaveLength(1);
    });
  });

  test("one client address may check 30 codes an hour, across all addresses, then too_many", async () => {
    await withDb(async (db) => {
      const { browser } = setup(db);
      for (let i = 0; i < 30; i++) expect((await verify(browser().deps, `p${i}@example.com`, "123456", "198.51.100.7")).status).toBe(400);
      expect((await verify(browser().deps, "p30@example.com", "123456", "198.51.100.7")).status).toBe(429);
    });
  });

  test("is 404 while sign-in is dark, and refused from another site, using no try", async () => {
    await withDb(async (db) => {
      const { box, browser } = setup(db);
      await askCode(db, browser().deps, "ann@example.com");
      const code = box.codeFor("ann@example.com");
      expect((await verify(browser({}, { signIn: false }).deps, "ann@example.com", code)).status).toBe(404);
      const cross = await verifyPost(post("/api/auth/verify", { email: "ann@example.com", code }, "203.0.113.9", { ...SITE, "sec-fetch-site": "cross-site" }), browser().deps);
      expect(cross.status).toBe(400);
      const [row] = await db.select().from(loginCode);
      expect(row.attempts).toBe(0);
      expect((await verify(browser().deps, "ann@example.com", code)).status).toBe(200);
    });
  });
});

describe("sweep", () => {
  test("removes codes over 24 hours old, ended limit windows and ended sessions; keeps the rest", async () => {
    await withDb(async (db) => {
      const { browser } = setup(db);
      await askCode(db, browser().deps, "old@example.com");
      let now = minutes(60 * 23);
      const later = setup(db, mailbox(), () => now);
      await askCode(db, later.browser().deps, "new@example.com", "198.51.100.1");
      // a session that has ended by the sweep (made 100 days before it, unused since), and one that has not
      const [p] = await db.insert(player).values({}).returning({ id: player.id });
      const [a] = await db.insert(account).values({ playerId: p.id, email: "ann@example.com" }).returning({ id: account.id });
      now = minutes(60 * 24 + 1);
      const ended = await createSession(a.id, { db, now: () => new Date(now.getTime() - 100 * 86_400_000) });
      const live = await createSession(a.id, { db, now: () => now });

      const before = await db.select().from(authLimit);
      const keep = before.filter((r) => r.expiresAt.getTime() > now.getTime());
      // there is something on each side of the line, so the test can fail either way
      expect(keep.length).toBeGreaterThan(0);
      expect(keep.length).toBeLessThan(before.length);

      await sweep({ db, now: () => now });

      expect((await db.select({ email: loginCode.email }).from(loginCode)).map((r) => r.email)).toEqual(["new@example.com"]);
      const windowOf = (r: { key: string; windowStart: Date }) => `${r.key} ${r.windowStart.toISOString()}`;
      expect((await db.select().from(authLimit)).map(windowOf).sort()).toEqual(keep.map(windowOf).sort());
      expect((await db.select({ id: session.id }).from(session)).map((r) => r.id)).toEqual([sessionId(live.token)]);
      expect(sessionId(ended.token)).not.toBe(sessionId(live.token));
    });
  });
});
