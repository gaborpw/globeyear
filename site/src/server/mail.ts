// The sign-in emails' sender (docs/sign-in-design.md, sections 3.1 and 3.4): one email at a time through Resend's
// HTTPS API, from Peter's Resend account and its verified domain mail.globeyear.com. Railway allows outbound SMTP only
// on its Pro plan, so the site calls the API (`POST https://api.resend.com/emails`) rather than SMTP. Server only.
//
// It fails closed. Without RESEND_API_KEY, or with one not shaped like a key, nothing is sent and the caller gets a
// MailError (`not_configured`); an address that is not one plain address is refused before anything is sent; an
// answer that is not 2xx, a failed connection and a timeout are MailErrors too, never a silent success.
//
// Nothing here logs, and no MailError holds the address, the subject, the text, the key or Resend's answer: only a
// code, the HTTP status, and a failed connection's error name and code. A caller that logs one (src/server/errors.ts,
// internal) logs no more than that.
//
// Resend's API (resend.com/docs/api-reference/introduction and emails/send-email, read 5 December 2026): the key goes in
// `Authorization: Bearer`, a request with no User-Agent is refused with 403, and an Idempotency-Key makes Resend send
// an email once however many times the same request is retried, for 24 hours.
import "server-only";
import { randomUUID } from "node:crypto";
import { keepInDevOutbox, usesDevOutbox } from "./dev-outbox";
import { resendApiKey } from "./env";

/** Resend's endpoint that sends one email. */
export const RESEND_EMAILS_URL = "https://api.resend.com/emails";

/** Who the sign-in emails come from: an address on the subdomain verified in Resend, which receives nothing. */
export const MAIL_FROM = "Globeyear <sign-in@mail.globeyear.com>";

/** How long a send may take before it is given up as unreachable: 10 seconds. */
export const MAIL_TIMEOUT_MS = 10_000;

/** One email: to one address, with a subject and plain text. */
export type Mail = { to: string; subject: string; text: string };

/**
 * What the sender works with; each defaults to the real one. `apiKey` null means no key (as an unset RESEND_API_KEY).
 * `idempotencyKey` names this email, so that a retry of it is sent once; by default each call is a new email.
 */
export type MailDeps = { apiKey?: string | null; fetch?: typeof globalThis.fetch; idempotencyKey?: string };

/** Why an email was not sent. */
export type MailErrorCode = "not_configured" | "bad_address" | "rejected" | "unreachable";

const MESSAGES: Record<MailErrorCode, string> = {
  not_configured: "the email sender is not configured",
  bad_address: "the email address is not one plain address",
  rejected: "the email sender refused the email",
  unreachable: "the email sender could not be reached",
};

/** An email that was not sent: a fixed message per code, Resend's HTTP status when it answered, and nothing else. */
export class MailError extends Error {
  readonly code: MailErrorCode;
  readonly status?: number;

  constructor(code: MailErrorCode, options: { status?: number; cause?: unknown } = {}) {
    super(MESSAGES[code]);
    this.name = "MailError";
    this.code = code;
    if (options.status !== undefined) this.status = options.status;
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

/** A failed connection cut down to its name and code, and its cause's: their messages may hold the address or host. */
function scrubbed(e: unknown, depth = 0): unknown {
  if (typeof e !== "object" || e === null || depth >= 4) return undefined;
  const from = e as { name?: unknown; code?: unknown; cause?: unknown };
  const out: { name?: string; code?: string; cause?: unknown } = {};
  if (typeof from.name === "string") out.name = from.name;
  if (typeof from.code === "string" || typeof from.code === "number") out.code = String(from.code);
  const cause = scrubbed(from.cause, depth + 1);
  if (cause !== undefined) out.cause = cause;
  return out;
}

/**
 * One plain address: no list, no display name, no space or control character, one `@` with something on each side,
 * and no longer than 254 characters (the account table's limit). Resend's API takes a list and display names; the
 * sign-in emails never need either, so nothing that could become one is passed on.
 */
function isPlainAddress(to: string): boolean {
  return to.length <= 254 && /^[^@\s,;<>"()\u0000-\u001f\u007f]+@[^@\s,;<>"()\u0000-\u001f\u007f]+$/.test(to);
}

/**
 * Sends `mail` through Resend, and resolves once Resend has accepted it. Rejects with a MailError: `not_configured`
 * without a key or with one not shaped like a key, `bad_address` for anything but one plain address (both before
 * anything is sent), `rejected` for an answer that is not 2xx (its status kept), and `unreachable` for a failed
 * connection or a send that took over MAIL_TIMEOUT_MS.
 */
export async function sendMail(mail: Mail, deps: MailDeps = {}): Promise<void> {
  let apiKey: string | null;
  try {
    apiKey = deps.apiKey === undefined ? resendApiKey() : deps.apiKey;
  } catch {
    // a key not shaped like one; the start-up check refuses it too, so this is for a path that skipped that check
    apiKey = null;
  }
  if (apiKey === null) throw new MailError("not_configured");
  if (!isPlainAddress(mail.to)) throw new MailError("bad_address");
  // The browser tests' mailbox: only with its own key and the development pages on, never on a deployed site.
  if (usesDevOutbox(apiKey)) return keepInDevOutbox(mail);
  const fetch = deps.fetch ?? globalThis.fetch;

  let answer: Response;
  try {
    answer = await fetch(RESEND_EMAILS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "User-Agent": "globeyear-site",
        "Idempotency-Key": deps.idempotencyKey ?? randomUUID(),
      },
      body: JSON.stringify({ from: MAIL_FROM, to: [mail.to], subject: mail.subject, text: mail.text }),
      signal: AbortSignal.timeout(MAIL_TIMEOUT_MS),
      // Resend's answer to a send is never a redirect; following one would send the key elsewhere.
      redirect: "error",
    });
  } catch (e) {
    throw new MailError("unreachable", { cause: scrubbed(e) });
  }
  // The body is read and dropped either way: it may echo the address, and an unread body holds the connection.
  await answer.arrayBuffer().catch(() => undefined);
  if (!answer.ok) throw new MailError("rejected", { status: answer.status });
}
