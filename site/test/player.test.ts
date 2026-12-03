// The anonymous player's signed cookie (src/server/player.ts) and the check of the secret that signs it
// (src/server/env.ts). What touches the database is tested in test/db/player.db.test.ts; here getOrCreatePlayer runs
// with a stand-in for the database that only answers the insert of a new player, and a stand-in cookie store.
import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Db } from "../src/server/db/client";
import { MIN_SECRET_LENGTH, playerSecret } from "../src/server/env";
import {
  LEGACY_PLAYER_COOKIE,
  PLAYER_COOKIE,
  PLAYER_COOKIE_MAX_AGE,
  PLAYER_COOKIE_OPTIONS,
  getOrCreatePlayer,
  readPlayer,
  signPlayer,
} from "../src/server/player";
import { cookieJar } from "./cookie-jar";

// Next.js's cookies() works only inside a request. Here it stands in for the build, where Next.js stops prerendering
// a Route Handler at its call. One test below checks that it is asked for before the secret; the others pass their
// own cookie store and never reach it.
vi.mock("next/headers", () => ({
  cookies: async () => {
    throw new Error("cookies() was called");
  },
}));

// Test secrets, made up for these tests: 40 and 39 characters.
const SECRET = "test-secret-for-the-player-cookie-tests!";
const OTHER = "another-test-secret-for-the-cookie-test";
const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const NEW_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

/** The HMAC-SHA256 of `text` under `secret`, in base64url: what a signature is, worked out here independently. */
const hmac = (text: string, secret: string) => createHmac("sha256", secret).update(text).digest("base64url");

/** `text` followed by a dot and a correct signature of `text` itself, whatever `text` is. */
const signedAsIs = (text: string, secret = SECRET) => `${text}.${hmac(text, secret)}`;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the secret", () => {
  test("is at least 32 characters", () => {
    expect(MIN_SECRET_LENGTH).toBe(32);
  });

  test("refuses unset, empty and 31 characters, and takes 32", () => {
    expect(() => playerSecret({})).toThrow("PLAYER_COOKIE_SECRET is not set");
    expect(() => playerSecret({ PLAYER_COOKIE_SECRET: "" })).toThrow("PLAYER_COOKIE_SECRET is not set");
    const short = "s".repeat(31);
    expect(() => playerSecret({ PLAYER_COOKIE_SECRET: short })).toThrow("PLAYER_COOKIE_SECRET is under 32 characters");
    const enough = "s".repeat(32);
    expect(playerSecret({ PLAYER_COOKIE_SECRET: enough })).toBe(enough);
  });

  test("is read from the environment by default", () => {
    vi.stubEnv("PLAYER_COOKIE_SECRET", SECRET);
    expect(playerSecret()).toBe(SECRET);
    vi.stubEnv("PLAYER_COOKIE_SECRET", "");
    expect(() => playerSecret()).toThrow("PLAYER_COOKIE_SECRET is not set");
  });

  test("never appears in the error, nor does its length", () => {
    const short = "a-secret-that-is-too-short-12345".slice(0, 31);
    let message = "";
    try {
      playerSecret({ PLAYER_COOKIE_SECRET: short });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain("under 32 characters");
    expect(message).not.toContain(short);
    expect(message).not.toContain("31");
  });

  test("signing and reading refuse a secret that is empty or under 32 characters", () => {
    for (const bad of ["", "k".repeat(31)]) {
      expect(() => signPlayer(ID, bad)).toThrow("PLAYER_COOKIE_SECRET");
      expect(() => readPlayer(signedAsIs(ID, bad), bad)).toThrow("PLAYER_COOKIE_SECRET");
      expect(() => readPlayer(undefined, bad)).toThrow("PLAYER_COOKIE_SECRET");
    }
  });
});

describe("signPlayer", () => {
  test("gives the id, a dot and the base64url HMAC-SHA256 of the id", () => {
    expect(signPlayer(ID, SECRET)).toBe(`${ID}.${hmac(ID, SECRET)}`);
    expect(signPlayer(ID, SECRET)).toMatch(/^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/);
  });

  test("refuses anything but a canonical lower-case uuid", () => {
    for (const bad of [ID.toUpperCase(), ID.replaceAll("-", ""), `{${ID}}`, ` ${ID}`, "", "not-a-uuid"]) {
      expect(() => signPlayer(bad, SECRET), JSON.stringify(bad)).toThrow("not a player id");
    }
  });
});

