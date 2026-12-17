# Deploying the site

How the site in `site/` runs on Railway, and how to set it up the first time. Written for Task 12 of the site plan
(`docs/superpowers/plans/2026-12-01-globeyear-site-m1.md`). Nothing here has been created on Railway, Cloudflare or
GitHub yet: every live step below waits for Peter's yes, step by step.

Railway's documentation was read on 2 December 2026. Railway changes often, so check the pages linked under "Sources"
again before each live step.

## What runs where

One Railway project, one environment (`production`), two services:

| Service | What it is | Source |
| --- | --- | --- |
| `site` | The Next.js server | This repository, root directory `site` |
| `Postgres` | Railway's managed Postgres | Railway's database template |

The site reaches Postgres over Railway's private network through `DATABASE_URL`. The database gets no public
access (no TCP proxy), so nothing outside the project can reach it.

One instance of the site, never more: the rate limits are kept in the server's memory (`src/server/ratelimit.ts`),
so two instances would each keep their own counts.

## How the site is built and started

Railway builds `site/Dockerfile`. It always uses a `Dockerfile` it finds at the root of the service's source
directory, and the root directory is `site`.

Why a Dockerfile and not `railway.json`: Railway's Config as Code (`railway.json`, `railway.toml`) is deprecated.
Its pages say new services cannot opt into it, and that existing files stop being read on 1 January 2027. Its
replacement, Infrastructure as Code (`.railway/railway.ts`), is applied by the Railway CLI, needs the `railway` npm
package installed in the repository, and its reference does not cover watch paths or the restart policy. So the
Dockerfile fixes what can live in the repository (Node 24, the build, the start command, the user), and the few
settings that live only on the service are listed under "Service settings" below, to be set once by hand.

What the Dockerfile does:

1. Installs every dependency with `npm ci --ignore-scripts`, as CI does: no package runs code while installing.
2. Downloads the map files from the pinned data release (`npm run data`, `scripts/sync-data.ts`), using
   `DATA_RELEASE`, `DATA_SHA256` and, while the repository is private, `DATA_RELEASE_TOKEN`. The archive is refused
   unless its SHA-256 matches. `dist/` is not in the repository, so a build without `DATA_RELEASE` stops at once and
   says so. This step runs in a stage of its own, and only `data/` is copied out of it: the token is not in the image
   that runs.
3. Runs `next build` (not `npm run build`, whose first step would fetch the data again).
4. Builds the image that runs: production dependencies only, the build, `data/`, `drizzle/` and
   `scripts/migrate.ts`. It runs as the `node` user, and the files are owned by root, so the server cannot change
   them.
5. Starts `next start --hostname 0.0.0.0`. `next start` listens on the port in `PORT`, which Railway sets.

It serves the build with `next start`, the same server the browser tests check, and not with Next.js's
`output: "standalone"`. Railway's Next.js guide suggests standalone for a smaller image, but standalone tracing would
leave out Drizzle's migrator and `drizzle/`, which the pre-deploy command needs, and cannot see the map files, which
the server reads from `data/` at run time. Next.js's own docs say `next start` supports every feature. The cost is
a larger image (about 970 MB, as Docker reports it locally).

Railway gives a service variable to a Dockerfile build only when the Dockerfile names it with `ARG`. The Dockerfile
names only the three `DATA_*` variables. `DATABASE_URL`, `PLAYER_COOKIE_SECRET` and `DAILY_EPOCH` are read when the
server starts, never during the build.

## Variables

By name only. No value is ever written in the repository, in an issue, in a pull request or in chat.

