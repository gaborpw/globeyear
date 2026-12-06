// The request checks the game API shares (src/server/http.ts): the client's IP for rate limits, the site's own host
// for the Origin check, the content type of a POST, and the body read with its 2 KB cap. No database here.
import { describe, expect, test } from "vitest";
import { ApiError } from "../src/server/errors";
import { MAX_BODY_BYTES, NO_STORE, TRUSTED_PROXY_HOPS, checkPost, checkSignInPost, clientIp, json, parseJson, readBody, siteHost } from "../src/server/http";
import { RAILWAY_EDGE, viaRailway } from "./forwarded-for";

const encoder = new TextEncoder();

function post(headers: Record<string, string>, body: BodyInit | null = "{}"): Request {
  return new Request("http://localhost:3000/api/guess", { method: "POST", headers, body, duplex: "half" } as RequestInit);
}

/** The ApiError code `fn` throws, or "no error". */
async function codeOf(fn: () => unknown): Promise<string> {
  try {
    await fn();
    return "no error";
  } catch (e) {
    if (e instanceof ApiError) return e.code;
    throw e;
  }
}

/** A body stream of `total` bytes of spaces in chunks of `chunk`, counting how many bytes were pulled from it. */
function countingStream(total: number, chunk: number): { stream: ReadableStream<Uint8Array>; pulled: () => number } {
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= total) return controller.close();
      const size = Math.min(chunk, total - sent);
      sent += size;
      controller.enqueue(new Uint8Array(size).fill(0x20));
    },
  });
  return { stream, pulled: () => sent };
}

