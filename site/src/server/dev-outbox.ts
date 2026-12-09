// The development mailbox: where the sign-in emails go in the browser tests, so a test can read the code it was sent
// (e2e/sign-in.spec.ts). Used only when the development pages are on (GLOBEYEAR_DEV_PAGES=1 or `next dev`,
// src/server/devflag.ts) and RESEND_API_KEY is DEV_OUTBOX_KEY; a deployed site has neither, and sends through Resend.
// The emails stay in this server process's memory, the latest 100, and are read at /dev/outbox. Server only.
import "server-only";
import { DEV_OUTBOX_KEY, devPagesOn } from "./devflag";
import type { Mail } from "./mail";

const KEEP = 100;

/** The kept emails, oldest first, on globalThis so a module loaded twice (route and server code) shares them. */
function box(): Mail[] {
  const g = globalThis as { __globeyearDevOutbox?: Mail[] };
  g.__globeyearDevOutbox ??= [];
  return g.__globeyearDevOutbox;
}

/** Whether an email with this key goes to the development mailbox rather than to Resend. */
export function usesDevOutbox(apiKey: string): boolean {
  return apiKey === DEV_OUTBOX_KEY && devPagesOn();
}

/** Keeps `mail` in the development mailbox. */
export function keepInDevOutbox(mail: Mail): void {
  const kept = box();
  kept.push({ to: mail.to, subject: mail.subject, text: mail.text });
  if (kept.length > KEEP) kept.splice(0, kept.length - KEEP);
}

/** The emails kept for `to`, newest first. */
export function devOutboxFor(to: string): Mail[] {
  return box()
    .filter((m) => m.to === to)
    .reverse();
}