| Name | Where it comes from | Read at |
| --- | --- | --- |
| `DATABASE_URL` | A reference to the Postgres service: `${{Postgres.DATABASE_URL}}`, the private address | Start and pre-deploy |
| `PLAYER_COOKIE_SECRET` | Generated for Railway, at least 32 characters, then sealed (see below) | Start |
| `DAILY_EPOCH` | The UTC date of the day before the first deploy, as `YYYY-MM-DD` | Start |
| `DATA_RELEASE` | The tag of the data release, like `v0.1.0`, from the release page | Build |
| `DATA_SHA256` | The `SHA-256:` line in that release's notes | Build |
| `DATA_RELEASE_TOKEN` | A fine-grained GitHub token (see below), sealed, only while the repository is private | Build |
| `NEXT_TELEMETRY_DISABLED` | `1`. The Dockerfile sets it too; setting it on the service as well is harmless | Build and start |
| `FIVE_MAP_FROM` | Optional, normally unset: every day is five maps. `off` for one map a day, or a date (see below) | Start |
| `RESEND_API_KEY` | A Resend key with sending access to `mail.globeyear.com` only, made and pasted by Peter, sealed (see below) | Start and each sign-in email |
| `SIGN_IN` | Normally unset: sign-in is on. `off` turns it off (see below) | Start and each request |
| `APP_MIN_VERSION` | Optional, normally unset: every version of the iPhone app works. A version like `1.2.0` makes older ones ask the player to update; set it only once that version is in the App Store | Start and each request |

Never set on the service:

- `GLOBEYEAR_DEV_PAGES`. It turns on the development pages (`/dev/globe` and `/dev/forwarded`). The only exception
  is the few minutes of the forwarded-headers measurement in "Step 4 checks".
- `NODE_ENV`. The Dockerfile sets `NODE_ENV=production`, and a service variable would override it. `test` or
  `development` would turn the development pages on too (`src/server/devflag.ts`), and `development` would also
  loosen the Content Security Policy.

Railway sets `PORT` and the `RAILWAY_*` variables itself. Nothing else needs setting.

### PLAYER_COOKIE_SECRET

It signs every player's cookie. Changing it later logs every player out of their stats, so set it once.

Railway's docs describe a `secret()` generator for templates only, not for a service's own variables, so generate
it on your Mac without printing it, paste it, then seal it:

1. In Terminal, run `openssl rand -base64 32 | tr -d '\n' | pbcopy`. Nothing is printed; the value is on the
   clipboard.
2. In Railway, on the `site` service, open **Variables**, add `PLAYER_COOKIE_SECRET` and paste.
3. Open the variable's three-dot menu and choose **Seal**. From then on Railway gives it to the server but never shows
   it again, in the dashboard or the API.
4. Copy something else, so the secret leaves the clipboard.

### RESEND_API_KEY

The key the sign-in emails are sent with (`src/server/mail.ts`), from Peter's Resend account. Only Peter makes it and
pastes it; no session sees it.

1. In Resend, open **API Keys**, choose **Create API Key**, name it `globeyear-site`, permission **Sending access**,
   domain `mail.globeyear.com` only.
2. Copy the key Resend shows once.
3. In Railway, on the `site` service, open **Variables**, add `RESEND_API_KEY`, paste, and **Seal** it.
4. Copy something else, so the key leaves the clipboard.

Without it nothing is sent: a code request fails closed. Set but not shaped like a Resend key (`re_` and no spaces),
it stops the server at start, and the previous deployment keeps serving.

### SIGN_IN

Sign-in (`docs/sign-in-design.md`) shipped dark and was switched on in code once the whole flow worked (Peter's yes,
5 December 2026), as the five-map daily was: unset, empty or `on`, sign-in is on. To turn it off, set `SIGN_IN` to
`off` and **Deploy**: its routes answer 404, `/account` and its footer link go, and a session signs nobody in, so
players play anonymously; signed-in browsers keep their session cookies until it is back on. Delete the variable (or
set `on`) to turn it on again. Any other value (`ON`, `true`) stops the server at start, as does sign-in on without
`RESEND_API_KEY`; the health check fails and the previous deployment keeps serving.

### DAILY_EPOCH

The date of daily puzzle number 1. Set it to the UTC day before the first deploy, so a player whose local date is
still the day before (UTC-12) gets puzzle number 1 rather than `bad_date`. Example: a first deploy on 3 December 2026
UTC takes `2026-12-02`. Never change it afterwards: every daily would get a new number, and streaks would break.

