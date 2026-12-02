// The secret that signs the anonymous player cookie, PLAYER_COOKIE_SECRET, read from the environment and checked.
// Server only: it is the key to every player's cookie.
//
// It is checked twice. src/instrumentation.ts checks it once when the server starts, so a server without it fails at
// start-up, not at its first player. player.ts checks it again each time it signs or reads a cookie, so no path can
// ever sign with an empty or short key, even one that skips the start-up check (a test, a script).
// This file is its own small module, apart from player.ts, so the start-up check loads only this and not the
// database client or Next.js's request functions.
//
// The errors name the variable and the rule, never the value, and give no length beyond "under 32 characters".
import "server-only";

/** The fewest characters the secret may have. */
export const MIN_SECRET_LENGTH = 32;

/** Returns `secret` if it is set and at least MIN_SECRET_LENGTH characters long, and throws otherwise. */
export function checkSecret(secret: string | undefined): string {
  if (secret === undefined || secret === "") {
    throw new Error(
      `PLAYER_COOKIE_SECRET is not set: put a random value of at least ${MIN_SECRET_LENGTH} characters in .env or the environment`,
    );
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `PLAYER_COOKIE_SECRET is under ${MIN_SECRET_LENGTH} characters: use a random value of at least ${MIN_SECRET_LENGTH}`,
    );
  }
  return secret;
}

/** PLAYER_COOKIE_SECRET from `env` (the process's environment by default), checked by checkSecret. */
export function playerSecret(env: Record<string, string | undefined> = process.env): string {
  return checkSecret(env.PLAYER_COOKIE_SECRET);
}
