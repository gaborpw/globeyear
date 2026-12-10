# Security audit: what was never reviewed

The first run of Peter's security-audit skill (3 December 2026, commit `14170a2`, standard profile) stopped in its
hunting phase. Peter decided not to finish or repeat it (design section 17, item 11). Its partial report is
`~/security-audit-skill/globeyear/run-1/REPORT.md`, outside the repository, marked incomplete.

So nothing below has been audited. Each line is an accepted gap, not clean coverage. Where a later pull request
hardened the area anyway, it says which; that change has its own tests but was not audited either.

## How far the run got

- 50 units: 37 read by a hunter, 4 with a lead, 9 never reviewed.
- No lead was independently checked. No coverage critic ran.
- `next build`, `next start`, a browser and Railway's edge were never run by the audit.

## Never reviewed

| Area | Status |
| --- | --- |
| Rate limits per player and per address (`src/server/ratelimit.ts`) | Not reviewed. The limiter's 50,000-key cap (10,000 until 10 December 2026, raised with the per-address limits) evicts live windows when full. Since 10 December 2026 an address's limits are five times a player's (Peter's choice, for classrooms on one network), so one address gets more before it is stopped. |
| The client address rule (`clientIp`, IPv6 /64, `TRUSTED_PROXY_HOPS`) | Not reviewed. Railway's real `X-Forwarded-For` was measured on 4 December 2026 from the laptop ("<client>, <edge>", so `TRUSTED_PROXY_HOPS` is 2); the phone run is pending (docs/deploy.md, "Measuring the forwarded headers"). The spread's per-address cap (PR 18) now depends on it too. |
| The 2 KB body cap under chunked bodies, and slow parsing | Not reviewed. |
| `GET /api/puzzle/{id}/map` and `/names` without a rate limit | Hardened: 120 a minute per address each (PR 19), 600 since 10 December 2026. Each 404 still writes a log line. |
| Database pool starvation, and table and key growth over time | Not reviewed. `result.spread_key` (PR 18) is kept forever. |
| Fatal errors and what a crash leaves behind | Not reviewed. |
| `GET /_next/image` (found late, never hunted) | Hardened: the image optimiser is off, and a browser test checks it answers 404 (PR 19). |

## The three leads (unvalidated)

| Lead | Status |
| --- | --- |
| The spread counted cookieless results, so one client could rewrite it | Hardened (PR 18): only results whose browser sent its cookie back count, at most three per address per daily. |
| The five-player minimum counted results the asker made, so one score could be read back | Hardened (PR 18) for one address. Several addresses together, or two reads compared over time, can still narrow a score. |
| The cookie had no `__Host-` prefix, so it could be planted | Hardened (PR 19): the cookie is `__Host-gy_player`; the old name still finds its player. |

## Hardening notes not acted on

From the report's list of 54; the rest are in `collected/<hunter>.hardening.json` beside it.

- A random guess's date is not checked against `DAILY_EPOCH`.
- `isDevPage` tests the raw path (`/%64ev/globe`); the handlers' own check still answers 404.
- The forwarded-headers measurement turns `/dev/globe` on too; `/dev/forwarded` could have its own switch.
- `site/Dockerfile`: `DATA_RELEASE_TOKEN` is a build `ARG`. Keep its expiry short; delete it once the repository is
  public.
- Confirm on Railway that Postgres has no public TCP proxy.
- `.github/workflows/release.yml`: the on-main check reads the tagged commit; add `--verify-tag`; consider a tag
  ruleset and immutable releases. `ci.yml`: add `persist-credentials: false`. Confirm the pinned action SHAs.
- `site/scripts/sync-data.ts`: no timeout or size cap on the download.
- `fromThisSite` does not compare the scheme (`http://<site host>` passes).
- No `Cross-Origin-Resource-Policy` or `Cross-Origin-Opener-Policy` header.
- `src/server/db/client.ts`: no `onnotice`, so Postgres notices are logged raw.
- Deleting a player cascaded to other players' results on that player's random puzzles. Done: migration 0003
  sets a deleted player's random puzzles to no owner instead (sign-in build step 1).
- A catalogue entry with `firstYear == lastYear` makes every guess a 500.
- A data release that drops the years of a stored day leaves that day with no daily. A release that only renames a
  map (new holders, new id) no longer does: its index aliases the old id (`src/aliases.ts`, `data/released-ids.json`).
- The test-database guard (`test/db/target.ts`) returns the raw address it checked, so a crafted address with a tab
  can parse differently in postgres.js (found in the Claude review of PR 19; test machines only).
- Dependabot: `esbuild` up to 0.24.2 in `site/package-lock.json` (development only, the dev server).

## Done anyway

- PR 18: the spread's counting and per-address cap.
- PR 19: `images: { unoptimized: true }`; the `__Host-gy_player` cookie; a daily takes a guess only for its own
  date; rate limits on map and names; the browser tests refuse a database that is not on this machine, and never
  reuse a server already on their port.
- PR 20: `NODE_ENV` joins `GLOBEYEAR_DEV_PAGES` on the deploy doc's "never set on the service" list.