### FIVE_MAP_FROM

The five-map daily (`docs/five-map-daily.md`) is the default: leave the variable unset and every day of every era,
from `DAILY_EPOCH`'s, is five maps (Peter, 5 December 2026). It is not a secret, and it needs setting only to change
that:

- `off`: every day is one map, as at launch. For a rollback of the format.
- A date as `YYYY-MM-DD`, no earlier than `DAILY_EPOCH`: days before it are one map, days from it five.

Anything else stops the server at start: the health check fails and the previous deployment keeps serving. A change
applies with **Deploy**. Check afterwards that `/api/health` answers 200 and `GET /api/day?date=` today answers
`"maps":5` (or `1` with `off`).

Days played as one map before the switch keep their one result: each counts as a played day with that score, and a
finished five-map day on the same date takes its place. Random play stays one map at a time until random sets of five
ship (pull request 5 in `docs/five-map-daily.md`, section 7).

### DATA_RELEASE_TOKEN

Needed only while the repository is private. A fine-grained personal access token:

- Resource owner: `gaborpw`.
- Repository access: **Only select repositories**, `globeyear`.
- Repository permissions: **Contents: Read-only**. GitHub adds **Metadata: Read-only** by itself. Nothing else.
- Expiration: the shortest that suits (90 days, say), with a calendar note to replace it.

GitHub's permission table lists both endpoints the download uses ("Get a release by tag name" and "Get a release
asset") under Contents, read. `scripts/sync-data.ts` sends the token to `https://api.github.com` only, never to the
address the download is redirected to, and never prints it. Seal it on Railway as for the secret.

When the repository becomes public, delete the variable on Railway and revoke the token on GitHub; the build then
uses the public download address.

## Service settings

Set on the `site` service, once, by hand:

