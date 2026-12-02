// A stand-in for Next.js's cookie store, for the player tests (test/player.test.ts, test/db/player.db.test.ts). It
// answers `get` from the cookies the test gives it, as if the browser had sent them, and records every `set`.
import type { CookieJar, PlayerCookieOptions } from "../src/server/player";

export type SetCall = { name: string; value: string; options: PlayerCookieOptions };

/** A cookie store holding `cookies`; `set` lists, in order, every cookie set on it. */
export function cookieJar(cookies: Record<string, string> = {}): { jar: CookieJar; set: SetCall[] } {
  const set: SetCall[] = [];
  const jar: CookieJar = {
    get: (name) => (Object.hasOwn(cookies, name) ? { value: cookies[name] } : undefined),
    set: (name, value, options) => {
      set.push({ name, value, options });
    },
  };
  return { jar, set };
}