describe("readPlayer", () => {
  test("a signed value reads back to its id", () => {
    expect(readPlayer(signPlayer(ID, SECRET), SECRET)).toBe(ID);
  });

  test("a changed id reads as null", () => {
    const [, signature] = signPlayer(ID, SECRET).split(".");
    const changed = `${ID.slice(0, -1)}f`;
    expect(changed).not.toBe(ID);
    expect(readPlayer(`${changed}.${signature}`, SECRET)).toBeNull();
  });

  test("a changed signature reads as null, even one that decodes to the same bytes", () => {
    const [, signature] = signPlayer(ID, SECRET).split(".");
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const swap = (i: number, by: (c: string) => string) => signature.slice(0, i) + by(signature[i]) + signature.slice(i + 1);
    const other = (c: string) => (c === "A" ? "B" : "A");
    expect(readPlayer(`${ID}.${swap(0, other)}`, SECRET)).toBeNull();
    expect(readPlayer(`${ID}.${swap(20, other)}`, SECRET)).toBeNull();
    // 43 characters carry 258 bits and the HMAC is 256, so the last character's two lowest bits are padding. Flipping
    // one gives another string that a lenient base64 decoder reads as the same bytes; it is still not the signature.
    const samebytes = swap(42, (c) => alphabet[alphabet.indexOf(c) ^ 1]);
    expect(Buffer.from(samebytes, "base64url")).toEqual(Buffer.from(signature, "base64url"));
    expect(readPlayer(`${ID}.${samebytes}`, SECRET)).toBeNull();
  });

  test("a signature of the wrong length reads as null", () => {
    const [, signature] = signPlayer(ID, SECRET).split(".");
    expect(readPlayer(`${ID}.${signature.slice(0, -1)}`, SECRET)).toBeNull();
    expect(readPlayer(`${ID}.${signature}A`, SECRET)).toBeNull();
    expect(readPlayer(`${ID}.`, SECRET)).toBeNull();
    expect(readPlayer(`${ID}.${signature}=`, SECRET)).toBeNull();
  });

  test("a missing dot, an empty string and undefined read as null", () => {
    expect(readPlayer(signPlayer(ID, SECRET).replace(".", ""), SECRET)).toBeNull();
    expect(readPlayer(ID, SECRET)).toBeNull();
    expect(readPlayer("", SECRET)).toBeNull();
    expect(readPlayer(".", SECRET)).toBeNull();
    expect(readPlayer(undefined, SECRET)).toBeNull();
  });

  test("an upper-case or non-canonical uuid reads as null, even when its signature is right for that text", () => {
    const forms = [
      ID.toUpperCase(),
      `${ID.slice(0, 9)}${ID.slice(9).toUpperCase()}`,
      ID.replaceAll("-", ""),
      `{${ID}}`,
      `urn:uuid:${ID}`,
      ` ${ID}`,
      `${ID} `,
      `${ID}0`,
      ID.slice(0, -1),
    ];
    for (const form of forms) {
      expect(readPlayer(signedAsIs(form), SECRET), JSON.stringify(form)).toBeNull();
    }
  });

  test("extra dots read as null", () => {
    const value = signPlayer(ID, SECRET);
    expect(readPlayer(`${value}.`, SECRET)).toBeNull();
    expect(readPlayer(`${value}.x`, SECRET)).toBeNull();
    expect(readPlayer(`.${value}`, SECRET)).toBeNull();
    expect(readPlayer(`${ID}..${value.split(".")[1]}`, SECRET)).toBeNull();
  });

  test("a value signed with another secret reads as null", () => {
    expect(readPlayer(signPlayer(ID, OTHER), SECRET)).toBeNull();
    expect(readPlayer(signPlayer(ID, SECRET), OTHER)).toBeNull();
  });
});

/** A stand-in for the database that only answers the insert of a new player, with `id`, and counts the inserts. */
function insertOnlyDb(id: string): { db: Db; inserts: () => number } {
  let inserts = 0;
  const db = {
    insert: () => ({
      values: () => ({
        returning: async () => {
          inserts += 1;
          return [{ id }];
        },
      }),
    }),
  } as unknown as Db;
  return { db, inserts: () => inserts };
}