| Setting | Value | Why |
| --- | --- | --- |
| Source | GitHub `gaborpw/globeyear`, branch `main` | |
| Root directory | `site` | The site is its own npm project there |
| Builder | Dockerfile (detected) | `site/Dockerfile` |
| Watch paths | `/site/**` | Patterns count from the repository root, even with a root directory |
| Wait for CI | On | Deploys only once the Site workflow passes on that commit |
| Pre-deploy command | `npm run db:migrate` | Applies the migrations before the new version starts |
| Pre-deploy timeout | 120 seconds | It takes about a second; without a limit a stuck one holds the deploy |
| Healthcheck path | `/api/health` | Players are sent to a new deployment only after it answers 200 |
| Healthcheck timeout | 120 seconds | The server is ready in under a second here |
| Restart policy | On failure, 10 retries (Railway's default) | |
| Replicas | 1 | The rate limits live in memory |
| Region | The same as Postgres | |
| Public networking | Generate a Railway domain (the test address) | |

Watch paths: a change outside `site/` never redeploys the site. That is right for the data build too: the site
serves the release pinned in `DATA_RELEASE`, not what the root of the repository would build, so a change to the
data build reaches the site only when a new release is pinned. A change to the variables starts a new deployment
on its own.

### Pre-deploy command

Railway runs it in a separate container made from the new image, with the service's variables and the private
network, between the build and the start. If it fails, the deployment stops and the running version stays.
`scripts/migrate.ts` applies `drizzle/` with Drizzle's migrator, records what it applied, skips what is already
there, and never prints `DATABASE_URL` (only host and port).

Migrations only ever go forward. A rollback (below) brings back old code but not the old tables, so every migration
must keep working with the version before it (add columns and tables; drop them only in a later release).

Backups are off until someone turns them on (step 3 of the checklist below). Before deploying a migration that
changes or removes data (anything beyond adding a column, table or index), open the Postgres service's **Backups**
tab, check that a backup from the last day is listed, and take a manual one if it is not.

### Health check

`GET /api/health` answers 200 `{ "ok": true }`, `Cache-Control: private, no-store`, with the security headers.
It answers 200 only when:

- the server started, which means `PLAYER_COOKIE_SECRET` and `DAILY_EPOCH` passed the start-up check
  (`src/instrumentation.ts`; without them Next.js answers every request, this one included, with a 500), and
- the map data in `data/` is there and parses.

It does not query the database, on purpose. Railway asks only while a deployment starts, never after it is live, and
the pre-deploy command has just reached the same database with the same `DATABASE_URL`. A platform that keeps asking
and restarts what fails would restart a healthy server over and over while Postgres is down for a minute.

It makes no player, sets no cookie and is not rate limited: it reads nothing from the request and does the same
small work each time (the catalogue is read once per process). Railway's checker comes from
`healthcheck.railway.app`; the check does not look at the host. Failures use the API's one error shape and log the
request id, never the error's message.

## Pinning a new data release

1. A new tag is pushed at the root and the release workflow publishes `globeyear-data-<tag>.tgz` with two checksums
   in its notes (root `README.md`, "Releases"). The workflow refuses to build unless every release published before
   it, the one the site runs among them, is recorded in `data/released-ids.json`, so the new index aliases every map
   id it renamed.
2. On the `site` service, set `DATA_RELEASE` to the new tag and `DATA_SHA256` to the `SHA-256:` line of its notes
   (not `TAR-SHA-256:`).
3. Deploy the staged change. The build downloads the archive, refuses it unless the checksum matches, and builds
   with it.
4. Check `/api/health` answers 200, then play a random round.

A day or puzzle stored under a map id the new release renamed (its holders changed, as PR 31 renamed the maps of 1945
to 1954) keeps its map: the release's index aliases the old id at its years to the new one, and the site reads stored
ids through them (`src/server/catalogue.ts`, `spanFor`). The database is not changed. Reading the aliases at run time
rather than rewriting the stored ids in the pre-deploy command keeps the deploy without downtime: while the new
version starts, the old one is still serving from the old release and still writing the old ids, which a rewrite
before the start would break for it and miss afterwards; and a rollback finds the ids it wrote unchanged.

A puzzle already stored whose years the new release no longer covers says "This puzzle was retired." and offers a
random year (Review Focus 4 of the plan), never an error.

Going back to an earlier release is the one case aliases do not cover. Aliases only lead from old ids to new ones, so
the earlier release does not know the ids a later one introduced. After a rollback across a release that renamed ids,
every round stored under a new id since that release (a day scheduled, a puzzle played) says "This puzzle was
retired." until the site rolls forward again. Nothing is lost: the stored rows are never changed, and rolling forward
restores those rounds as they were. Rounds stored under ids the earlier release has are not affected.

## First deploy checklist

Each step changes something live, so each one waits for Peter's yes in that session.

1. **Railway project.** Create a project (name `globeyear`) in Peter's workspace. *Yes needed.*
2. **Postgres.** Add a PostgreSQL database to it. No public access. *Yes needed.*
3. **Backups.** On the Postgres service, **Backups** tab, turn on a daily and a weekly schedule. Railway keeps daily
   backups 6 days and weekly ones 27 days. Do not add a monthly schedule (kept 89 days) without first changing
   `/privacy`: it promises that deleted data leaves the backups within 27 days (`site/src/app/privacy/page.tsx`,
   "How long"). Checked on 9 December 2026: daily and weekly on, no monthly. A restore makes a new volume and leaves
   the old one in the project, unmounted. Check the plan offers it before relying on it. Once the first deploy has
   run, check that a backup is listed (or take a manual one). *Yes needed.*
4. **Site service.** Add a service from the GitHub repository `gaborpw/globeyear`, branch `main`. This needs the
   Railway GitHub app to see the repository; give it access to `globeyear` only. Set the root directory to `site`
   before the first build, or that build fails (it would look for a `Dockerfile` at the repository root). *Yes
   needed.*
5. **Variables.** Set every variable in the table above on the `site` service, sealing the secret and the token.
   *Yes needed.*
6. **Service settings.** Set every setting in the table above. *Yes needed.*
7. **Deploy.** Deploy `main`. Watch the build log: the data step prints `data: <n> files (<m> maps) from release
   <tag>, SHA-256 checked`, then the pre-deploy log prints `The migrations in drizzle/ are applied to the database
   at <host>:<port>.`, then the health check passes. *Yes needed.*
8. **Test address.** Generate the Railway domain, then run the Step 4 checks below on it. *Yes needed.*
9. **Custom domain**, only once the checks pass and Peter decides: see "The domain". *Yes needed.*

## Step 4 checks

On the generated address (`https://<name>.up.railway.app`), in this order:

1. **Play the daily on a phone and on a laptop.** Both open the same puzzle, the guess is scored, and the reveal shows
   the span and the clues.
2. **The same puzzle number on a second device** with the same local date. The share text of both starts
   `Globeyear #<n>` with the same `n`.
   On the first day that is `#1` or `#2`, depending on whether the device's date is the epoch's day or the next.
3. **Security headers.** In Terminal:

   ```sh
   curl -sI https://<name>.up.railway.app/
   curl -sI https://<name>.up.railway.app/api/health
   ```

   Both must show `Strict-Transport-Security: max-age=63072000; includeSubDomains`, `Content-Security-Policy`
   (with a nonce on the page, none on the API), `X-Content-Type-Options: nosniff`,
   `Referrer-Policy: strict-origin-when-cross-origin`, a `Permissions-Policy`, and no `X-Powered-By`. The policy's
   `frame-ancestors` is `'self' https://petergabor.com https://www.petergabor.com`, and there is no `X-Frame-Options`
   (since 9 December 2026: `site/README.md`, "Shown in a frame on petergabor.com").
4. **The daily holds no year.** `curl -s "https://<name>.up.railway.app/api/daily?date=<today, YYYY-MM-DD>"` shows
   only `puzzleId`, `kind`, `number`, `range`, `view` and `result` (`null` for a new player). `range` holds 1945 and
   the era's last year: those are the slider's limits, the same for every puzzle, not the answer.
5. **The forwarded headers,** below.
6. **The development pages are off.** Once `GLOBEYEAR_DEV_PAGES` is removed again, `/dev/globe` and `/dev/forwarded`
   answer 404.

### Measuring the forwarded headers

The rate limits key on the client's address, the `X-Forwarded-For` entry `TRUSTED_PROXY_HOPS` from the right
(`src/server/http.ts`, now 2, from the measurement below). Railway documents `X-Real-IP`, `X-Forwarded-Proto` and
`X-Forwarded-Host` on its edge, but not what it puts in `X-Forwarded-For`, and its forum disagrees. With the wrong hop
every player would share one limit, or a player could pick their own key. So it is measured once:

1. On the `site` service, set `GLOBEYEAR_DEV_PAGES` to `1` and deploy. *Yes needed.* While it is set,
   `/dev/globe` and `/dev/forwarded` answer. `/dev/forwarded` shows only what the asker's own request carried, so it
   leaks nothing about anyone else.
2. From the laptop, with no proxy or VPN:

   ```sh
   curl -s https://<name>.up.railway.app/dev/forwarded
   curl -s -H "X-Forwarded-For: 192.0.2.1" -H "X-Real-IP: 192.0.2.2" -H "X-Forwarded-Host: example.com" https://<name>.up.railway.app/dev/forwarded
   ```

   Then open the same address on the phone over mobile data, not Wi-Fi.
3. Compare with the laptop's own address (`curl -s https://api.ipify.org`; on the phone, any "what is my IP" page).
   Each answer lists `forwardedForFromRight`: entry 1 is what `TRUSTED_PROXY_HOPS = 1` takes, entry 2 what 2 takes.
   The setting is now 2, and `clientIp` in each answer is what the server keys on.
   - If the device's address is entry 2 and entry 1 is a Railway address in both runs, the current setting is right:
     `clientIp` shows the device's address.
   - If `X-Forwarded-For` has a single entry, the device's own address, `clientIp` shows `unknown`: every player would
     share one key. `TRUSTED_PROXY_HOPS` must go back to 1, or, if `x-real-ip` is the device's address in both runs
     (and not `192.0.2.2`), `clientIp` switches to `X-Real-IP`.
   - If Railway adds more than one address of its own (the device's address is entry 3 or further left),
     `TRUSTED_PROXY_HOPS` must be that entry's number.
   - If `X-Forwarded-For` is unreliable in any other way but `x-real-ip` is the device's address in both runs (and not
     `192.0.2.2`), switch `clientIp` to `X-Real-IP`.
   - In the second run, `192.0.2.1` must never be what `clientIp` shows, and `siteHost` must still be the Railway
     address, not `example.com`. If `x-forwarded-host` shows `example.com`, Railway passes a client's value through:
     see "Security headers on the real domain".
4. Remove `GLOBEYEAR_DEV_PAGES` and deploy. *Yes needed.* Check `/dev/forwarded` answers 404.
5. If the hop or the header must change, that is a code change with a test, in its own pull request:
   `TRUSTED_PROXY_HOPS` (or `clientIp`) in `src/server/http.ts`, its tests in `test/http.test.ts`.

Do it again after any change in front of the site (the custom domain, and above all Cloudflare's proxy, which adds a
hop of its own).

#### What it showed (4 December 2026)

Measured on the test address at about 01:15 UTC, from the laptop with no proxy or VPN. Its own address came from
`curl -s https://api.ipify.org`; it is written here as "the laptop's address", not as the number.

- **The plain request** (first command): `x-forwarded-for` was "the laptop's address, `152.233.30.102`" and
  `x-real-ip` the laptop's address. The edge was `iad1`.
- **With the client's own headers** (second command): `x-forwarded-for` was "the laptop's address, `152.233.40.1`",
  without `192.0.2.1`; `x-real-ip` was the laptop's address, not `192.0.2.2`; and `x-forwarded-host` was the Railway
  host, not `example.com`. The edge was `ord1`.

So Railway's edge throws away an `X-Forwarded-For` the client sends and writes "<client>, <edge>": the device's
address is entry 2 from the right, and entry 1 is an address of Railway's own that changes with the edge (it was
another address on each run). With `TRUSTED_PROXY_HOPS = 1` every player who came in on one edge would share one
limit, and one spread cap per address. It is now 2 (`src/server/http.ts`, tested in `test/http.test.ts`): the
second case of step 3. A header with fewer entries than that (Railway's edge sent none in either run) is the shared
"unknown" key, never an address the client wrote. Railway also overwrites `X-Real-IP` and `X-Forwarded-Host` that a
client sends, so `siteHost` is the host the browser asked for.

**Pending confirmation: the phone run.** Step 2's run on the phone over mobile data has not been done yet. The laptop
runs already show the shape of the header; the phone run confirms it from another network (a carrier's NAT, and
IPv6 if the carrier gives it). If it shows anything other than the phone's address as entry 2 and a Railway address as
entry 1, the hop changes again.

## The domain

`globeyear.com` was bought on Cloudflare Registrar on 2 December 2026. It uses Cloudflare's nameservers and has no
DNS records yet. The plan keeps the domain for a later milestone; this is how it would be connected.

### Records

In Railway, on the `site` service, **Settings**, **Public Networking**, **+ Custom Domain**, enter `globeyear.com`
and choose the port the site listens on. Railway then shows two records, each with its exact value. Both are
needed: without the TXT record the domain answers 404 even once the CNAME resolves.

| Type | Name | Content | Proxy status |
| --- | --- | --- | --- |
| `CNAME` | `@` | The target Railway shows, like `<something>.up.railway.app` | DNS only (grey cloud) |
| `TXT` | The name Railway shows | The value Railway shows | (TXT records are never proxied) |

A CNAME at the root works on Cloudflare because it flattens it, which Railway's docs name as supported.

The values are not known until Railway shows them; copy them exactly from the dashboard.

### Proxied or DNS only

**DNS only (recommended for now).** Railway issues its own Let's Encrypt certificate for `globeyear.com` and the
browser talks to Railway directly. Cloudflare's SSL/TLS mode does not apply, because Cloudflare is not in the path.
The site sees one proxy, Railway's, as on the test address, so the measurement above still holds.

**Proxied (orange cloud).** Cloudflare sits in front, which adds caching and Cloudflare's DDoS and WAF features, but:

- The SSL/TLS mode must be **Full**, not **Full (strict)**. Railway's docs say strict "will not work as intended":
  for a proxied domain Railway may not get a certificate, and Cloudflare to Railway then uses Railway's
  `*.up.railway.app` certificate. Cloudflare's docs say Full (strict) needs an origin certificate whose name matches
  the requested host, which that certificate does not, while Full does not check the certificate at all.
- The rate limits break. Cloudflare removes `X-Real-IP` before the request reaches Railway, and adds its own address
  to `X-Forwarded-For`, so Railway's edge sees Cloudflare as the client. Every player behind one Cloudflare location
  would share one limit until the code reads `CF-Connecting-IP`, and that header can be trusted only for requests
  that really came through Cloudflare (the `*.up.railway.app` address stays reachable directly).
- Cloudflare features that write scripts into pages (Rocket Loader, Email Address Obfuscation, automatic Web
  Analytics, JavaScript challenges) would be blocked by the site's Content Security Policy and must stay off.

So proxying is a later decision, with a code change and a new measurement. If `www.globeyear.com` should redirect to
the root, that is a Cloudflare redirect on a proxied `www` record, which never reaches Railway, or a second custom
domain on Railway (the Hobby plan allows two per service).

## Security headers on the real domain

Checked against `src/server/security-headers.ts`, `src/server/http.ts` and `src/proxy.ts`. No code change was
needed; no test showed a problem.

- **HSTS** (`max-age=63072000; includeSubDomains`, no `preload`). On the test address it covers only that one
  Railway name and its subdomains. On `globeyear.com` it tells every browser that has visited to use HTTPS for the
  domain and every subdomain for two years. Railway and Cloudflare both serve HTTPS only, so that is safe, but it
  binds any future subdomain to HTTPS too. `preload` stays off until the domain is settled, as the plan says.
- **The Origin rule.** A POST with an `Origin` must come from the host in the first `X-Forwarded-Host` entry, else
  `Host` (`siteHost`). Behind Railway the browser's `Origin` is `https://globeyear.com` and Railway sets
  `X-Forwarded-Host` to the host the browser asked for, so they match. Behind Cloudflare's proxy they should match
  too, since Cloudflare keeps the browser's `Host` by default (general knowledge, not checked here: measure again
  if the domain is ever proxied). Railway's current page says only that `X-Forwarded-Host` identifies the original
  host, but the measurement of 4 December 2026 showed that Railway overwrites one a client sends (`example.com`
  arrived as the Railway host). Either way the rule holds against another site: a page on another site cannot set `X-Forwarded-Host`
  on a player's request without a CORS preflight, which the site never grants. A script outside a browser can send
  any `Origin` it likes anyway, so the rule never protected against that.
