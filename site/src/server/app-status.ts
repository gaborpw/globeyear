// GET /api/app: what the iPhone app (mobile/) asks when it starts, and again when somebody signs in or out: the oldest
// version of the app that still works, whether sign-in is on, and whether this player is signed in.
//
// It has a limit of its own, 300 a minute per address. /api/auth/me also says who is signed in, but it shares the
// sign-in routes' 30 a minute, so a class opening the app on one network would block sign-in for everyone there.
//
// "Signed in" is having the session cookie, not checked against the database, as the site's own account button has it
// (src/components/AccountButton.tsx): it only picks how a button looks, and the account screen asks for real. So this
// reads no database, makes no player and sets no cookie.
import "server-only";
import { cookies as requestCookies } from "next/headers";
import { appMinVersion, signInOn } from "./env";
import { ApiError, answerError } from "./errors";
import { clientIp, json } from "./http";
import type { CookieJar } from "./player";
import { APP_ADDRESS_LIMIT, limit } from "./ratelimit";
import type { Limiter } from "./ratelimit";
import { SESSION_COOKIE } from "./session";

/**
 * The answer. Versions of the app stay on phones for years, so a field may be added here but never renamed or removed
 * while a version that reads it is still allowed.
 */
export type AppStatus = { minVersion: string; signIn: boolean; signedIn: boolean };

/** What the handler works with; each defaults to the real one. */
export type AppStatusDeps = { cookies?: Pick<CookieJar, "get">; limiter?: Pick<Limiter, "limit">; env?: Record<string, string | undefined> };

export async function appStatusGet(request: Request, deps: AppStatusDeps = {}): Promise<Response> {
  try {
    const { max, windowMs } = APP_ADDRESS_LIMIT;
    if (!(deps.limiter ?? { limit }).limit(`app:ip:${clientIp(request.headers)}`, max, windowMs)) throw new ApiError("too_many");
    const signIn = signInOn(deps.env);
    const jar = deps.cookies ?? (await requestCookies());
    const status: AppStatus = { minVersion: appMinVersion(deps.env), signIn, signedIn: signIn && Boolean(jar.get(SESSION_COOKIE)?.value) };
    return json(status);
  } catch (e) {
    return answerError(e, "GET /api/app");
  }
}
