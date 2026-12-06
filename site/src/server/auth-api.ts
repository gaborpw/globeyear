// The sign-in API's request handlers, one per route (src/app/api/auth/), kept out of the route files for the same
// reason as src/server/api.ts: the database tests call them with their own database, clock, cookie store, rate limiter
// and switch: asking for an emailed code and checking it (docs/sign-in-design.md, sections 3.1 and 5), and signing out
// (section 7).
//
// Every handler, first: sign-in must be on (SIGN_IN, src/server/env.ts), else a bare 404, as if the route did not exist;
// then checkSignInPost (src/server/http.ts, section 8.2): JSON, from this site's own https origin, same-origin. Every
// answer has Cache-Control: private, no-store, and every error the one shape of src/server/errors.ts.
//
// Rate limits: 30 requests a minute per client address over these routes together (in memory, src/server/ratelimit.ts),
// and for the code routes section 5's limits, kept in Postgres (src/server/login-code.ts): codes asked for and codes
// checked per client address, and codes asked for per client network a day (429 past them); codes per address and
// for the whole site (past them, the same answer and no email, so no answer says which addresses play or are
// limited). The site's cap alerts the contact address once.
import "server-only";
import { cookies as requestCookies } from "next/headers";
import { db as defaultDb } from "./db/client";
import type { Db } from "./db/client";
import { signInOn } from "./env";
import { z } from "zod";
import { ApiError, NO_STORE, answerError, report } from "./errors";
import { checkSignInPost, clientIp, json, parseJson, readBody } from "./http";
import { SIGN_IN_LIMITS, checkCode, countHit, ipNetwork, issueCode } from "./login-code";
import type { SignInLimits } from "./login-code";
import { sendMail } from "./mail";
import type { Mail } from "./mail";
import { playerSecret } from "./env";
import { completeSignIn, isAccountEmail } from "./sign-in";
import type { CookieJar } from "./player";
import { limit } from "./ratelimit";
import type { Limiter } from "./ratelimit";
import { SESSION_COOKIE, expiredSessionCookie, invalidateAccountSessions, invalidateSession, validateSession } from "./session";

/** Requests a minute per address over the sign-in routes. */
export const AUTH_LIMIT = { max: 30, windowMs: 60_000 };

/** What the handlers work with; each defaults to the real one. `signIn` stands in for SIGN_IN in tests. */
export type AuthDeps = {
  db?: Db;
  secret?: string;
  cookies?: CookieJar;
  now?: () => Date;
  limiter?: Pick<Limiter, "limit">;
  signIn?: boolean;
  send?: (mail: Mail) => Promise<void>;
  limits?: SignInLimits;
};

/** Where the site's daily cap alert goes: the contact address the privacy page names, forwarded to Peter. */
export const CONTACT_ADDRESS = "privacy@globeyear.com";

/** The answer while sign-in is dark: 404 with no body, as for an address the site does not have. */
function dark(): Response {
  return new Response(null, { status: 404, headers: { "Cache-Control": NO_STORE } });
}

/** The checks every sign-in POST starts with, in order: the switch is checked by the caller; then origin, then rate. */
function admit(request: Request, deps: AuthDeps): void {
  checkSignInPost(request);
  const { max, windowMs } = AUTH_LIMIT;
  if (!(deps.limiter ?? { limit }).limit(`auth:ip:${clientIp(request.headers)}`, max, windowMs)) throw new ApiError("too_many");
}

/**
 * POST /api/auth/sign-out: ends this browser's session, if it has one, and expires its cookie. Answers
 * `{ signedIn: false }` whether or not there was a session, so it says nothing about the cookie it was sent. The
 * browser then plays as a new, empty anonymous player: its anonymous games joined the account at sign-in.
 */
export async function signOutPost(request: Request, deps: AuthDeps = {}): Promise<Response> {
  if (!(deps.signIn ?? signInOn())) return dark();
  try {
    admit(request, deps);
    const jar = deps.cookies ?? (await requestCookies());
    await invalidateSession(jar.get(SESSION_COOKIE)?.value, { db: deps.db ?? defaultDb() });
    jar.set(SESSION_COOKIE, "", expiredSessionCookie());
    return json({ signedIn: false });
  } catch (e) {
    return answerError(e, "POST /api/auth/sign-out");
  }
}

/**
 * POST /api/auth/sign-out-everywhere: ends every session of this browser's account, this one's included, and no other
 * account's, then expires this browser's cookie. Needs a good session: without one it is `signed_out` (401) and ends
 * nothing, since the account is known only from the session.
 */
export async function signOutEverywherePost(request: Request, deps: AuthDeps = {}): Promise<Response> {
  if (!(deps.signIn ?? signInOn())) return dark();
  try {
    admit(request, deps);
    const jar = deps.cookies ?? (await requestCookies());
    const database = deps.db ?? defaultDb();
    const found = await validateSession(jar.get(SESSION_COOKIE)?.value, { db: database, now: deps.now });
    if (found === null) throw new ApiError("signed_out");
    await invalidateAccountSessions(found.accountId, { db: database });
    jar.set(SESSION_COOKIE, "", expiredSessionCookie());
    return json({ signedIn: false });
  } catch (e) {
    return answerError(e, "POST /api/auth/sign-out-everywhere");
  }
}