describe("clientIp", () => {
  test("is the second X-Forwarded-For entry from the right: Railway's edge writes \"<client>, <edge>\"", () => {
    expect(TRUSTED_PROXY_HOPS).toBe(2);
    // As measured on Railway: the client's address, then an address of the edge it came in on.
    expect(clientIp(new Headers({ "x-forwarded-for": "198.51.100.7, 152.233.30.102" }))).toBe("198.51.100.7");
    // Another edge, another right-most address: the same client is still the same key.
    expect(clientIp(new Headers({ "x-forwarded-for": "198.51.100.7, 152.233.40.1" }))).toBe("198.51.100.7");
    expect(clientIp(new Headers({ "x-forwarded-for": viaRailway("2001:db8::1") }))).toBe("2001:db8::/64");
    // Several X-Forwarded-For headers are one list, in order.
    const two = new Headers();
    two.append("x-forwarded-for", "203.0.113.5");
    two.append("x-forwarded-for", RAILWAY_EDGE);
    expect(clientIp(two)).toBe("203.0.113.5");
  });

  test("never an entry to the left of the client's: a longer chain still gives the client", () => {
    // Railway throws away an X-Forwarded-For the client sends, but were one ever kept, it would sit on the left.
    expect(clientIp(new Headers({ "x-forwarded-for": "192.0.2.1, 198.51.100.7, 152.233.40.1" }))).toBe("198.51.100.7");
    expect(clientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 9.9.9.9 ,203.0.113.5, 152.233.30.102" }))).toBe("203.0.113.5");
  });

  test("fewer entries than the proxies add: every such request shares one key", () => {
    // One entry is what `next start` alone sets, or a request that did not come through Railway's edge. Taking it
    // would let a client that sends its own header pick its key, so it is never taken.
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.5" }))).toBe("unknown");
    expect(clientIp(new Headers({ "x-forwarded-for": "2001:db8::1" }))).toBe("unknown");
  });

  /** The key for a request from `address` that came through Railway's edge. */
  const keyOf = (address: string) => clientIp(new Headers({ "x-forwarded-for": viaRailway(address) }));

  test("an IPv4 address is the key as it is", () => {
    expect(keyOf("203.0.113.5")).toBe("203.0.113.5");
    expect(keyOf("10.0.0.1")).toBe("10.0.0.1");
    expect(keyOf("203.0.113.5")).not.toBe(keyOf("203.0.113.6"));
  });

  test("an IPv6 address counts by its /64, which one client usually holds whole", () => {
    expect(keyOf("2001:db8::1")).toBe("2001:db8::/64");
    expect(keyOf("2001:db8::2")).toBe(keyOf("2001:db8::1"));
    expect(keyOf("2001:db8::ffff:ffff:ffff:ffff")).toBe(keyOf("2001:db8::1"));
    expect(keyOf("2001:db8:0:1::1")).toBe("2001:db8:0:1::/64");
    expect(keyOf("2001:db8:0:1::1")).not.toBe(keyOf("2001:db8:0:2::1"));
    expect(keyOf("2001:db8:0:1::1")).not.toBe(keyOf("2001:db8::1"));
  });

  test("an IPv6 /64 is written in one form, however the address was written", () => {
    expect(keyOf("2001:0db8:0000:0000:0000:0000:0000:0001")).toBe(keyOf("2001:db8::1"));
    expect(keyOf("2001:0db8:0000:0000:0000:0000:0000:0001")).toBe("2001:db8::/64");
    expect(keyOf("2001:DB8:0:1:A:B:C:D")).toBe("2001:db8:0:1::/64");
    expect(keyOf("2001:db8:0000:0001::")).toBe("2001:db8:0:1::/64");
    expect(keyOf("2001:0:0:1:2::")).toBe("2001:0:0:1::/64");
    expect(keyOf("::1")).toBe("::/64");
    // A zone is the receiving host's interface name, not part of the client's address.
    expect(keyOf("fe80::1%eth0")).toBe("fe80::/64");
  });

  test("an IPv4-mapped IPv6 address is its IPv4 address", () => {
    expect(keyOf("::ffff:203.0.113.5")).toBe("203.0.113.5");
    expect(keyOf("::FFFF:cb00:7105")).toBe("203.0.113.5");
    expect(keyOf("0:0:0:0:0:ffff:203.0.113.5")).toBe("203.0.113.5");
  });

  test("with no header, or a client's or proxy's entry that is not an address, every such request shares one key", () => {
    expect(clientIp(new Headers())).toBe("unknown");
    expect(clientIp(new Headers({ "x-forwarded-for": "" }))).toBe("unknown");
    expect(clientIp(new Headers({ "x-forwarded-for": "," }))).toBe("unknown");
    // The entries the proxies add must be addresses too, else the header did not come the way it should have.
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.5, nonsense" }))).toBe("unknown");
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.5," }))).toBe("unknown");
    expect(clientIp(new Headers({ "x-forwarded-for": "192.0.2.1, 203.0.113.5, nonsense" }))).toBe("unknown");
    for (const garbage of ["2001:db8::g", "2001:db8:::1", "1:2:3:4:5:6:7:8:9", "[2001:db8::1]", "::ffff:203.0.113.256", "203.0.113.5:80", "01.2.3.4"]) {
      expect(keyOf(garbage), garbage).toBe("unknown");
    }
  });
});

describe("siteHost", () => {
  test("is the first X-Forwarded-Host entry when there is one, else Host, else the address's host", () => {
    expect(siteHost(post({ host: "10.0.0.7:8080", "x-forwarded-host": "globeyear.example" }))).toBe("globeyear.example");
    expect(siteHost(post({ host: "x", "x-forwarded-host": "globeyear.example, other.example" }))).toBe("globeyear.example");
    expect(siteHost(post({ host: "127.0.0.1:3100" }))).toBe("127.0.0.1:3100");
    expect(siteHost(post({}))).toBe("localhost:3000");
  });
});

describe("checkPost", () => {
  const ok = { host: "localhost:3000", "content-type": "application/json" };

  test("takes application/json, with any parameters and in any case", async () => {
    expect(await codeOf(() => checkPost(post(ok)))).toBe("no error");
    expect(await codeOf(() => checkPost(post({ ...ok, "content-type": "application/json; charset=utf-8" })))).toBe("no error");
    expect(await codeOf(() => checkPost(post({ ...ok, "content-type": "Application/JSON;charset=UTF-8" })))).toBe("no error");
  });

  test("refuses any other content type, or none", async () => {
    for (const type of ["application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "text/plain", "application/jsonx", "text/json", ""]) {
      expect(await codeOf(() => checkPost(post({ ...ok, "content-type": type }))), type).toBe("bad_request");
    }
    expect(await codeOf(() => checkPost(new Request("http://localhost:3000/api/random", { method: "POST", headers: { host: "localhost:3000" } })))).toBe("bad_request");
  });

  test("takes no Origin, or an Origin whose host is the site's", async () => {
    expect(await codeOf(() => checkPost(post({ ...ok, origin: "http://localhost:3000" })))).toBe("no error");
    // Behind a proxy that terminates TLS the scheme may differ from what the server sees; only the host is compared.
    expect(await codeOf(() => checkPost(post({ ...ok, origin: "https://localhost:3000" })))).toBe("no error");
    expect(
      await codeOf(() => checkPost(post({ ...ok, host: "10.0.0.7:8080", "x-forwarded-host": "globeyear.example", origin: "https://globeyear.example" }))),
    ).toBe("no error");
  });

  test("refuses an Origin that is another site, another port, null or not an address", async () => {
    for (const origin of ["https://evil.example", "http://localhost:3001", "http://localhost", "null", "not a url", "http://localhost:3000.evil.example"]) {
      expect(await codeOf(() => checkPost(post({ ...ok, origin }))), origin).toBe("bad_request");
    }
    // A request Railway forwards has X-Forwarded-Host; the Origin must match it, not the internal Host.
    expect(
      await codeOf(() => checkPost(post({ ...ok, host: "10.0.0.7:8080", "x-forwarded-host": "globeyear.example", origin: "http://10.0.0.7:8080" }))),
    ).toBe("bad_request");
  });
});

describe("checkSignInPost", () => {
  // Behind Railway: the server is reached at a container address, and X-Forwarded-Host names the site.
  const site = { host: "10.0.0.7:8080", "x-forwarded-host": "globeyear.example", "content-type": "application/json" };
  const local = { host: "localhost:3000", "content-type": "application/json" };

  test("takes JSON from the site's own https origin, same-origin by Sec-Fetch-Site, or with neither header", async () => {
    expect(await codeOf(() => checkSignInPost(post({ ...site, origin: "https://globeyear.example", "sec-fetch-site": "same-origin" })))).toBe("no error");
    expect(await codeOf(() => checkSignInPost(post({ ...site, origin: "https://globeyear.example" })))).toBe("no error");
    expect(await codeOf(() => checkSignInPost(post({ ...site, "sec-fetch-site": "same-origin" })))).toBe("no error");
    expect(await codeOf(() => checkSignInPost(post(site)))).toBe("no error");
  });

  test("refuses the site's host over http: the scheme is compared, unlike checkPost", async () => {
    expect(await codeOf(() => checkPost(post({ ...site, origin: "http://globeyear.example" })))).toBe("no error");
    expect(await codeOf(() => checkSignInPost(post({ ...site, origin: "http://globeyear.example" })))).toBe("bad_request");
  });

  test("takes http only when the site itself is this machine (next dev, the browser tests)", async () => {
    expect(await codeOf(() => checkSignInPost(post({ ...local, origin: "http://localhost:3000" })))).toBe("no error");
    expect(await codeOf(() => checkSignInPost(post({ host: "127.0.0.1:3000", "content-type": "application/json", origin: "http://127.0.0.1:3000" })))).toBe("no error");
    expect(await codeOf(() => checkSignInPost(post({ host: "[::1]:3000", "content-type": "application/json", origin: "http://[::1]:3000" })))).toBe("no error");
    // a name that only starts like localhost is a real site
    expect(
      await codeOf(() => checkSignInPost(post({ host: "localhost.example:3000", "content-type": "application/json", origin: "http://localhost.example:3000" }))),
    ).toBe("bad_request");
  });

  test("refuses any Sec-Fetch-Site but same-origin", async () => {
    for (const value of ["same-site", "cross-site", "none", "", "Same-Origin"]) {
      expect(await codeOf(() => checkSignInPost(post({ ...site, origin: "https://globeyear.example", "sec-fetch-site": value }))), value).toBe(
        "bad_request",
      );
    }
  });

  test("refuses what checkPost refuses: another site's origin, an unreadable origin, a body that is not JSON", async () => {
    for (const origin of ["https://evil.example", "https://globeyear.example.evil.example", "https://globeyear.example:8443", "null", "not a url"]) {
      expect(await codeOf(() => checkSignInPost(post({ ...site, origin }))), origin).toBe("bad_request");
    }
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"]) {
      expect(await codeOf(() => checkSignInPost(post({ ...site, "content-type": type, origin: "https://globeyear.example" }))), type).toBe("bad_request");
    }
  });
});

describe("readBody and parseJson", () => {
  test("read a body up to 2 KB, and exactly 2 KB", async () => {
    expect(MAX_BODY_BYTES).toBe(2048);
    expect(await readBody(post({}, '{"a":1}'))).toBe('{"a":1}');
    const full = `{"a":1}${" ".repeat(MAX_BODY_BYTES - 7)}`;
    expect(encoder.encode(full).length).toBe(2048);
    expect(parseJson(await readBody(post({}, full)))).toEqual({ a: 1 });
    expect(await readBody(post({}, null))).toBe("");
  });

  test("refuse a body of 2 KB and one byte", async () => {
    expect(await codeOf(() => readBody(post({}, " ".repeat(MAX_BODY_BYTES + 1))))).toBe("bad_request");
  });

  test("refuse a streamed body with no Content-Length once it passes 2 KB, without reading the rest", async () => {
    const { stream, pulled } = countingStream(1_000_000, 1000);
    const request = new Request("http://localhost:3000/api/guess", { method: "POST", body: stream, duplex: "half" } as RequestInit);
    expect(request.headers.get("content-length")).toBeNull();
    expect(await codeOf(() => readBody(request))).toBe("bad_request");
    // Three chunks of 1000 pass 2048; the stream may be asked for one more ahead of the reader, never the megabyte.
    expect(pulled()).toBeLessThanOrEqual(5000);
  });

  test("refuse a Content-Length over 2 KB before reading any of the body", async () => {
    const { stream, pulled } = countingStream(5000, 1000);
    const request = new Request("http://localhost:3000/api/guess", {
      method: "POST",
      headers: { "content-length": "5000" },
      body: stream,
      duplex: "half",
    } as RequestInit);
    expect(await codeOf(() => readBody(request))).toBe("bad_request");
    expect(pulled()).toBeLessThanOrEqual(1000);
  });

  test("refuse a body that is not UTF-8 or not JSON", async () => {
    expect(await codeOf(() => readBody(post({}, new Uint8Array([0x7b, 0xff, 0x7d]))))).toBe("bad_request");
    for (const text of ["", "{", "year=1950", "{'a':1}"]) expect(await codeOf(() => parseJson(text)), text).toBe("bad_request");
    expect(parseJson("[1]")).toEqual([1]);
  });
});

describe("json", () => {
  test("answers JSON that no cache keeps", async () => {
    const answer = json({ a: 1 }, 201);
    expect(answer.status).toBe(201);
    expect(answer.headers.get("cache-control")).toBe(NO_STORE);
    expect(NO_STORE).toBe("private, no-store");
    expect(answer.headers.get("content-type")).toMatch(/^application\/json/);
    expect(await answer.json()).toEqual({ a: 1 });
  });
});
