// The sign-in API's request handlers, one per route (src/app/api/auth/), kept out of the route files for the same
// reason as src/server/api.ts: the database tests call them with their own database, clock, cookie store, rate limiter
// and switch. This file grows with the sign-in pieces; for now it signs out (docs/sign-in-design.md, section 7).
//
// Every handler, first: sign-in must be on (SIGN_IN, src/server/env.ts), else a bare 404, as if the route did not exist;
// then checkSignInPost (src/server/http.ts, section 8.2): JSON, from this site's own https origin, same-origin. Every
// answer has Cache-Control: private, no-store, and every error the one shape of src/server/errors.ts.
//
// Rate limit: 30 requests a minute per address over these routes together (in memory, src/server/ratelimit.ts).
// Signing out guesses nothing, so it needs no limit kept in Postgres; the code routes of the next piece will.
import "server-only";
import { cookies as requestCookies } from "next/headers";
import { db as defaultDb } from "./db/client";
import type { Db } from "./db/client";
import { signInOn } from "./env";
import { ApiError, NO_STORE, answerError } from "./errors";
import { checkSignInPost, clientIp, json } from "./http";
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
};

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
