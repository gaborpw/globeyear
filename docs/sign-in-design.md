# Optional sign-in: design

Status: **approved by Peter on 4 December 2026** ("Approve, build in order"); built in the order of section 12 and switched on 9 December 2026 (as built, step 8). Written 3 December 2026 (US time) from
Peter's pick of 4 December (UTC): "Optional sign-in (Recommended)".

## 1. What it is, and what it is not

- A player may sign in to keep one set of stats and streaks across devices (phone and computer).
- Playing without an account stays exactly as it is today: the signed `__Host-gy_anon` cookie (`__Host-gy_player` until
  10 December 2026)
  (`site/src/server/player.ts`) and its stats.
- Not public profiles, not a leaderboard, not visitor counting. No usernames, no display names, no pictures.
- No prizes or public rankings on scores, ever: a daily's map can also turn up in random rounds, so a score is not
  proof of skill (a known design limit, Peter's private security-gaps note (kept outside the repository) and the site design, section 9).
- A signed-in player sees what an anonymous one sees. Sign-in only changes where the stats are kept.

Peter's answers to the six choices (4 December 2026) are in section 13. Where he chose other than the
recommendation, the section concerned says so. The design still needs his approval as a whole before anything is
built.

## 2. How it fits today's model

Today a player is a row in `player`; `result` and random `puzzle` rows hang off `player.id`; stats are worked out
from `result` every time (`site/src/server/stats.ts`). Streaks are never stored: `streaks()` in
`site/src/game/streak.ts` counts them from the day numbers of the player's daily results.

The design keeps that. **An account owns exactly one player row.** Every query that reads or writes stats keeps
using a player id; only the way a request finds its player changes:

1. A valid session cookie names an account, and the account names its player. That player is used.
2. Otherwise the anonymous `__Host-gy_anon` cookie is read as today, except that a player owned by an account
   is never taken from it: such a cookie is treated as no cookie, and the device gets a new anonymous player.

The account's player id never goes into the anonymous cookie. It is reachable only through a valid session, so
signing out (section 7) cannot leave a device still writing to the account.

Because streaks and every stat are derived from `result`, joining two players is only a matter of moving rows
(section 6). Nothing stored needs recounting.

**The five-map daily.** Peter decided on 4 December 2026 that a daily becomes five rounds in order, scored as
their average, each era keeping its own five-map daily; a half-played day resumes. That is planned and built in
its own branch (`docs/five-map-daily.md` when it lands) and changes the schedule, rounds, results and stats code.
Nothing here depends on today's one-map shape: an account owns a player, and whatever rows the five-map daily keeps
per player (per-round results, a day's progress) belong to that player and move, or are dropped, with it. The
build follows whatever schema that work lands, and its tests cover a half-played day on a device that signs in.

## 3. How people sign in

Three methods were asked about. All three end in the same session (section 8).

### 3.1 Emailed one-time code (Recommended as the first and possibly only method)

The player types an email address, gets a 6-digit code, and types it in. The same flow signs up and signs in, so
the answer never says whether an address has an account. A code beats a link: it can be read on the phone and typed
on the computer, and no mail client has to open the site.

- **Code rules.** 6 digits from a cryptographic random source. Stored as an HMAC under a server secret, never in
  plain text, and stored **with the address it was sent to**; the check compares both (a lesson from Peter's other
  app: a code kept against the account confirmed an address it was never sent to). Good for 10 minutes, as NIST
  SP 800-63B rev 4 allows for an out-of-band secret. At most 5 tries, counted in the same `UPDATE` that checks it
  (`... set attempts = attempts + 1 where id = $1 and attempts < 5 returning ...`), never read-then-write (the same
  app found that race). A new code for the same address ends the old one. A used code is spent.
- **Honest limit.** NIST SP 800-63B says email shall not be used as an out-of-band authenticator. That rule is
  written for government assurance levels; for a free game's stats, an emailed code is the usual choice and the
  risk is someone reading the player's mailbox. Stated here so it is a known choice, not a surprise.
- **Needs from Peter:** an email sender and DNS records on `globeyear.com` (section 3.4). No new account if he uses
  his existing Resend account.

### 3.2 Sign in with Google

- **How.** The standard OpenID Connect redirect, asking only for `openid email`. The server checks the ID token as
  Google's guide lists: signature against Google's keys, `aud` is our client id, `iss` is `accounts.google.com` or
  `https://accounts.google.com`, `exp` not passed; plus `state` (CSRF) and `nonce` (replay), and PKCE.
- **Who is who.** Matched on Google's `sub`, never on email: Google says only `sub` identifies a user, and an email
  can change. Google says it is authoritative for an address only when it ends in `@gmail.com`, or when
  `email_verified` is true and `hd` is set (Workspace). Only then may a Google sign-in join an account that holds
  the same address; any other match is offered as "link from Settings" after the player proves the address by code.
- **Needs from Peter:** a Google Cloud project for Globeyear (its consent screen shows its own app name, so not the
  Playthroughd one), an OAuth web client, and the consent screen filled in. Showing the name "Globeyear" and a logo
  on the consent screen needs Google's brand verification: a public homepage on a verified domain that describes
  the app, a privacy policy on the same domain linked from it and from the consent screen, and `globeyear.com`
  verified in Google Search Console (a DNS TXT record in Cloudflare). Google says review takes 2 to 3 business days.
  Without it, only the domain shows. Verification is "not mandatory" for these non-sensitive scopes. No cost was
  found on Google's pages. Google's API Services User Data Policy also requires a privacy policy that says how
  Google user data is used.

### 3.3 Sign in with Apple

- **How.** On the web this is Apple's OAuth redirect with a Services ID. Asking for the email means Apple answers by
  a cross-site POST to our callback (`response_mode=form_post`; Apple's REST page shows it in its example, and
  Apple's developer forums report Apple refuses other modes when `email` or `name` is asked for: to confirm at build).
  That POST arrives without our `SameSite=Lax` cookies, so the short-lived `state` cookie for Apple must be
  `SameSite=None; Secure; __Host-` (section 8.3). Matched on Apple's `sub`.
- **Hide My Email.** Many Apple users give a relay address. Mail to it bounces unless the sending domain (or
  address) is registered with Apple's private email relay and passes SPF (or DKIM aligned with the From domain).
  Peter did this for Playthroughd's `mail.playthroughd.com`; Globeyear's sending domain needs the same.
- **Account changes.** Apple sends server-to-server notifications. One endpoint per app group. Two kinds, handled
  differently:
  - `email-disabled` and `email-enabled` only change whether Apple forwards mail to the relay address. They set a
    "can email" flag on the account; they delete nothing.
  - `consent-revoked` and the account-deleted notice end the account: Apple's technote TN3194 says to delete the
    user's data and sign them out (section 9). A forum report says the payload says `account-deleted` while the
    docs say `account-delete`; accept both.
- **Needs from Peter:** the Apple Developer Program, which he already pays for Playthroughd (99 USD a year, Apple's
  enrol page); a Services ID tied to a primary App ID with Sign in with Apple, the domain and return URL, a Sign in
  with Apple key (.p8), the relay registration and the notification endpoint. The client secret is a JWT signed
  with that key that has to be renewed on a schedule (Apple's maximum lifetime was not found on the pages read;
  check at build).

### 3.4 What each method needs from Peter, side by side

| | Emailed code | Google | Apple |
| --- | --- | --- | --- |
| New account or membership | None (existing Resend) | Google Cloud project (free) | None (existing Apple Developer Program) |
| DNS on `globeyear.com` | Resend's DKIM, SPF and MX records, DMARC | Search Console TXT | Relay check uses the email records |
| Pages needed first | Privacy page | Privacy page, homepage that describes the game | Privacy page |
| Ongoing | Watch sending volume | None | Renew the client secret; answer Apple's notices |
| Peter's time, roughly | 30 minutes | 1 hour plus 2 to 3 days of review | 1 hour |
| Cost | $0 extra on Resend Pro | $0 found | $0 extra |

**Email sender options** (prices from each vendor's page, read 3 December 2026):

- **Resend, Peter's existing Pro account (Recommended).** $20 a month already paid for Playthroughd: 50,000 emails a
  month, no daily limit, 10 domains. Globeyear adds a second domain at no extra cost. Logs kept 30 days. Account
  data is stored in the United States whatever the sending region; Resend has a DPA with EU and UK standard
  contractual clauses. Railway allows outbound SMTP only on its Pro plan (Playthroughd's hosting notes), so the site
  calls Resend's HTTPS API. Cost: both apps share one account, so one app's bounces affect the account's reputation.
- **A separate Resend Free account.** $0, but 100 emails a day, 3,000 a month: about 50 sign-ins a day.
- **Postmark Basic.** $15 a month for 10,000 emails, 45-day retention. A second vendor to manage.
- **Amazon SES.** About $0.10 per 1,000 emails, but AWS account setup and its sending-limit review.
- **Cloudflare Email Sending.** Still in beta; sending to any recipient needs the Workers Paid plan. Not yet.

The records, whichever sender: send from a subdomain such as `mail.globeyear.com` (Resend recommends a subdomain),
add exactly the DKIM, SPF and MX records the sender's dashboard shows, and a DMARC record starting at `p=none`.
Gmail's rules for all senders ask for SPF or DKIM, TLS and a spam rate under 0.3%; over 5,000 a day they ask for
both, plus DMARC. Each record is a Cloudflare change and needs Peter's yes.

## 4. What is stored, and for how long

New tables (names are a proposal):

| Table | Holds | Kept |
| --- | --- | --- |
| `account` | id, its `player_id` (unique), email (lower-cased, as proven), created and last-seen dates | Until the player deletes it (section 9); no expiry (Peter, section 13, Q5) |
| `account_identity` | provider (`email`, `google`, `apple`), the provider's subject id, the email it gave | With the account |
| `session` | SHA-256 of the session token, account id, created, last used, expires | Until sign-out or expiry; expired rows removed daily |
| `login_code` | HMAC of the code, the address sent to, expiry, tries, used | 24 hours, then removed |
| `auth_limit` | rate-limit counters by hashed key and window | Until the window ends |

Not stored: names, pictures, birthdays, IP addresses (rate limits keep a keyed hash, as the spread does), the
user agent, Google or Apple access tokens (Apple's refresh token only if revocation at deletion needs it).

Unchanged and already stored for every player: results, random puzzles, the result's local date, and the spread's
keyed hash. No player row expires (Peter, Q5); the privacy page says so.

Elsewhere: Resend keeps sent-mail logs (address, subject, status) for 30 days. Railway's Postgres backups, once
turned on, keep deleted rows until the backup expires (6 days for daily, 27 for weekly, 89 for monthly, per
`docs/deploy.md`). Server logs never hold an email, code, token or cookie, as today.

## 5. Rate limits on anything guessable

Today's limits live in the server's memory and reset on every deploy (`site/src/server/ratelimit.ts`). Sign-in
limits go in Postgres, in the same statement that counts them, so a restart or two requests at once cannot get
past them.

| What | Limit (proposal) | Why |
| --- | --- | --- |
| Tries on one code | 5, then the code is spent | 5 in a million per code |
| Code lifetime | 10 minutes | NIST's limit for out-of-band secrets |
| Codes sent to one address | 3 per 15 minutes and 10 per day | Stops mail-bombing an address |
| Codes requested from one client address | 10 per hour | Stops one machine spraying addresses |
| Code checks from one client address | 30 per hour, across all codes | Stops guessing across many fresh codes |
| Codes sent by the whole site | 500 per day, then an alert to Peter | Protects the sender's reputation and quota |
| OAuth callbacks from one client address | 30 per hour | Cheap work, but each one calls out |

With these, guessing a code for one address succeeds with odds of about 1 in 20,000 a day (10 codes x 5 tries over
a million). Who can spend each budget: the per-address-only caps (10 a day) can be spent by a stranger to stop the
owner getting codes for a day; that is the price of stopping mail-bombing, and the owner can still use Google or
Apple if offered. Every answer to "send a code" is the same, whether the address has an account, is limited or
fails to send, so no answer says which addresses play.

## 6. Joining anonymous stats to an account, and the second device

### 6.1 First sign-in on a device

The device has an anonymous player P (from its cookie, read on the server, never from the request body).

- **New account:** the account gets a new player Q, and P's rows (results, random puzzles, any five-map day in
  progress) move into Q in the same transaction that makes the account; then P is deleted. Signing up never loses a
  streak. Because P is gone, any copy of the old anonymous cookie (another browser profile, a backup, a stolen
  value) now names a deleted player and gets a new empty one: it can never reach the account without a session.
- **Existing account with player Q:** Peter's choice (section 13, Q3): **the account wins.** P and its rows are
  deleted in the same transaction as the sign-in, and the device plays as Q. The sign-in screen warns first.
- In both cases the device's anonymous cookie is cleared, and section 2's rule refuses an account's player from an
  anonymous cookie anyway (defence in depth).

### 6.2 Merge rules (proposed, not chosen: Peter picked "the account wins", Q3)

Kept for the record, in case the choice is revisited. They would apply to the existing-account case only.


- **Random rounds:** all move. Random puzzles change owner to Q.
- **A daily played on both devices:** two results for one puzzle. **The earlier guess is kept** (by `created_at`),
  the later one dropped. The later guess was usually made after seeing the answer on the other device, so "best of
  the two" would reward replaying; "earlier" is also what "one guess per daily" means.
- **Streaks:** nothing to do. They are counted from the union of day numbers, so a streak played half on the phone
  and half on the computer joins up by itself.
- **The spread:** a dropped result with a `spread_key` stops being counted; that is correct, as one person was
  counted twice.
- **Afterwards:** the stats sheet says, once, "Added N games from this device to your account".

### 6.3 What it must not allow (tests at build)

- A second account can never move another player's rows: P comes only from the signed anonymous cookie of the
  request that just proved the sign-in, and never from a parameter.
- A device already signed in to account A that signs in to account B does not move A's stats: it signs out of A
  first, and only an anonymous P is ever merged.
- An old copy of a device's anonymous cookie, kept from before sign-up, gets a new empty player, never the
  account's (the case the review of this design found).
- A sign-in to an existing account deletes only that browser's anonymous player, and only after the code is
  proved. The sign-in screen says so before the code is checked: "Games played on this browser without signing in
  will be deleted." A new account says instead: "Games played on this browser will join your new account."

## 7. Sign-out

- Deletes the session row and expires the session cookie.
- The device then plays as a new, empty anonymous player (a new `__Host-gy_anon`). It does not get back the
  anonymous stats it had before signing in: those were merged into the account. The sign-out button says so.
- "Sign out everywhere" in Settings deletes every session of the account.
- Any request still in flight after sign-out checks its session at write time (another lesson from Peter's other
  app), so a late guess cannot land in the account after sign-out.

## 8. Sessions, cookies and CSRF

### 8.1 The session cookie

- `__Host-gy_session`: HttpOnly, Secure, `SameSite=Lax`, `Path=/`, no `Domain` (the `__Host-` prefix makes the
  browser enforce the last three), like the player cookie.
- Value: 32 random bytes (256 bits; OWASP asks at least 128 for self-made ids). The database keeps only its
  SHA-256, so a database leak gives no working session.
- A new token at every sign-in (OWASP: renew on any privilege change), never reused from before sign-in.
- Lifetime (proposal): ends after 90 days unused, and in all cases 400 days after sign-in (Chrome's cookie maximum).
  Each visit slides the idle end, as the player cookie does today. Shorter limits (NIST's 30 days for its lowest
  level) would mean an emailed code most months, which a game does not need.

### 8.2 Cross-site forgery

Everything that signs in, signs out, merges or deletes is a `POST` route handler, apart from the OAuth callbacks
(section 8.3). Next.js checks `Origin` against `Host` only for Server Actions, not for route handlers, so each route
checks for itself:

- the body must be JSON (`Content-Type: application/json`, as the game API already insists), which a plain
  cross-site form cannot send;
- `Origin`, when present, must be `https://` plus the site's host. Today's `fromThisSite` compares the host only
  (an open hardening note); the sign-in routes compare the scheme too;
- `Sec-Fetch-Site`, when present, must be `same-origin` (OWASP's primary signal, in all major browsers since 2023);
- `SameSite=Lax` on the session cookie stays as defence in depth.

Login CSRF (being signed in as someone else): a code check needs JSON from our own origin, and the OAuth callbacks
need a `state` that matches a cookie set for this browser.

### 8.3 OAuth state

Only if Google or Apple is added later (Peter chose the emailed code alone, Q1).

For Google and Apple, the start route sets a short-lived cookie (10 minutes) holding `state`, the PKCE verifier and
the `nonce`, signed with the server secret and spent on first use. The callbacks are the two routes that come from
another site, so they skip section 8.2's JSON, `Origin` and `Sec-Fetch-Site` rules and rely on these checks instead,
all made before any session or account is created: a `state` that matches the cookie, the code exchanged with the
PKCE verifier, then the token's signature, issuer, audience, expiry and `nonce`.

- **Google's callback** is a `GET`: Google redirects the browser back with `code` and `state` in the query. The
  state cookie is `SameSite=Lax`, which a top-level `GET` navigation carries.
- **Apple's callback** is a cross-site form `POST` (`application/x-www-form-urlencoded`). Its state cookie is
  `SameSite=None; Secure` (Lax would not be sent with it).

## 9. Deleting an account

- In Settings, "Delete account". It needs a fresh proof: a new emailed code, or a Google or Apple sign-in in the
  last 10 minutes, then typing DELETE. A stolen session alone cannot delete.
- **Deletes:** the account, its identities, sessions, codes and limit rows, its player, and with the player every
  one of its results (cascade). For Apple, the server calls Apple's revoke endpoint first.
- **Keeps:** daily puzzles, which belong to no one; other players' results; and the player's random puzzles, with no
  owner (`player_id` set to null, migration 0003), even when no result is left on them. A random puzzle without an
  owner holds only a map, a year, a view and its creation time, nothing that points to the person. The spread
  counts drop by the deleted results.
- **Fixed first:** deleting a player used to cascade to *other* players' results on that player's random puzzles
  (Peter's private security-gaps note (kept outside the repository)). Migration 0003 (build step 1) empties the random puzzle's owner instead, so
  others' results stay.
- **Afterwards:** the device becomes a new anonymous player. A confirmation email is sent to the address (the last
  thing that uses it). Copies in Railway backups and Resend logs end when those expire (section 4); the privacy page
  says so.
- An Apple "account deleted" or "consent revoked" notice deletes the same way, without the proof step.

## 10. The privacy page

A new `/privacy`, linked from the foot of every page and the sign-in screen, before anyone can sign in. What it
must say, from the rules read (section 12). The wording is for Peter and a lawyer; this is a checklist, not a draft
to publish.

- Who runs Globeyear and how to reach him (a contact address, for example `privacy@globeyear.com` forwarded by
  Cloudflare Email Routing, as Playthroughd's `support@` is).
- What is collected, for anonymous players and for accounts, and why (section 4): the cookie, results, the keyed
  hash of the address for limits and the spread, and with an account the email and provider ids.
- That the cookies are only those the game needs (player, session, sign-in state) and none track or advertise.
- The legal basis, if GDPR applies: likely "performance of a contract" or "legitimate interests" for play, and the
  player's request for sign-in. For the lawyer.
- Who else processes data: Railway (hosting and database, United States), Resend (email, United States), Google or
  Apple if used; Cloudflare only as DNS, so no traffic passes through it today.
- That data is stored in the United States, and what protects transfers (Resend names EU and UK standard
  contractual clauses and the EU-US Data Privacy Framework; Railway's terms to be read at build).
- How long each thing is kept (section 4 and Peter's Q5 answer), including backups and email logs.
- Rights: see, download, correct (there is only an email), delete, and how; for GDPR, the right to complain to a
  supervisory authority.
- Children (Peter's Q4 answer).
- The effective date, and how changes are announced (CalOPPA asks for both, per secondary summaries of section
  22575; the statute's text could not be opened).
- How "Do Not Track" signals are handled (CalOPPA topic): there is no tracking to stop.
- For Google sign-in, what is done with Google user data (Google's User Data Policy).

## 11. Law to look at (options for Peter and a lawyer, not rulings)

- **EU GDPR.** It reaches a controller outside the EU who offers services to people in the EU (Art. 3(2)); Recital
  23 says a site merely reachable from the EU, or in English, is not enough, and asks whether offering to people in
  the EU is apparent. A free game is covered "irrespective of whether a payment" is asked. If it applies: tell
  people what Art. 13 lists, keep data no longer than needed (Art. 5(1)(e)), delete on request (Art. 17), and
  possibly name an EU representative (Art. 27), which is not needed for processing that is occasional and unlikely
  to be a risk. Children: consent from a child needs a parent below 16, or a lower age a country sets, never below
  13 (Art. 8).
- **UK GDPR and the ICO's Children's code.** The code covers online services, games named, "likely to be accessed
  by children" (more probable than not), including services outside the UK that offer to UK users. It asks for
  high privacy by default. The design already has no profiles, no sharing and no tracking. The UK age of consent
  for these services is 13 (general knowledge; the Data Protection Act 2018 section that set it now shows as
  folded into UK GDPR, and the age was not confirmed on a page read).
- **Cookies (UK PECR, EU ePrivacy).** Cookies strictly necessary for a service the user asked for need no consent;
  the ICO names security session cookies. All Globeyear's cookies are of that kind, so no cookie banner is proposed.
  For the lawyer to confirm.
- **US COPPA.** Covers sites directed to children under 13, and general-audience sites with actual knowledge that a
  user is under 13. An email address is personal information. A general-audience site may ask age "in a neutral
  fashion" and rely on the answer. The amended rule took effect 23 June 2025, with compliance due 22 April 2026
  (Federal Register, from search results). Penalties reach $53,088 per violation (FTC FAQ). A history game is not
  aimed at children, but children may well play.
- **California.** CalOPPA asks any operator of a commercial site collecting personal information from Californians
  to post a privacy policy, with no size threshold (secondary sources; the statute page refused the fetch). The
  CCPA applies only over $25 million revenue, 100,000 California residents or households, or half of revenue from
  selling data (California AG, updated 28 August 2026), so it is unlikely to apply.
- **Ohio and other states.** Ohio has no comprehensive privacy law; bills are pending (secondary sources, mid-2026).
  More than 20 states have one, each with thresholds; a free game with no sales is unlikely to meet them, but the
  lawyer should check the lowest.

## 12. Build notes (for after approval)

- **Library.** The site design (section 12) asks for an established sign-in library. Auth.js is now part of Better
  Auth (Better Auth's announcement, 22 September 2025); Lucia and Arctic were deprecated into example code. So the
  proposal is **Better Auth** with its email OTP plugin and Drizzle, checked against this design before use: its OTP
  tries must be counted atomically, its limits kept in Postgres, its cookies `__Host-`, and no email or code in
  logs. Where it cannot meet a rule here, that piece is written by hand following Lucia's session guide.
- **Tests first,** including tests that try to break it: a second account trying to read, merge, sign out or delete
  the first; a code used for another address; the sixth try on a code, with requests racing; a reused or expired
  code; a session token after sign-out; a forged or missing OAuth `state`; a cross-origin POST to every route; a
  deleted account's session.
- **A security review** of the finished code before it ships, as Peter's rules ask.
- **One PR per piece,** in order: the delete-cascade fix; tables and sessions; emailed code; merge; sign-out and
  deletion; privacy page; then Google and Apple if chosen.
- **Peter's yes each time** for anything on Resend, Cloudflare, Google, Apple or Railway.

**As built, step 2 (tables and sessions).** Sessions are written by hand (`site/src/server/session.ts`), following
Pilcrow's session guide: Better Auth stores the session token itself in its session table, with the client's IP
address and user agent (its `createSession`), and this design stores none of the three. Two tables of section 4 are
left out until something needs them: `account_identity` (only the emailed code was chosen, so the account's own
`email` is its identity) and an account's last-seen date (a session's `last_used_at` already holds it). A player that
has an account cannot be deleted before the account (`ON DELETE restrict`).

**As built, step 3a (the switch, the origin check and the sender; no migration).** Sign-in is dark until `SIGN_IN` is
`on` (`signInOn` in `site/src/server/env.ts`); `on` without `RESEND_API_KEY`, or a value other than `on` or `off`,
stops the server at start. Section 8.2's
checks are `checkSignInPost` in `site/src/server/http.ts`: an `https` Origin (http only for a site on this machine) and
`Sec-Fetch-Site: same-origin` when present. `site/src/server/mail.ts` sends one plain-text email through Resend's
HTTPS API from `sign-in@mail.globeyear.com`, with an idempotency key, and fails closed: no key, a bad address, an
answer that is not 2xx and a timeout are all errors that hold no address, key or text. No new secret: the code and
limit hashes of the next step are HMACs under `PLAYER_COOKIE_SECRET` with labels of their own, as `spreadKey` is.

**As built, step 4 (joining a device at sign-in; no migration).** `completeSignIn` in `site/src/server/sign-in.ts`
runs once a code is proved: one transaction signs the browser out of any session it had, makes the account if there
is none (a new player whose results and random puzzles come from the browser's anonymous player), or drops the
anonymous player for an existing account, deletes that anonymous player either way, and starts the session. Cookies
are set only after it commits. The anonymous player comes only from the request's signed cookie and only when it has
no account. Two sign-ups of one address meet on the unique email, and the second takes the existing-account way.

**As built, step 5a (sign-out; no migration).** `POST /api/auth/sign-out` and `POST /api/auth/sign-out-everywhere`
(`site/src/server/auth-api.ts`) answer 404 while sign-in is dark, then take only `checkSignInPost` requests, 30 a minute
per address. Sign-out answers the same whether or not there was a session; sign out everywhere needs a good session
(else `signed_out`, 401) and ends only its own account's sessions. A signed-in guess is stored inside `whileSignedIn`
(`site/src/server/session.ts`), a transaction holding the session's row `FOR SHARE`: a sign-out that came first refuses
the guess (`signed_out`), and one that comes while it is stored waits for it. To pass that transaction on, `Db` in
`site/src/server/db/client.ts` is now the base type a client and a transaction share.

**As built, step 3b (the emailed code; migration 0007).** `POST /api/auth/code` and `POST /api/auth/verify`
(`site/src/server/auth-api.ts`, with `site/src/server/login-code.ts`). Table `login_code` keeps one code per address
(a new one replaces the old) as an HMAC of the address and the code; one `UPDATE` counts the try, checks it and spends
it, so 5 tries is 5 even when they race, and a right code sent twice at once signs in once. Table `auth_limit` keeps
section 5's counters in Postgres under HMAC keys (no address stored), counted in one upsert each. Past an address's or
the site's limit, or when Resend fails, the answer is the same `{ sent: true }` and no email goes; only a client
address's limits answer `too_many`. The 500th code of a UTC day emails one alert to `privacy@globeyear.com`. The server
sweeps codes over 24 hours old, ended limit windows and ended sessions when it starts and every hour. The
code is in the email's text, not its subject.

After the feature's security review (6 December 2026): `login_code` keeps one code per address *and purpose*
(sign-in or deletion), so asking for a sign-in code never ends a deletion code on its way; a code's purpose is also in
its HMAC. One client network may ask for 20 codes a day (an IPv6 client counted by its /48), so a few addresses cannot
use up the site's 500 a day. The sweep runs on the server's clock (`site/src/server/sweeper.ts`), not in the code
request, so codes and counters go on time on a quiet day or with sign-in off, and a failed clean-up never stops a
code request (CodeRabbit on PR 58). Addresses that reach one mailbox (`a+1@`, dotted
Gmail) are counted apart; the per-network and site caps bound them.

**As built, step 5b (deleting an account; no migration).** `POST /api/auth/delete-code` emails a deletion code to the
signed-in account's own address (taken from the session, never the request); `POST /api/auth/delete` takes
`{ code, confirm: "DELETE" }` and deletes (`site/src/server/delete-account.ts`). A code's purpose is in its HMAC
(`codeHash` in `site/src/server/login-code.ts`), so a sign-in code cannot delete and a deletion code cannot sign in;
the sign-in label is unchanged, so codes already stored still check. Deletion codes are counted under the account
(3 per 15 minutes, 10 a day), not the address, so nobody can block a deletion by asking for sign-in codes to the
address; the client and site caps count them as well. Past a limit the answer is `too_many`, since the person is
signed in and knows the address.
One transaction locks the account row, then deletes its sessions, any code for its address, its address's limit
counters, the account and its player (results and random sets go by cascade; random puzzles stay with no owner). Then
the browser's session cookie is expired and the last email confirms it; a failed email is logged without the address
and the account stays deleted. Google and Apple were not chosen, so there is no revoke step.

**As built, step 6 (the privacy page).** `site/src/app/privacy/page.tsx`, from section 10's checklist and the vendors'
own pages read 5 December 2026 (listed at the top of the file). It names Peter as running Globeyear (his name, given
5 December 2026) and `privacy@globeyear.com` as the contact. It answers 404, and the footer does not link to it, until
`PRIVACY_EFFECTIVE` in `site/src/server/privacy.ts` holds the date; the PR that switches sign-in on sets it.

**As built, step 7 (the sign-in screen and the account menu; no migration).** One page, `/account`
(`site/src/app/account/page.tsx` and `site/src/components/Account.tsx`), stands for both the sign-in screen and the
"Settings" this design names: signed out, it asks for an address and then the code; signed in, it shows the address,
Sign out, Sign out everywhere, and Delete account (a fresh code and DELETE typed). It asks `GET /api/auth/me` who is
signed in, so the page stays static. Before a code is checked it says both cases of section 6.3 (the server never says
which applies); the sign-out text says the browser starts afresh (section 7). "Added N games from this browser to your
new account" shows on this page right after sign-up, not on the stats sheet. While sign-in is dark the proxy answers
404 for `/account` (read per request, `site/src/server/signin-flag.ts`), and the footer's "Sign in" link, rendered per
request, is not there. Since Peter's ask of 9 December 2026 ("make the sign up / sign in option bigger ... and not at
the bottom") the round's header also has an account button beside Stats and How to play (`AccountButton.tsx`), drawn
per request the same way: "Sign in", or "Account (signed in)" with a filled person, opening `/account`; it is not there
while sign-in is dark. On a phone the palette menu gave way to it, showing dots of colour instead of its words, until the theme button took the menu's place (Peter, 10 December 2026): four round 44 px buttons fit beside the title. After the feature's security review, a session also signs nobody in while sign-in is off (`requestPlayer` in
`site/src/server/identity.ts`), so `SIGN_IN=off` turns sign-in off for those already signed in too, rather than
leaving them signed in with sign-out and deletion answering 404; their cookies stay, and switching back on signs them
in again. Writes other than guesses (a new random puzzle or set) still use the session read at the request's start,
as section 7 asks only of guesses; a request in flight during sign-out can add at most an unplayed puzzle. A browser
that plays while sign-in is off gets an anonymous player of its own; when sign-in is back on, its session wins again,
and the games played meanwhile stay with that anonymous player on that browser, not in the account. A sign-in takes
the account's row `FOR SHARE` until its session is made, so a deletion of that account and a sign-in to it take turns
(a review of PRs 59 and 64).

**As built, step 8 (switched on).** Sign-in is on in code: on unless `SIGN_IN` is `off`
(`site/src/server/signin-flag.ts`), which turns it off again without a new build (`docs/deploy.md`). The privacy page
takes effect on 9 December 2026 (`PRIVACY_EFFECTIVE`), so it and its footer link are published. Before the switch the
whole flow was tested end to end in a browser against a local production build with sign-in on and a development
mailbox (`site/e2e/sign-in.spec.ts`), and the production deploy log's start line showed the Resend key set (read by
the hub session on Peter's choice, 6 December 2026). The one live sign-in on the deployed site, with a real emailed
code, is done right after the switch, then that test account is deleted through the deletion flow.

**After switch-on (Peter, 9 December 2026).** A sign-in goes straight back to the game, and the sign-in screen no
longer repeats what happens to the browser's games (section 6.3); the privacy page says it. A sign-in marks How to
play seen on that browser, so it does not open by itself for a signed-in player (the ? button still opens it), and its
text is cut to three short lines on a five-map day and two on a one-map day, with one more for the older eras in
either.

## 13. Peter's choices

Asked one at a time on 4 December 2026; his answers, in his words where they are options.

1. Sign-in methods: **emailed code only** (Peter, 4 December 2026, the recommended option). Google and Apple
   (sections 3.2 and 3.3) are not built; they stay here for later.
2. Email sender: **Peter's existing Resend Pro account** (Peter, 4 December 2026, recommended), sending from a
   subdomain such as `mail.globeyear.com`.
3. Second-device merge: **"Account wins, device dropped"** (Peter, 4 December 2026; not the recommended merge). A
   device's anonymous games are discarded when it signs in to an account that already exists (section 6.1). A new
   account still keeps the device's games (nothing lost at sign-up). The merge rules of section 6.2 apply only if
   this is revisited.
4. Children and age: **"No age question"** (Peter; not the recommended neutral 13+ age question). Sign-up asks no
   age. The privacy page says accounts are for people 13 and over, and an account found to belong to a child under
   13 is deleted (COPPA's "actual knowledge"). The cost, as put to him: weaker if a history game is seen as
   appealing to children. No lawyer was asked.
5. How long data is kept: **"Keep until deleted"** (Peter; not the recommended two years idle). Accounts and
   anonymous players never expire; players delete their own (section 9). Codes, sessions and limit rows still
   expire as section 4 says. The privacy page says so plainly. The cost, as put to him: harder to justify under
   GDPR's storage limit (Art. 5(1)(e)) if GDPR applies, and the tables grow.
6. Privacy page: **"Publish our own draft"** (Peter; not the recommended lawyer review). Claude drafts `/privacy`
   from section 10's checklist and Peter reads and approves it before anyone can sign in. No professional check.

## Sources

Opened on 3 December 2026 unless marked "search result" (seen only in search results, not opened).

- Resend, pricing: https://resend.com/pricing
- Resend, domains: https://resend.com/docs/dashboard/domains/introduction and https://resend.com/docs/add-a-domain.md
- Resend, DMARC: https://resend.com/docs/dashboard/domains/dmarc.md
- Resend, regions: https://resend.com/docs/dashboard/domains/regions
- Resend, DPA: https://resend.com/legal/dpa
- Google, email sender guidelines: https://support.google.com/a/answer/81126
- Postmark, pricing: https://postmarkapp.com/pricing
- Amazon SES, pricing: https://aws.amazon.com/ses/pricing/
- Cloudflare Email Service: https://developers.cloudflare.com/email-service/ and
  https://developers.cloudflare.com/email-service/platform/pricing/
- Google, verify the ID token: https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
- Google, OpenID Connect: https://developers.google.com/identity/openid-connect/openid-connect
- Google, brand verification:
  https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification,
  https://support.google.com/cloud/answer/13463073 and https://support.google.com/cloud/answer/15549049
- Google, API Services User Data Policy: https://developers.google.com/terms/api-services-user-data-policy
- Apple, enrol: https://developer.apple.com/programs/enroll/
- Apple, Sign in with Apple for the web:
  https://developer.apple.com/help/account/configure-app-capabilities/configure-sign-in-with-apple-for-the-web
- Apple, private key: https://developer.apple.com/help/account/capabilities/create-a-sign-in-with-apple-private-key
- Apple, private email relay:
  https://developer.apple.com/help/account/configure-app-capabilities/configure-private-email-relay-service
- Apple, server-to-server notifications:
  https://developer.apple.com/help/account/capabilities/enabling-server-to-server-notifications
- Apple, request an authorization:
  https://developer.apple.com/tutorials/data/documentation/signinwithapplerestapi/request-an-authorization-to-the-sign-in-with-apple-server..md
- Apple, TN3194:
  https://developer.apple.com/tutorials/data/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple.md
- Apple forums, form_post with name or email (search result): https://developer.apple.com/forums/thread/121760
- Apple forums, account-deleted spelling (search result): https://developer.apple.com/forums/thread/808898
- GDPR Art. 3, 5, 8, 13, 17, 27 and Recital 23: https://gdpr-info.eu/art-3-gdpr/, https://gdpr-info.eu/art-5-gdpr/,
  https://gdpr-info.eu/art-8-gdpr/, https://gdpr-info.eu/art-13-gdpr/, https://gdpr-info.eu/art-17-gdpr/,
  https://gdpr-info.eu/art-27-gdpr/, https://gdpr-info.eu/recitals/no-23/
- ICO, Children's code:
  https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/childrens-information/childrens-code-guidance-and-resources/introduction-to-the-childrens-code/
  and
  https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/childrens-information/childrens-code-guidance-and-resources/age-appropriate-design-a-code-of-practice-for-online-services/services-covered-by-this-code/
- ICO, cookies:
  https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guide-to-pecr/cookies-and-similar-technologies/
- Data Protection Act 2018, s. 9: https://www.legislation.gov.uk/ukpga/2018/12/section/9
- FTC, COPPA FAQ: https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions
- COPPA amended rule (search result):
  https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule
- CalOPPA, section 22575 (search results; the statute pages refused the fetch):
  https://california.public.law/codes/ca_bus_and_prof_code_section_22575 and
  https://oag.ca.gov/privacy/facts/online-privacy/privacy-policy
- California AG, CCPA: https://oag.ca.gov/privacy/ccpa
- Ohio (search results): https://www.hinshawlaw.com/en/insights/privacy-cyber-and-ai-decoded-alert/privacy-bill-essentials-ohio-personal-privacy-act
  and https://www.legislature.ohio.gov/legislation/136/hb801
- OWASP, Session Management, Authentication and CSRF cheat sheets:
  https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html,
  https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html,
  https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
- NIST SP 800-63B rev 4 (page partly read): https://pages.nist.gov/800-63-4/sp800-63b.html
- Next.js, data security: https://nextjs.org/docs/app/guides/data-security
- Better Auth: https://www.better-auth.com/docs/introduction, https://www.better-auth.com/docs/plugins/email-otp,
  https://www.better-auth.com/blog/authjs-joins-better-auth; Auth.js: https://authjs.dev/; Lucia:
  https://lucia-auth.com/; Arctic: https://arctic.pilcrowonpaper.com/
- Peter's other app (Playthroughd, `~/PeterG/docs`): ADRs 0006, 0008, 0009, `hosting.md`, `next.md` and
  `lessons.md`, for what he already has (Resend Pro, Apple Developer Program, relay registration) and its lessons.
