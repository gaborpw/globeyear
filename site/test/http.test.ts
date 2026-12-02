// The request checks the game API shares (src/server/http.ts): the client's IP for rate limits, the site's own host
// for the Origin check, the content type of a POST, and the body read with its 2 KB cap. No database here.
import { describe, expect, test } from "vitest";
import { ApiError } from "../src/server/errors";
import { MAX_BODY_BYTES, NO_STORE, checkPost, clientIp, json, parseJson, readBody, siteHost } from "../src/server/http";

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
  test("is the right-most X-Forwarded-For entry, the one the platform's proxy added", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.5" }))).toBe("203.0.113.5");
    // The client can send its own X-Forwarded-For; the proxy adds the address it saw at the right.
    expect(clientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 9.9.9.9 ,203.0.113.5" }))).toBe("203.0.113.5");
    expect(clientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 2001:db8::1" }))).toBe("2001:db8::/64");
    const two = new Headers();
    two.append("x-forwarded-for", "1.2.3.4");
    two.append("x-forwarded-for", "203.0.113.5");
    expect(clientIp(two)).toBe("203.0.113.5");
  });

  /** The key for a request whose right-most X-Forwarded-For entry is `address`. */
  const keyOf = (address: string) => clientIp(new Headers({ "x-forwarded-for": address }));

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

  test("with no header, or a right-most entry that is not an address, every such request shares one key", () => {
    expect(clientIp(new Headers())).toBe("unknown");
    expect(clientIp(new Headers({ "x-forwarded-for": "" }))).toBe("unknown");
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.5, nonsense" }))).toBe("unknown");
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.5," }))).toBe("unknown");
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