describe("getOrCreatePlayer, without a database", () => {
  test("two years is 730 days of 86,400 seconds", () => {
    expect(PLAYER_COOKIE_MAX_AGE).toBe(63_072_000);
  });

  test("with no cookie, makes a player and sets the cookie with every attribute", async () => {
    const { db, inserts } = insertOnlyDb(NEW_ID);
    const { jar, set } = cookieJar();
    expect(await getOrCreatePlayer({ db, secret: SECRET, cookies: jar })).toEqual({ id: NEW_ID, isNew: true });
    expect(inserts()).toBe(1);
    expect(set).toHaveLength(1);
    const [cookie] = set;
    // The __Host- prefix: a browser takes the cookie only with Secure, Path=/ and no Domain, from a secure page, so no
    // other host of the same site and no plain-HTTP answer can plant a cookie of this name.
    expect(cookie.name).toBe("__Host-gy_player");
    expect(cookie.name).toBe(PLAYER_COOKIE);
    expect(readPlayer(cookie.value, SECRET)).toBe(NEW_ID);
    expect(cookie.options.httpOnly).toBe(true);
    expect(cookie.options.secure).toBe(true);
    expect(cookie.options.sameSite).toBe("lax");
    expect(cookie.options.path).toBe("/");
    expect(cookie.options.maxAge).toBe(PLAYER_COOKIE_MAX_AGE);
    // Nothing else: no domain (the cookie stays on the site's own host) and no expires date beside Max-Age.
    expect(cookie.options).toEqual({ httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 63_072_000 });
    expect(cookie.options).toEqual(PLAYER_COOKIE_OPTIONS);
  });

  test("Next.js writes those options as a Set-Cookie header with every attribute", async () => {
    // The cookie store that cookies() returns sets cookies through the same class as NextResponse.cookies.
    const response = new NextResponse(null);
    const { db } = insertOnlyDb(NEW_ID);
    const { jar } = cookieJar();
    const before = Date.now();
    await getOrCreatePlayer({
      db,
      secret: SECRET,
      cookies: { get: jar.get, set: (name, value, options) => void response.cookies.set(name, value, options) },
    });
    const header = response.headers.get("set-cookie") ?? "";
    const [pair, ...attributes] = header.split("; ");
    expect(pair).toBe(`__Host-gy_player=${signPlayer(NEW_ID, SECRET)}`);
    // Next.js adds an Expires date worked out from Max-Age, for browsers that do not know Max-Age (it wins where both
    // are known). It is two years ahead, give or take the second the date is rounded to.
    const expires = attributes.find((a) => a.startsWith("Expires="));
    const others = attributes.filter((a) => a !== expires);
    expect(others.sort()).toEqual(["HttpOnly", "Max-Age=63072000", "Path=/", "SameSite=lax", "Secure"]);
    const ahead = Date.parse(expires?.slice("Expires=".length) ?? "") - before;
    expect(Math.abs(ahead - 63_072_000 * 1000)).toBeLessThan(5_000);
  });

  test("a browser with the cookie under its old name (gy_player) gets it expired in a Set-Cookie header Next.js writes", async () => {
    const response = new NextResponse(null);
    const { db } = insertOnlyDb(NEW_ID);
    // A value that does not read back (another secret), so a new player is made: the old name is expired either way.
    const { jar } = cookieJar({ [LEGACY_PLAYER_COOKIE]: signPlayer(ID, OTHER) });
    await getOrCreatePlayer({
      db,
      secret: SECRET,
      cookies: { get: jar.get, set: (name, value, options) => void response.cookies.set(name, value, options) },
    });
    const headers = response.headers.getSetCookie();
    expect(headers).toHaveLength(2);
    const old = headers.find((h) => h.startsWith(`${LEGACY_PLAYER_COOKIE}=`)) ?? "";
    const [pair, ...attributes] = old.split("; ");
    expect(pair).toBe("gy_player=");
    // The attributes it was set with (a browser matches a cookie by name, host and path), and an age of zero.
    const expires = attributes.find((a) => a.startsWith("Expires="));
    expect(attributes.filter((a) => a !== expires).sort()).toEqual(["HttpOnly", "Max-Age=0", "Path=/", "SameSite=lax", "Secure"]);
    if (expires) expect(Date.parse(expires.slice("Expires=".length))).toBeLessThanOrEqual(Date.now());
    expect(headers.find((h) => h.startsWith(`${PLAYER_COOKIE}=`))).toMatch(/^__Host-gy_player=[^;]+; /);
  });

  test("asks Next.js for the cookie store before it checks the secret, so `next build` stops there without one", async () => {
    vi.stubEnv("PLAYER_COOKIE_SECRET", "");
    const { db, inserts } = insertOnlyDb(NEW_ID);
    await expect(getOrCreatePlayer({ db })).rejects.toThrow("cookies() was called");
    expect(inserts()).toBe(0);
  });

  test("with no secret configured, throws before reading a cookie or touching the database", async () => {
    vi.stubEnv("PLAYER_COOKIE_SECRET", "");
    const { db, inserts } = insertOnlyDb(NEW_ID);
    const { jar, set } = cookieJar({ [PLAYER_COOKIE]: signPlayer(ID, SECRET) });
    let read = 0;
    const counting = { get: (name: string) => ((read += 1), jar.get(name)), set: jar.set };
    await expect(getOrCreatePlayer({ db, cookies: counting })).rejects.toThrow("PLAYER_COOKIE_SECRET is not set");
    expect([read, set.length, inserts()]).toEqual([0, 0, 0]);
  });
});
