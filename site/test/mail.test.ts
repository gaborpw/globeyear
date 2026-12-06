// The sign-in email sender (src/server/mail.ts) against a stand-in for Resend's API: what it sends, and that it fails
// closed, with errors that hold no address, key, subject or text (docs/sign-in-design.md, sections 3.4 and 4).
import { afterEach, describe, expect, test, vi } from "vitest";
import { devOutboxFor } from "../src/server/dev-outbox";
import { DEV_OUTBOX_KEY } from "../src/server/devflag";
import { MAIL_FROM, MailError, RESEND_EMAILS_URL, sendMail } from "../src/server/mail";

const KEY = "re_TestKeyForTheTests_0123456789";
const TO = "player@example.com";
const MAIL = { to: TO, subject: "Your Globeyear code", text: "Your code is 123456." };

afterEach(() => {
  vi.unstubAllEnvs();
});

/** A stand-in for fetch that records each call and answers with `status` and `body`. */
function fakeFetch(status = 200, body: unknown = { id: "00000000-0000-4000-8000-000000000000" }) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return Response.json(body, { status });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

/** The MailError `fn` rejects with; fails the test if it rejects with anything else, or resolves. */
async function mailErrorOf(fn: () => Promise<unknown>): Promise<MailError> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof MailError) return e;
    throw e;
  }
  throw new Error("no error");
}

/** Everything an error carries that a log could print: its message, name, code and the chain of causes, as text. */
function everything(e: unknown): string {
  const seen: string[] = [];
  let current: unknown = e;
  for (let depth = 0; depth < 6 && typeof current === "object" && current !== null; depth++) {
    seen.push(JSON.stringify(current, Object.getOwnPropertyNames(current)));
    current = (current as { cause?: unknown }).cause;
  }
  return seen.join("\n");
}