- **The CSP** allows only the site itself (`'self'`), the answer's nonce and the hashes of two fixed inline scripts:
  React's, and the site's own theme script, which puts a player's light or dark choice on the page before it is
  drawn (since 10 December 2026, `THEME_SCRIPT` in `site/src/game/theme.ts`). A custom
  domain changes nothing: `'self'` is whatever host served the page. Framing is allowed for the site itself and for `https://petergabor.com` and
  `https://www.petergabor.com` only (`FRAME_ANCESTORS`). Only Cloudflare features that inject scripts
  would clash (see above).

## Rollback

- **Bad code.** On the `site` service, **Deployments**, the last good deployment's three-dot menu, **Rollback**. It
  brings back that deployment's image and its variables, with no build, in seconds. Railway keeps old images 24 hours
  on the trial and free plans, 72 on Hobby, 120 on Pro; older ones offer **Redeploy** instead, which builds again.
- **A bad variable.** A rollback brings back the old variables too. Otherwise fix the variable and deploy.
- **A bad data release.** Set `DATA_RELEASE` and `DATA_SHA256` back to the last good release and deploy. If the
  release being undone renamed map ids, the rounds stored under the new ids since it went live show as retired until
  the site rolls forward again; nothing is lost, and rolling forward restores them ("Pinning a new data release").
  A rollback of the code alone (the deployment's **Rollback**) brings back the image built with the earlier release,
  so it does the same.
- **Never back past the All eras access rule** once All eras rounds have been handed out (the server change that
  follows migration `0010_all-eras-daily`, `docs/all-eras-daily.md` section 9, PR 3). From the change that added
  `0010` (PR 2) on, the site serves a round's map and names, and takes a guess, only for the puzzle kinds it knows
  (`SERVED_KINDS` in `site/src/server/rounds.ts`): every other kind is `not_found`. A version before PR 2 serves the
  map and names of any kind but `day_round` to anyone holding the id, an All eras round's included, so a rollback to
  it would show any All eras round to whoever holds its id, before they have played the rounds before it. Roll back
  no further than PR 2's deployment; if older code is ever needed, roll forward a fix instead.
- **A migration.** A rollback does not undo one (see "Pre-deploy command"). Restore the Postgres volume from the
  last backup taken before it (checklist step 3 turns the schedule on); restoring one is its own decision, with
  Peter, since it loses every result stored after that backup.
- **Stop the site entirely.** **Remove** on the active deployment stops it.

## Sources

Read on 2 December 2026:

- Railway, Config as Code (deprecated): https://docs.railway.com/config-as-code
- Railway, Config as Code reference: https://docs.railway.com/config-as-code/reference
- Railway, Infrastructure as Code: https://docs.railway.com/infrastructure-as-code
- Railway, Infrastructure as Code reference: https://docs.railway.com/infrastructure-as-code/reference
- Railway, Deploy a Next.js app with Postgres: https://railway.com/guides/nextjs
- Railway, Dockerfiles: https://docs.railway.com/builds/dockerfiles
- Railway, Build-time and runtime secrets in Docker builds: https://railway.com/guides/build-time-vs-runtime-secrets
- Railway, Build configuration (root directory, watch paths): https://docs.railway.com/builds/build-configuration
- Railway, Deploying a monorepo: https://docs.railway.com/deployments/monorepo
- Railway, Pre-deploy command: https://docs.railway.com/deployments/pre-deploy-command
- Railway, Healthchecks: https://docs.railway.com/deployments/healthchecks
- Railway, Restart policy: https://docs.railway.com/deployments/restart-policy
- Railway, GitHub autodeploys (Wait for CI): https://docs.railway.com/deployments/github-autodeploys
- Railway, Variables (references, sealed): https://docs.railway.com/variables
- Railway, Template variable functions (`secret()`): https://docs.railway.com/templates/create
- Railway, PostgreSQL: https://docs.railway.com/databases/postgresql
- Railway, Backups (schedules, retention, restore), read 3 December 2026: https://docs.railway.com/volumes/backups
- Railway, Private networking: https://docs.railway.com/networking/private-networking
- Railway, Public networking specs and limits (edge headers): https://docs.railway.com/networking/public-networking/specs-and-limits
- Railway, Working with domains (Cloudflare): https://docs.railway.com/networking/domains/working-with-domains
- Railway, Roll back a bad deploy: https://railway.com/guides/roll-back-bad-deploy
- Cloudflare, Full (strict): https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/
- Cloudflare, Full: https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full/
- Cloudflare, HTTP request headers: https://developers.cloudflare.com/fundamentals/reference/http-headers/
- Cloudflare, Request header modification (`x-real-ip` removed): https://developers.cloudflare.com/rules/transform/request-header-modification/
- GitHub, Permissions for fine-grained tokens: https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens
- Next.js 16.4.6, Deploying and Self-hosting, and `output` (in `node_modules/next/dist/docs/`)
