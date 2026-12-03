// GET /api/health: the address Railway asks when a new deployment starts, before it sends players to it
// (docs.railway.com/deployments/healthchecks). It answers 200 `{ ok: true }` once this server can play a round's
// first step: it started (so src/instrumentation.ts found PLAYER_COOKIE_SECRET and DAILY_EPOCH; without them Next.js
// answers every request, this one included, with a 500) and the map data in data/ is there and parses.
//
// What it does not check, and why:
// - The database. Railway asks only while a deployment starts and never again after it is live, and the pre-deploy
//   command (`npm run db:migrate`) has just reached the same database with the same DATABASE_URL, so a check here
//   adds little there. On a platform that does ask again and restarts a server that fails, a database that is down
//   for a minute would restart a healthy server over and over, which only makes things worse.
// - Nothing is counted against a rate limit: the check makes no player, sets no cookie, reads no request data and
//   does the same small fixed work every time (the catalogue is read from disk once per process and kept).
//
// The answer holds nothing else: no version, no counts, no path. A failure is the API's one error shape, logged with
// its request id and the error's name, never its message (which would name the data folder).
import "server-only";
import { loadCatalogue } from "./catalogue";
import { answerError } from "./errors";
import { json } from "./http";

/** What the check reads: the map data folder (data/ in the working directory by default), for the tests. */
export type HealthDeps = { dataDir?: string };

/** 200 `{ ok: true }` when the map data loads; the internal error otherwise. */
export function healthGet(deps: HealthDeps = {}): Response {
  try {
    loadCatalogue(deps.dataDir);
    return json({ ok: true });
  } catch (e) {
    return answerError(e, "GET /api/health");
  }
}