describe("sendMail", () => {
  test("posts one email to Resend's API: from the sign-in address, to one address, with the key, a User-Agent and an idempotency key", async () => {
    const { fetch, calls } = fakeFetch();
    await sendMail(MAIL, { apiKey: KEY, fetch });

    expect(calls).toHaveLength(1);
    const [{ url, init }] = calls;
    expect(url).toBe(RESEND_EMAILS_URL);
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    const headers = new Headers(init.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(headers.get("content-type")).toBe("application/json");
    // Resend refuses a request without a User-Agent (403), and Node's fetch sends its own only by default
    expect(headers.get("user-agent")).toBe("globeyear-site");
    expect(headers.get("idempotency-key")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(init.body))).toEqual({ from: MAIL_FROM, to: [TO], subject: MAIL.subject, text: MAIL.text });
  });

  test("sends from the verified subdomain, mail.globeyear.com", () => {
    expect(MAIL_FROM).toMatch(/<[^@<>]+@mail\.globeyear\.com>$/);
  });

  test("a new idempotency key for each email, or the one it is given, so a retry of the same email is sent once", async () => {
    const { fetch, calls } = fakeFetch();
    await sendMail(MAIL, { apiKey: KEY, fetch });
    await sendMail(MAIL, { apiKey: KEY, fetch });
    await sendMail(MAIL, { apiKey: KEY, fetch, idempotencyKey: "code-7f3a" });
    const keys = calls.map((c) => new Headers(c.init.headers).get("idempotency-key"));
    expect(keys[0]).not.toBe(keys[1]);
    expect(keys[2]).toBe("code-7f3a");
  });

  test("reads RESEND_API_KEY when no key is given", async () => {
    vi.stubEnv("RESEND_API_KEY", KEY);
    const { fetch, calls } = fakeFetch();
    await sendMail(MAIL, { fetch });
    expect(new Headers(calls[0].init.headers).get("authorization")).toBe(`Bearer ${KEY}`);
  });

  test("fails closed without a key: not_configured, and nothing is sent", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const { fetch, calls } = fakeFetch();
    expect((await mailErrorOf(() => sendMail(MAIL, { fetch }))).code).toBe("not_configured");
    expect((await mailErrorOf(() => sendMail(MAIL, { apiKey: null, fetch }))).code).toBe("not_configured");
    expect(calls).toHaveLength(0);
  });

  test("a RESEND_API_KEY not shaped like a key is not_configured too, and nothing is sent", async () => {
    vi.stubEnv("RESEND_API_KEY", "not-a-resend-key-0123456789");
    const { fetch, calls } = fakeFetch();
    const error = await mailErrorOf(() => sendMail(MAIL, { fetch }));
    expect(error.code).toBe("not_configured");
    expect(everything(error)).not.toContain("not-a-resend-key-0123456789");
    expect(calls).toHaveLength(0);
  });

  test("refuses anything but one plain address, before sending: no list, no line break, no display name", async () => {
    const { fetch, calls } = fakeFetch();
    for (const to of ["", "a@b.example, c@d.example", "a@b.example\r\nBcc: c@d.example", "Name <a@b.example>", "no-at-sign", "a@b.example\n"]) {
      expect((await mailErrorOf(() => sendMail({ ...MAIL, to }, { apiKey: KEY, fetch }))).code, JSON.stringify(to)).toBe("bad_address");
    }
    expect(calls).toHaveLength(0);
  });

  test("an answer that is not 2xx is rejected, with its status and nothing of the email or the key", async () => {
    for (const status of [400, 401, 403, 422, 429, 500, 503]) {
      const { fetch } = fakeFetch(status, { name: "validation_error", message: `cannot send to ${TO}` });
      const error = await mailErrorOf(() => sendMail(MAIL, { apiKey: KEY, fetch }));
      expect(error.code, String(status)).toBe("rejected");
      expect(error.status).toBe(status);
      const text = everything(error);
      for (const secret of [TO, KEY, MAIL.subject, MAIL.text]) expect(text).not.toContain(secret);
    }
  });

  test("a failed connection or a timeout is unreachable, and keeps only the cause's name and code", async () => {
    const thrown = [
      Object.assign(new TypeError(`fetch failed for ${TO} with ${KEY}`), { cause: Object.assign(new Error(`connect to ${TO}`), { code: "ECONNREFUSED" }) }),
      new DOMException(`timed out sending to ${TO}`, "TimeoutError"),
    ];
    for (const failure of thrown) {
      const fetch = vi.fn(async () => {
        throw failure;
      }) as unknown as typeof globalThis.fetch;
      const error = await mailErrorOf(() => sendMail(MAIL, { apiKey: KEY, fetch }));
      expect(error.code).toBe("unreachable");
      expect(error.status).toBeUndefined();
      const text = everything(error);
      for (const secret of [TO, KEY, MAIL.subject, MAIL.text]) expect(text).not.toContain(secret);
    }
  });

  test("its errors are MailErrors with a fixed message per code", async () => {
    const { fetch } = fakeFetch(422);
    const error = await mailErrorOf(() => sendMail(MAIL, { apiKey: KEY, fetch }));
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("MailError");
    expect(error.message).toBe("the email sender refused the email");
  });
});

describe("the development mailbox (src/server/dev-outbox.ts)", () => {
  test("with its key and the development pages on, the email is kept, not sent", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("GLOBEYEAR_DEV_PAGES", "1");
    const { fetch, calls } = fakeFetch();
    const to = "outbox-kept@example.com";
    await sendMail({ ...MAIL, to }, { apiKey: DEV_OUTBOX_KEY, fetch });
    expect(calls).toEqual([]);
    expect(devOutboxFor(to)).toEqual([{ ...MAIL, to }]);
  });

  test("with the development pages off, as on a deployed site, the same key goes to Resend and nothing is kept", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("GLOBEYEAR_DEV_PAGES", "");
    const { fetch, calls } = fakeFetch(401);
    const to = "outbox-sent@example.com";
    expect((await mailErrorOf(() => sendMail({ ...MAIL, to }, { apiKey: DEV_OUTBOX_KEY, fetch }))).code).toBe("rejected");
    expect(calls.map((c) => c.url)).toEqual([RESEND_EMAILS_URL]);
    expect(devOutboxFor(to)).toEqual([]);
  });

  test("any other key is sent to Resend even with the development pages on", async () => {
    vi.stubEnv("GLOBEYEAR_DEV_PAGES", "1");
    const { fetch, calls } = fakeFetch();
    await sendMail({ ...MAIL, to: "outbox-other@example.com" }, { apiKey: KEY, fetch });
    expect(calls).toHaveLength(1);
    expect(devOutboxFor("outbox-other@example.com")).toEqual([]);
  });
});
