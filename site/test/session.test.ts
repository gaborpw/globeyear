// The session token and cookie (src/server/session.ts) without a database: the token's form, what is stored in its
// place, and the cookie's attributes (docs/sign-in-design.md, section 8.1).
import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import {
  SESSION_COOKIE,
  SESSION_IDLE_MS,
  SESSION_MAX_MS,
  SESSION_TOKEN,
  expiredSessionCookie,
  newSessionToken,
  sessionCookieOptions,
  sessionId,
} from "../src/server/session";

const DAY = 86_400_000;

describe("the session token", () => {
  test("is 32 random bytes in base64url: 43 characters, a new one each time", () => {
    const tokens = new Set(Array.from({ length: 200 }, newSessionToken));
    expect(tokens.size).toBe(200);
    for (const token of tokens) {
      expect(token).toMatch(SESSION_TOKEN);
      expect(Buffer.from(token, "base64url")).toHaveLength(32);
    }
  });

  test("is stored only as its SHA-256, in hex: the row's id never holds the token", () => {
    const token = newSessionToken();
    const id = sessionId(token);
    expect(id).toBe(createHash("sha256").update(token, "utf8").digest("hex"));
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    expect(id).not.toContain(token);
  });

  test("SESSION_TOKEN takes 43 base64url characters and nothing else", () => {
    for (const bad of ["", "a".repeat(42), "a".repeat(44), `${"a".repeat(42)}=`, `${"a".repeat(42)}+`, `${"a".repeat(42)}.`]) {
      expect(SESSION_TOKEN.test(bad)).toBe(false);
    }
  });
});

describe("the session cookie", () => {
  test("is __Host-gy_session: HttpOnly, Secure, SameSite=Lax, Path=/, no Domain", () => {
    expect(SESSION_COOKIE).toBe("__Host-gy_session");
    const options = sessionCookieOptions(new Date(Date.UTC(2027, 0, 1) + 90 * DAY), new Date(Date.UTC(2027, 0, 1)));
    expect(options).toEqual({ httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 90 * 86_400 });
    expect(options).not.toHaveProperty("domain");
  });

  test("lasts until the session ends, in whole seconds, never below zero", () => {
    const now = new Date(Date.UTC(2027, 0, 1));
    expect(sessionCookieOptions(new Date(now.getTime() + 1500), now).maxAge).toBe(1);
    expect(sessionCookieOptions(new Date(now.getTime() - 5000), now).maxAge).toBe(0);
  });

  test("is expired with the same attributes and an age of zero", () => {
    expect(expiredSessionCookie()).toEqual({ httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
  });

  test("a session ends after 90 days unused, and 400 days after sign-in in any case", () => {
    expect(SESSION_IDLE_MS).toBe(90 * DAY);
    expect(SESSION_MAX_MS).toBe(400 * DAY);
  });
});