/** A body with an address: a string, at most 320 characters before it is trimmed. */
const CODE_BODY = z.object({ email: z.string().max(320) });

/** A body with an address and a code, as typed. */
const VERIFY_BODY = z.object({ email: z.string().max(320), code: z.string().max(16) });

/** The address as the account keeps it, lower-cased and trimmed, or bad_request when it is not one. */
function addressOf(email: string): string {
  const normal = email.trim().toLowerCase();
  if (!isAccountEmail(normal)) throw new ApiError("bad_request");
  return normal;
}

/** The email that carries a code. The code is in the text only: a subject shows in notifications and in logs. */
function codeMail(to: string, code: string): Mail {
  return {
    to,
    subject: "Your Globeyear sign-in code",
    text: [
      `Your Globeyear sign-in code is ${code}.`,
      "",
      "Type it on the page that asked for it. It works for 10 minutes, once.",
      "",
      "If you did not ask for it, you can ignore this email: nobody can sign in without the code.",
    ].join("\n"),
  };
}

/**
 * POST /api/auth/code `{ email }`: emails a new sign-in code to the address, replacing any it had. Answers
 * `{ sent: true }` whether the address has an account or not, and also when the address or the site has reached its
 * limit or the email could not be sent (then nothing is sent, and a failure is logged without the address). Only too
 * many requests from one client address, or its network in a day, are refused (too_many). A code that could not be
 * stored is an error (internal), never `{ sent: true }`. Old codes, limits and sessions are cleared by the server's
 * hourly sweep (src/server/sweeper.ts), not here, so a failed clean-up never stops a code request.
 */
export async function codePost(request: Request, deps: AuthDeps = {}): Promise<Response> {
  if (!(deps.signIn ?? signInOn())) return dark();
  try {
    admit(request, deps);
    const body = CODE_BODY.safeParse(parseJson(await readBody(request)));
    if (!body.success) throw new ApiError("bad_request");
    const email = addressOf(body.data.email);
    const limits = deps.limits ?? SIGN_IN_LIMITS;
    const code = { db: deps.db ?? defaultDb(), secret: deps.secret ?? playerSecret(), now: deps.now };

    const client = clientIp(request.headers);
    if ((await countHit("ip-codes", client, limits.ipCodes, code)) > limits.ipCodes.max) throw new ApiError("too_many");
    if ((await countHit("ip-codes-day", ipNetwork(client), limits.ipCodesDay, code)) > limits.ipCodesDay.max) throw new ApiError("too_many");
    const short = await countHit("address-short", email, limits.addressShort, code);
    const day = await countHit("address-day", email, limits.addressDay, code);
    if (short > limits.addressShort.max || day > limits.addressDay.max) return json({ sent: true });
    const site = await countHit("site", "site", limits.siteDay, code);
    if (site > limits.siteDay.max) return json({ sent: true });

    // Stored first, outside the mail's catch: a code that could not be stored is an error, not a quiet success.
    const issued = await issueCode(email, code);
    const send = deps.send ?? ((mail: Mail) => sendMail(mail));
    try {
      await send(codeMail(email, issued));
    } catch (e) {
      report(e, "POST /api/auth/code");
    }
    if (site === limits.siteDay.max) {
      const alert = {
        to: CONTACT_ADDRESS,
        subject: "Globeyear sign-in: daily code limit reached",
        text: `Globeyear has taken ${site} sign-in code requests today (UTC), its daily limit; some emails among them may have failed. No more codes are sent until the next UTC day. Look at the logs if this was not expected.`,
      };
      await send(alert).catch((e: unknown) => void report(e, "POST /api/auth/code alert"));
    }
    return json({ sent: true });
  } catch (e) {
    return answerError(e, "POST /api/auth/code");
  }
}

/**
 * POST /api/auth/verify `{ email, code }`: checks the code against the address it was sent to and, when it is the good
 * one, signs the browser in (src/server/sign-in.ts, completeSignIn) and answers `{ signedIn: true, created, joined }`.
 * A wrong, spent, expired or used-up code, or none for the address, is wrong_code: the same answer for all. Too many
 * checks from one client address are too_many.
 */
export async function verifyPost(request: Request, deps: AuthDeps = {}): Promise<Response> {
  if (!(deps.signIn ?? signInOn())) return dark();
  try {
    admit(request, deps);
    const body = VERIFY_BODY.safeParse(parseJson(await readBody(request)));
    if (!body.success) throw new ApiError("bad_request");
    const email = addressOf(body.data.email);
    const limits = deps.limits ?? SIGN_IN_LIMITS;
    const secret = deps.secret ?? playerSecret();
    const code = { db: deps.db ?? defaultDb(), secret, now: deps.now };

    if ((await countHit("ip-checks", clientIp(request.headers), limits.ipChecks, code)) > limits.ipChecks.max) throw new ApiError("too_many");
    if (!(await checkCode(email, body.data.code, code))) throw new ApiError("wrong_code");
    const signedIn = await completeSignIn(email, { db: code.db, secret, cookies: deps.cookies, now: deps.now });
    return json({ signedIn: true, created: signedIn.created, joined: signedIn.joined });
  } catch (e) {
    return answerError(e, "POST /api/auth/verify");
  }
}
