# Globeyear site

The website for Globeyear, a daily game: you see a world map on a globe and guess its year. It is a Next.js app with
its own `package.json`, kept apart from the data build at the root of the repository. `/` plays the All eras daily
(docs/all-eras-daily.md): five maps a day, each from one of the eras, each guessed inside its own era. Each era has its
own daily and random rounds at `/era/<era>` and `/era/<era>/random`, the modern era's at `/era/modern` and
`/era/modern/random` (see "The round" and "The older eras" below). `/random` redirects to `/era/modern/random` (307,
kept free for All eras random sets later) and `/all` to `/` (308). With the modern era alone in the data, `/` plays the
Modern daily.

## Running it

Needs Node 24 (`.nvmrc`) and Docker for the local database. From this folder:

```sh
npm ci                        # install the exact versions in package-lock.json
cp .env.example .env          # then fill in DATABASE_URL for the local database and a PLAYER_COOKIE_SECRET
docker compose up -d --wait   # Postgres 17 on 127.0.0.1:5433 (database, user and password all "globeyear", local only)
npm run db:migrate            # create or update the tables in it
npm run dev                   # the site on http://localhost:3000
```

`.env.example` shows the local database's address in a comment above `DATABASE_URL`; copy it there. `.env` is
git-ignored; never commit a real value. `docker compose down` stops the database and keeps its data.

`PLAYER_COOKIE_SECRET` signs the anonymous player cookie, and `DAILY_EPOCH` is the date of daily puzzle number 1
(`YYYY-MM-DD`). `npm run dev` and `npm run start` check both when the server starts (`src/instrumentation.ts`). If the
secret is unset or under 32 characters, or the epoch is not a real date, both print why: `npm run dev` then stops, and
`npm run start` keeps running but answers every request with an error. `openssl rand -base64 32` makes a good secret.
`FIVE_MAP_FROM`, optional, is the first date whose dailies are five maps (see "The five-map daily" below); unset,
every day from `DAILY_EPOCH` is five maps, `off` makes every day one map, and any other value must be a real date no
earlier than `DAILY_EPOCH`, checked at start the same way. Sign-in is on unless `SIGN_IN` is `off`, and on it needs
`RESEND_API_KEY` (see docs/deploy.md); `.env.example` sets `SIGN_IN=off`, so a local server needs no key.
`npm run build` needs none of them, and the browser tests (`npm run test:e2e`) make a random secret and an epoch seven days
back for their server when they are not set.

The player cookie is `__Host-gy_anon`: HttpOnly, Secure, SameSite=None, Partitioned, Path=/ and no Domain, which the
`__Host-` prefix makes the browser enforce. SameSite=None and Partitioned let the game play in a frame on
petergabor.com (below); `checkPost` in `src/server/http.ts` does against cross-site posts what SameSite=Lax used to.
Chrome takes such a cookie from `http://localhost` and `http://127.0.0.1` as well as over HTTPS (the browser tests
check Chromium on `http://127.0.0.1`), so `npm run dev` keeps its player there; a browser that refuses it plays every
request as a new player, as with cookies blocked. The cookie had two older names: `gy_player`, until the prefix was
added, then `__Host-gy_player` (SameSite=Lax, not partitioned) until 10 December 2026. A browser that still sends
either keeps its player, moved to the new name on its next request, and the old name is expired
(`src/server/player.ts`, which says why the name changed and not only its attributes).

## Database

The tables are declared in `src/server/db/schema.ts` (Drizzle). `npm run db:generate` writes each change to it as a new
migration in `drizzle/`, which is committed with the change and never edited by hand; `npm run db:migrate` applies
the migrations to the database in `DATABASE_URL`. The server reaches the database through `db()` in
`src/server/db/client.ts`, which opens one connection pool per process on first use.

Deleting a player deletes their results and nothing of anyone else's. A daily puzzle belongs to no player and stays.
A random puzzle stays too, with its owner (`player_id`) emptied, because another player may have guessed it and their
result stays with it (migration `0003_random-owner-set-null`; before it, the delete took the puzzle and every result on
it). No code deletes a player yet; account deletion will, after the account itself, since an account's player cannot go first (`docs/sign-in-design.md`, section 9).

The database tests (`test/db/*.db.test.ts`) run with the unit tests in `npm test`, so they need Postgres running.
Without `DATABASE_URL` they use the local database from `docker-compose.yml`; in CI, `DATABASE_URL` must be set. They
only run against a Postgres on this machine. Each test gets a new database with a random name, migrated from
`drizzle/`, and drops it afterwards, so the tests can run side by side and never change the database in
`DATABASE_URL`. If Postgres is not running they stop within seconds and say how to start it.

## The five-map daily

On by default since 5 December 2026 (`FIVE_MAP_FROM` unset; `off` turns it off), from the pull requests of
`docs/five-map-daily.md`, section 7: a day is five maps of one era, played in order. What is in so far:

- **Schedule.** `ensureDaySchedule` (`src/server/five-map-schedule.ts`) writes each era's five-map days, round by
  round, to the table `day_round`, from `FIVE_MAP_FROM`'s day on; for any earlier day, or with the variable `off`, it
  writes nothing and says the day is one map. It appends whole cycles of the generator in `src/server/day-schedule.ts`
  (five different maps a day, apart in the era's list by the era's gap, inside a day and from the day before: 5
  places in an older era, 8 in the modern one since 10 December 2026; no map again within R days, R = maps / 10), the
  last day of a cycle finished by the next. Its first cycle keeps away from the one-map days before it; what was shown
  is read through the catalogue's aliases. It locks, starts and fills backwards as the older eras' schedule does
  (`ensureEraSchedule`), and never stops for what is stored.
- **Database.** Migration `0004_five-map-daily` adds `day_round`, and a puzzle kind `day_round` that names its day
  and round in two new columns, `round_day` and `round_no`, never in `daily_number` or `era_day`, so the one-a-day
  indexes and every statement of the previous version run as before (`test/db/schema.db.test.ts` checks).
- **The modern days stored ahead, drawn again once (10 December 2026).** A stored day is never changed, with one
  exception: migration `0008_redraw-modern-days` deletes the modern days nobody has opened, so they are drawn again
  from data release v0.4.0, which added 1880 to 1944 (Peter: "get rid of the future set dates, tomorrow should have
  the new years added to the modern potential years played"). The rule goes by what players opened, not by the clock:
  every modern day up to and including the last one with a puzzle row (a five-map round or a one-map daily; a result
  always has one) stays as it was, and the days after it go, from `day_round` and from the one-map `daily`. The older
  eras' days stay. The next request starts a whole new cycle the day after the last kept one, keeping the rules
  against the days before it; the cycle the cut falls in is left short. It runs once, at the deploy that ships it,
  under the schedules' locks (`test/db/redraw-modern-days.db.test.ts`).
- **The modern days from day 8 drawn again, 8 places apart (10 December 2026).** Peter: "Do 8 apart and can you
  update today's so it has the 1880 ones as well", and, told it deletes today's plays, "Redraw today too". The modern
  era's gap became 8 places (`MODERN_DAY_GAP`), and migration `0009_redraw-modern-days-8-apart` deletes the modern
  days from day 8 (10 December 2026) on, played or not, with their rounds' puzzles and results, and the one-map days
  from day 8 on that nobody played, so they are drawn again from 1880 to 2025 at the new gap. Run from 12:00 UTC on
  11 December 2026 (by the database's clock), when day 8 is over everywhere, it deletes no played day: only the days
  after the last one opened, as 0008. Days 1 to 7 and the older eras' days stay. A tab left open on a deleted round
  asks for the day again on its next guess or map (`test/db/redraw-modern-days-8-apart.db.test.ts`,
  `e2e/five-map.spec.ts`).
- **Server.** `GET /api/day` (below) gives a player's day: the rounds played with their results and the next round,
  so a reload resumes on the next unplayed map. A round's puzzle (kind `day_round`) is made from its `day_round` row
  when it is first asked for; the next round's id is sent only once the guess before it is stored, and a guess on
  round k is `bad_request` until rounds 1 to k - 1 have this player's results. Every round is bound to its day's date,
  so a day started before midnight can be finished after it, while the server takes that date, and counts for it.
  `GET /api/daily` answers a tab of the previous version with the player's current round. Stats and the spread count
  days, not rounds (see the API below). With `FIVE_MAP_FROM=off` nothing here changes what a player
  sees.
- **Random sets.** Once the server's UTC date reaches the first five-map day (`DAILY_EPOCH`'s with `FIVE_MAP_FROM`
  unset, never with it `off`), random play is in sets of five maps of one era, played in order as a five-map day is
  (`src/server/random-set.ts`). A set's five maps are drawn at random by `pickSet` (`src/server/set-pick.ts`): five
  different maps, apart in the era's list by the era's gap as a day's are (5 places, 8 in the modern era since
  10 December 2026), stepping down when the era is too small, never stopping. Migration `0006_random-sets` adds the
  table `random_set` and two things to `puzzle`: `set_id` (the set, deleted with it) and the `round_no` the five-map
  daily added; a set's five rounds are random puzzles written with it, all at once. A set belongs to its player alone: another player's
  guess on its rounds is `not_found`, so deleting a player deletes their sets, rounds and results with nothing of
  anyone else's. A single random round (`POST /api/random`, kept for old tabs) names no set and plays as before.
- **Share.** After the fifth map the day card's Share sends `dayShareText` (`src/game/share.ts`), in the look Peter
  picked on 10 December 2026:

  ```
  🌍 Dec 10, 2026 🌍
  🔥 5 | Avg. Score: 78
  🟩🟨🟧🟩🟥 = 372

  https://globeyear.com
  #globeyear
  ```

  The date is the day's own (the player's date it was started on), with an older era's name before it and no years
  (`🌍 Medieval · Dec 10, 2026 🌍`, and the era's own address). The second line is the daily's current streak, the day
  just finished included, and its average, as the Stats sheet shows them, from the stats asked for after the fifth
  guess; while those are on their way, or when they could not be loaded, the line is left out. Then a square per map
  in the day's common order, coloured by its score (🟩 90 to 100, 🟨 75 to 89, 🟧 50 to 74, 🟥 under 50), and the
  five's total. A random set's text (`setShareText`, the set card's) has the same look with `🌍 Random set 🌍` in
  place of the date, no streak line, and the era's random address. The address is not the last line in either: the
  share sheet still gets it as its url, with `#globeyear` kept in the text, and Copy and an iPhone or iPad get the
  whole text as it is above.

## The game API

The browser plays through eleven routes, and the iPhone app asks a twelfth (`GET /api/app`), in `src/app/api/`, each a few lines that hand the request to
`src/server/api.ts`; the rounds themselves are in `src/server/rounds.ts`, the stats in `src/server/stats.ts`, and
today's spread in `src/server/spread.ts`.

- `GET /api/daily?date=YYYY-MM-DD`: the day's puzzle for the player's own date (one day either side of the server's
  UTC date is taken). `&era=` names the era: `modern` (the default, when it is left out), `classical-ancient`,
  `medieval` or `early-modern` (not_found, before any player is made, when the data has no such era; any other value,
  or the key twice, is bad_request). A puzzle names its `era`, the era's
  `range`, and in `eras` every era the data holds with its first and last years, for the era picker.
- `GET /api/day?date=YYYY-MM-DD`: the player's day of the daily (the same `date` and `&era=` rules as the daily):
  `{ era, number, maps, range, eras, played, next, score, common }`. `maps` is 5 on a five-map day (from
  `FIVE_MAP_FROM`'s date) and 1 before it, when the day's one round is its daily puzzle. Everyone gets the same five
  maps of a day, each player in an order of their own (`src/server/day-order.ts`; docs/five-map-daily.md, "Order per
  player"), and `round` is always the round's place in this player's order ("Map 3 of 5"), never the day's own round
  number. `played` is `[{ round, puzzleId, view, result }]`, the rounds this player has guessed, in their order, each
  `result` as the guess answered it; `next` is `{ round, puzzleId, view }`, the round to play now, or `null` once every
  round is played; `score` is then the day's score (the mean of its rounds' scores, rounded), else `null`; `common` is
  then the player's map numbers in the day's common order (the order of the share text's squares), else `null`. No
  later round's id is ever in it.
  `&era=all` asks for the All eras daily's day (docs/all-eras-daily.md): the same shape with `era: "all"`, `maps: 5`
  always, `range` the years of every era the data holds, and every round in `played` and `next` also naming its map's
  own `era` and that era's `range` (the years the guess must be in). Its five maps are drawn and stored on the day's
  first request, each from one of the eras the data holds: at most two of one era when it holds three or four eras;
  with two, at most three of one (the cap rises to what five maps need, and further while five different maps need
  it: `slotsFor` in `src/server/all-eras-day.ts`). Each player plays them in an order of their own, as on any five-map
  day. `not_found`, before any player is made, while the data holds fewer than two eras. `/api/daily` has no All eras
  day (`era=all` is `bad_request` there).
- `POST /api/random`: a new random puzzle. No body, `{}`, or `{ "era": "<era>" }`, with the same eras and answers as
  the daily's `era`. It stays a single round once random play is in sets, for a tab of the previous version; the stats
  count it as a one-map set.
- `POST /api/random/set`: a new random set of five maps (the body as `POST /api/random`'s), in place of any set of the
  era left open: `{ era, range, eras, played: [], next }`, `next` being round 1 as `/api/day` gives a round
  (`{ round, puzzleId, view }`). Its five puzzles are written at once, so it counts 5 against the new puzzles a
  minute (12 sets a player, 60 an address). `not_found` before `FIVE_MAP_FROM`'s day by the server's UTC date, or
  with it off, and then it costs nothing. The set it replaces is dropped: its rounds take no more guesses.
- `GET /api/random/set` (`?era=` as the daily's): `{ maps, set }`. `maps` is 1 while random play is one map at a time
  (then `set` is `null` and no player is made) and 5 once it is in sets; `set` is then the player's latest set of the
  era while it is unfinished, as `POST` answers it but with the rounds played (`played`, as `/api/day`'s), or `null`
  when it is finished or there is none, and the page starts one. A guess on a round of a set is `not_found` for anyone
  but its player, and for them once a newer set of the era has replaced it, and `bad_request` until the rounds before it are guessed; its answer holds `next`, the next round
  (`null` after the fifth), whose id is sent only then.
- `GET /api/puzzle/{id}/map` and `GET /api/puzzle/{id}/names`: the puzzle's map and the names of its shapes. They need
  no player, except for a round of a five-map day, an All eras day's included: only the cookie's existing player gets
  it, and only for their next round or one they have played; anyone else (no cookie included, and no player is made)
  gets `not_found`. A puzzle of a kind the server does not know (`SERVED_KINDS` in `src/server/rounds.ts`) is
  `not_found` for everyone, for its map, its names and a guess.
- `POST /api/guess` with `{ puzzleId, year, tookMs, localDate }`: the score, the span and the clues, once the guess is
  stored. One result per player and puzzle: a second guess answers the first. On a daily, `localDate` must be the date
  it is the daily of (an older or newer daily is `bad_date`); the page sends the date it asked the daily for, so a
  round that runs past the player's midnight still counts. A round of a five-map day is bound to its day's date the
  same way; a guess on it is `bad_request` until the player has guessed every round before it in their own order, and
  its answer also holds `next`, the next round as `/api/day` gives it (`null` after the fifth), and after the fifth
  `common`, as `/api/day`'s. A round of an All eras day is played the same way; its year must be in its own map's era,
  and it is scored on that era's curve.
- `GET /api/stats?date=YYYY-MM-DD`: the cookie's own player's stats (of one era: the modern one, or the `&era=` named,
  as for the daily), with the date taken as the daily's is:
  `{ daily: { played, current, best, average, bestScore, buckets, days }, random: { played, average } }`. `random`
  counts finished random sets, each by the mean of its five scores, rounded, and single random rounds by their one
  score; an unfinished set is not counted. `current`
  and `best` are streaks; `bestScore` is the best daily score; `buckets[i]` counts the daily scores that fill `i` of
  the share text's ten squares; `days` is `[{ date, score, distance, maps }]`, one per day played, by the result's
  stored local date, oldest first. An average or best score is a whole number, or `null` with no games. Everything in
  `daily` is over days: a five-map day is played once all five rounds are, with the mean of its five scores (and of its
  distances), rounded, and `maps: 5`; an unfinished one is not played and keeps no streak. A one-map day from before
  the switch is played with its one score and `maps: 1`, so a streak runs across the switch. `&era=all` gives the All
  eras daily's own stats and streak, over its finished days only (no era's stats count them, nor they an era's), with
  `random` always `{ played: 0, average: null }`.
- `GET /api/puzzle/{id}/spread`: how everyone scored on a daily, for a player who has played it:
  `{ players, average, buckets, beaten }`, `beaten` being the share of the other results with a strictly lower score,
  as a whole percentage rounded down. A player with no result for the puzzle, or a random puzzle, gets `not_found`.
  For any round of a five-map day it is the day's spread, over the players who finished the day, by their day scores,
  for a player who has finished it (`not_found` before); for a round of an All eras day, the All eras day's, counted
  under `all:<day>` whatever its maps' eras.
  It counts only results whose guess came from a browser that sent its player cookie back, and at most three from
  one client address on one daily (`src/server/spread-count.ts`; on a five-map day, on one day of an era, counted at
  the player's first round of the day, whichever of the day's rounds it is, and carried to their other rounds); a
  cookieless guess is still stored and scored. Under
  five counted results only `players` is given (`average` and `beaten` are `null`, the buckets zero), so one address
  alone cannot supply the four results it would take to read another player's score back.
- `GET /api/health`: `{ ok: true }` once the server has started and the map data in `data/` loads, for Railway's
  health check (`src/server/health.ts`). It reads no database, makes no player and is not rate limited.
- `POST /api/ref` with `{ tag }`: one visit for a shared link's source tag ("Referral counts" below). It answers 204
  with no body, counted or not, reads and sets no cookie, makes no player, and is limited to 10 a minute per address.
- `GET /api/app`: what the iPhone app (`mobile/`) asks when it starts: `{ minVersion, signIn, signedIn }`, the oldest
  version of the app that still works (`APP_MIN_VERSION`, `1.0.0` unset), whether sign-in is on, and whether the
  request has a session cookie (not checked here) (`src/server/app-status.ts`). It reads no database, makes no player,
  and is limited to 300 a minute per address, apart from the sign-in routes' 30.

Nothing sent before the guess is stored holds the year, the span, a clue or the map's id. A POST must be
`Content-Type: application/json`, at most 2 KB, and, when it has an `Origin` header, come from the site's own host.
Every answer has `Cache-Control: private, no-store`, and every error is `{ error, code, requestId }`, with the same
request id in the server's log line. Guesses are limited to 30 a minute per player and 150 per address, and new
puzzles (random, random sets, daily, day, stats and spread together; a new set counts 5) to 60 a minute per player and
300 per address, in the server's memory. An address gets five times a player's limits so that a classroom, whose
pupils share one network address, can play together (Peter, 10 December 2026; until then an address had a player's
30 and 60). A puzzle's map and its names are limited to 600 a minute each (120 until then), per address only (they
need no player): a round fetches each once after a new puzzle, so an address meets the new puzzles' limit first. The
address is the second `X-Forwarded-For` entry from the right, the one before Railway's edge, as measured on Railway
(`TRUSTED_PROXY_HOPS` and `clientIp` in `src/server/http.ts`, `docs/deploy.md`); a header with fewer entries, as
`next start` alone sets, is one key for every such request. An IPv6 address counts by its /64, since one client
usually holds a whole /64; an IPv4-mapped IPv6 address counts as its IPv4 address.

## Referral counts

A link to any page can carry a source tag, such as `https://globeyear.com/?ref=hn`, to count how many visits each
place you post it in brings. Only the total per UTC day and tag is kept, in the table `referral_count`: no cookie, no
address, no player and no time of day (the privacy page says so, under "If you play without an account").

- A tag is 1 to 24 lower-case letters, digits or hyphens (`REF_TAG` in `src/lib/referral.ts`). Anything else, `HN`
  included, is not counted. Use one tag per place: `hn`, `reddit-geography`, `newsletter`.
- The page counts it (`src/components/RefCount.tsx`, in the root layout): it takes `ref` out of the address bar, then
  sends the tag to `POST /api/ref` once, without cookies. A reload, going back, or a link copied from the page does not
  carry the tag, so none of them counts again. Link previews (Slack, Discord, X, Hacker News's crawler) run no script,
  so they are not counted; nor is a visitor with scripts off, who cannot play anyway.
- It counts visits, not people: opening the link twice counts twice. One address adds at most 10 a minute.
- A day keeps at most 200 tags (`REF_TAGS_PER_DAY` in `src/server/referral.ts`), so made-up tags cannot fill the
  table: past that, a tag already seen that day still counts and a new one is dropped.

To read the totals, open the Railway project, then the Postgres service, then its Data tab, and open the table
`referral_count`. Or, from anywhere that can reach the database (`psql "$DATABASE_URL"`), the last 14 days by tag:

```sql
select day, tag, visits
from referral_count
where day >= current_date - 14
order by day desc, visits desc;
```

and each tag's total over all days:

```sql
select tag, sum(visits) as visits, min(day) as first_day, max(day) as last_day
from referral_count
group by tag
order by visits desc;
```

## The globe

The globe is drawn on a canvas by `src/components/Globe.tsx`, ported from the tested prototype: the drawing in
`src/components/globe/draw.ts`, the names in `labels.ts`, tapping in `pick.ts`, and the view and dragging in `view.ts`.
Its two palettes, one for each theme ("Light and dark" below), are in `src/game/palette.ts`.

Names are worked out once per map (`labelsFor`) and placed every frame (`drawLabels`), biggest country first, no two
overlapping. Since Peter's report of 4 December 2026 they stay calm while zooming: a name grows with the square root
of the zoom (twice as big at 4x), only in the set sizes of `LABEL.sizes`, and steps up only once clearly past a size.
A name drawn last frame keeps its room, and its place and turn while they stay on the screen clear of the rim (it moves
when its place is carried off the screen or into the fade, or another place lets it be clearly bigger), so zooming in
never takes it away for a neighbour that only now has room, unless that country is three times bigger (`LABEL.keep`). On a phone the shrink to the disc's size
(`scaledFont`) follows the globe at 1x, not the zoomed one. A big country seen only in part, close up, has its name
set on a spare place in view (`LABEL.spares`). A name fades near the rim, from 85% of the disc's radius, but never
below 60% (`LABEL.faint`), so it stays readable, and it goes once it would reach past the rim.

The globe zooms from 1x to 4x by the wheel, a pinch, its own + and − buttons, and the + (or =) and − keys. A button or
key press is one step of the square root of 2 (1x to 4x in four presses), worked out in `src/components/globe/zoom.ts`
and handed to d3-zoom as a 200 ms transition, so every way of zooming shares one zoom and its limits; + is disabled at
4x and − at 1x. The keys work wherever the focus is, except in a text box, slider, menu or dialog.
`<Globe controls={false}>` leaves out the buttons and the keys. The page places the buttons with the CSS variable
`--globe-zoom-inset` (bottom right without it). The canvas carries the current zoom as `data-zoom`, for the browser
tests.

`/dev/globe` shows the globe on its own, on the newest map, with a theme switch: a development page, for building
and testing it. It answers in `npm run dev`, and in a production build only when `GLOBEYEAR_DEV_PAGES` is `1`, which
the browser tests set for the server they start. A deployed site must never set it; without it every address under
`/dev` answers 404 with the not-found page (the proxy, `src/proxy.ts`) and no map is sent. `/dev/globe?lon=0&lat=0`
starts it over another point. `/dev/forwarded`, behind the same switch, shows the forwarding headers a request
arrived with and the client address the rate limits take from them (`src/server/forwarded.ts`), for measuring the
platform's proxy once deployed (`docs/deploy.md` at the root of the repository).

## The round

`src/components/Round.tsx` is the screen a player plays on, for `/` (the All eras daily, for the browser's own local
date), each era's daily at `/era/<era>` and its random rounds at `/era/<era>/random`. Both pages are prerendered HTML that holds no puzzle: the round asks the API for one once it runs in the
browser (`src/lib/api.ts`), and the year, the span and the clues arrive only in the guess's answer. One layout serves
phone and desktop: the globe fills the screen above a slim bar (the year slider and number box of `YearPicker.tsx`, and
Guess), and the page never scrolls. A round starts with no year (Peter's phone test, 9 December 2026: a year preset to
the middle of the era scored 61 on average with no look at the map): the box is empty, the slider rests in the middle
with a hollow thumb, and Guess is unavailable (`aria-disabled`, still in the tab order, its reason read out) until the
player moves the slider, taps it, uses its arrow keys or types a year; a press before that says "Pick a year first". After the guess the reveal (`Reveal.tsx`) sits over the globe: a panel along the
bottom on a screen taller than 5:4 is wide, a card at the bottom right on a wider one. The globe's zoom buttons sit
where the reveal never goes: at the top right under the header's tools on a tall screen (the panel stops short of
them), at the bottom left of the globe's area on a wide one. A daily already played opens on its reveal.

A random year is always one tap away: a button in a row of its own under the title (beside Change era when the data
holds an older era, and before the round's line, "Daily #8") starts a random round of the page's era, before the guess
and after it (`src/game/nextRound.ts`). On the daily it reads "Play random" and opens the era's random page; the daily
is left as it was, unanswered and with the streak untouched until it is guessed, and the title or the era picker's
Daily link goes back to it. On a random round it reads "Skip map" before a guess and "Play again" after one, and loads
a new puzzle in place through `POST /api/random`, so a skip counts against a player's 60 new puzzles a minute like any
other.
Once random play is in sets of five (`GET /api/random/set` says so), the random page plays a set as a five-map day is
played ("Random set · Map 3 of 5", "Next map (4 of 5)", then "See your set"), resumes the player's open set after a
reload, and ends on the set card (`SetCard.tsx`): the total out of 500, the average out of 100, the five scores, Share
(`setShareText`: the day card's look, with `🌍 Random set 🌍` in place of the date and no streak line, and the era's
random address; see "The five-map daily" above) and Play again.
There the button reads "New set" until the fifth map is guessed (a fresh set in place of the open one; there is no
skipping a map inside a set) and "Play again" after it, and the Stats sheet's random line reads "Random sets: 4
played, average 71".
When the API refuses one as too many, the page says so in the API's own words ("Too many requests. Wait a minute and
try again.") with Try again. Under 360 px the line drops the era's years ("Ancient · Daily #8"; the era picker still
names them), so the row keeps above the zoom buttons whatever the system font's width. A tapped country's name shows
at a fixed place under that row, never on the country, cut short with an ellipsis when it is longer than the room. How to play
(`HowToPlay.tsx`) opens once per device (`localStorage`, `gy_seen_howto`). While sign-in is on, the header's last tool
is the account button (`AccountButton.tsx`, Peter, 9 December 2026): a person, "Sign in", or filled and "Account (signed
in)", opening `/account` in the app, so going back finds the round as it was. Each round page passes it in, drawn per
request as the footer's link is. The header's first tool is the theme button (see "Light and dark"), in the place of the
palette menu, which under 420 px had shown three dots of colour instead of its words to make room for the account
button: the four round tools, all 44 px, fit beside the title at 320 px. Stats (`Stats.tsx`) opens from the header:
the daily's games played, average, best score, current and best streak (`src/game/streak.ts`), the streak rule, the
streak badges at 5, 14, 30 and 100 days (`src/game/milestones.ts`), a month calendar of the dailies played
(`Calendar.tsx`) and a bar for each number of squares, with random rounds on a line of their own, and Share stats. It is fetched when it opens and after each guess, and it says the progress
is kept on this browser: the player is the cookie's. What the number box takes is checked by `parseYear`
(`src/game/yearInput.ts`) before anything is sent. After a daily the reveal also counts down to the player's own
midnight (`src/game/countdown.ts`), says what keeps the streak, names a streak milestone just reached, and shows
today's spread (`RevealDaily.tsx`), the average and bars folded behind "Show how everyone did" so the panel keeps its
height on a phone. Share sends `shareText` and Share stats `statsShareText` (`src/game/share.ts`) through the
device's share sheet where there is one, the site's address as the sheet's own url and every other line as the text
(`forShareSheet`; on an iPhone or iPad the whole text alone, since the sheet's Copy there keeps only the text:
`shareDataFor`), and copies the whole text, address and all, where there is not or it fails (`src/lib/share.ts`). A
result's squares are green for filled and white for empty: `🟩🟩🟩🟩🟩🟩🟩🟩⬜⬜ 84/100 🎯`.

## Light and dark

The site has a light theme and a dark one (Peter, 10 December 2026: "get rid of the color change, we should just add a
dark mode theme"). Until then the round's header held a palette menu, "Ink and wash" or "Old atlas", kept under
`gy_palette`; Ink and wash is now the light theme, Old atlas is gone, and a stored `gy_palette` is removed when seen (an
Old atlas there simply gives the default). Every page takes the theme: the round, the globe, the reveal, the day and set
cards, the sheets, the account and sign-in pages, the eras pages, Credits, Privacy and the not-found page. The link
preview image stays in the light palette.

- **Which theme.** The device's setting (`prefers-color-scheme`), followed live when it changes. The round's theme button,
  first of the header's tools (`ThemeButton.tsx`: a round 44 px button, a moon in the light theme and a sun in the dark,
  "Dark theme" with `aria-pressed` to a screen reader), picks the other theme, kept in `localStorage` (`gy_theme`). A
  choice is kept only while it differs from the device's setting: pressing back to the device's own theme keeps
  nothing, and a device that comes round to the theme chosen drops the choice, so the site follows the device again
  (`src/game/theme.ts`, `src/components/useTheme.ts`). Another tab's choice is taken up at once.
- **The page's colours** are CSS custom properties in `src/app/globals.css`: the light theme's in `:root`, the dark
  theme's for a device set to dark (unless the player chose light) and for a player who chose dark (`data-theme` on
  `<html>`). `test/theme-colours.test.ts` checks the two dark sets agree and every text colour reaches 4.5 to 1 on its
  ground in both themes.
- **The globe** is drawn in the theme's palette: in the dark one the same eight country colours a tenth of the way to
  the night paper, on a dark sea, with dark borders, light names on halos washed towards the paper, and a ruled
  territory washed towards a warm grey, so it reads as a paler tint of its ruler and stays clear of the sea and of
  unclaimed land. `test/palette.test.ts` checks every name reaches 4.5 to 1 and that the colours stand apart as far as
  the light palette's.
- **No flash of the wrong theme.** A small fixed script in every page's `<head>` (`THEME_SCRIPT`) puts a kept choice on
  `<html>`, and the browser's bar colour on both `theme-color` tags, before the page is drawn; with none kept the CSS
  and the tags (one per device setting) follow the device. React puts the page's `<meta>` tags above the layout's own
  `<head>` children, so the tags are in place when the script runs (`e2e/theme.spec.ts` checks with every script file
  refused). The pages are prerendered, so the script cannot carry a request's nonce: the Content Security Policy allows
  exactly its text by its SHA-256, as it does React's one fixed script (below). After that, `useTheme.ts` keeps both up
  to date.

## The older eras

Three older eras are built from Cliopatria by the data build at the root of the repository (its README, and
`docs/older-eras-proposal.md`): `classical-ancient` (1000 BC to AD 499), `medieval` (500 to 1491) and `early-modern`
(1492 to 1879), named in `src/game/eras.ts`. They play as the modern era does, each on its own:

- **Pages.** `/era/<era>` is its daily and `/era/<era>/random` its random rounds (`src/app/era/[era]/`), one page per
  era built ahead, the modern era's too (`/era/modern`); the proxy answers 404 for a name that is no era. The home
  page is the All eras daily, the era picker's first entry; every share text links its daily's own page and names it
  ("🌍 Modern · Dec 10, 2026 🌍", "🌍 All eras · Dec 10, 2026 🌍" with an era mark before each square). When the data
  holds an older era, a Change era button under the title opens the era picker (`Eras.tsx`), a sheet listing each era with
  its years and two links, Daily and Random, and the line beside the button names the page's era with its years
  ("Medieval (500–1491) · Daily #12"). The button has a row of its own because the header's row has no room for a
  fifth tool on a 375 px phone (it holds the theme button, Stats, How to play and the account button). Without an older
  era the line is as it always was,
  and an era's page says the era is not here.
- **Years.** A year before AD 1 is negative and there is no year 0 (`src/game/years.ts`). The page writes "200 BC",
  and "AD 14" where BC years are about; the number box takes "200 BC", "AD 14" or "-200" in the ancient era, whose
  slider has no place for year 0. `distance()` counts 1 BC to AD 1 as one year.
- **Score.** The curve is the modern one, at a pace of each era's own from the density of its maps (Peter's
  decision B1): 228, 151 and 77 years (`ERA_PACE` in `src/game/score.ts`). The modern era's score is unchanged: its
  pace is a fixed 40 years (`MODERN_PACE`), not half its width, so a modern era from 1880 scores as the one from 1945
  did (docs/1880-1944-plan.md, section 7). Stored results keep the score they were given.
- **Daily.** Each era has a schedule of its own (`era_daily`, `ensureEraSchedule` in `src/server/schedule.ts`): every
  map of the era once a cycle, and two days running at least 5 maps apart in the era's list of spans in time order,
  across the joins of cycles too (decision C). Its days are numbered as the modern ones, from `DAILY_EPOCH`, and its
  schedule starts at the first day anyone asks for, less two; a request for an earlier day that reaches it later is
  filled in backwards. It never stops for the data's shape: when an era's maps cannot keep the gap (a world that comes
  back, or few maps), each cycle keeps the largest gap it can.
- **Starting view.** A modern puzzle opens on a random view with land in its middle and round it: at least a quarter
  of what is seen within half the disc's radius of the middle is land, so a speck of island in an ocean is passed over
  (`src/server/start-view.ts`; Peter's phone test, 9 December 2026). An older era's land is mostly blank, so its puzzles open
  facing the largest polity on the map, moved by up to 20 degrees of longitude and 10 of latitude, drawn per puzzle
  and stored with it (`src/server/era-view.ts`), its middle on held land with land round it as above (land nobody
  holds counts as land there). The view's latitude stays within 60 N and 50 S, as every view's does,
  which comes first: a polity whose middle lies beyond gives a view at that limit. The centre is worked out from the play file alone, which the browser
  gets anyway, and each map's once per process.
- **Stats and sharing.** The stats count each era's rounds apart. Every share text names its era (Peter, 3 December
  2026): "Globeyear Modern #8" and "Globeyear Modern stats", and an older era with its years, "Globeyear Medieval
  (500–1491) #12", with the era's own address. The modern era's years are left out, as its last year moves each
  January.
- **Database.** Migration `0002_older-eras` adds `era` (default `modern`) and `era_day` to `puzzle`, and the table
  `era_daily`. An older era's daily names its day in `era_day`, never in `daily_number`, so the modern daily's index
  and every statement of the previous version runs as before (`test/db/schema.db.test.ts` migrates a database of the
  previous version and checks); `puzzle_daily_shape_check` is the one rule replaced, by one that also takes an older
  era's daily. What the previous version reads changes in one way: its stats have no era, so for a player who has
  played an older era they count those rounds too (in its random line, and in its daily games played, average, best score, bars and
  calendar, though not its streaks, which read only modern day numbers). That matters only while both versions run side by side during a deploy.

## Security headers and the fixed pages

Every answer, pages, API and files alike, carries the security headers of `src/server/security-headers.ts`:
`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a
`Permissions-Policy` that turns off what the game never uses (camera, microphone, geolocation, payment, USB and more;
the share sheet and the clipboard stay allowed for Share), and in production `Strict-Transport-Security` for two years, without
`preload` while the domain is not settled. `next.config.ts` sends these, and leaves out `X-Powered-By`.

The Content Security Policy comes from the proxy (`src/proxy.ts`), because a page's policy carries a nonce that is new
for each answer: `default-src 'self'`, scripts only from the site itself or with the nonce (and the hashes of two fixed
inline scripts, React's and the theme's, below), styles only from the site's CSS files, `connect-src 'self'`, no plugins, no other base or form
target, and `frame-ancestors 'self' https://petergabor.com https://www.petergabor.com` (below). No `'unsafe-inline'` for scripts ever; only `npm run dev` adds `'unsafe-eval'`
(React's development build) and inline styles (Next.js's overlay). Next.js reads the nonce from the request's policy and
puts it on the inline scripts it writes (the bootstrap and the page's data).

How that fits the prerendered pages: with Cache Components, a page's prerendered shell holds no inline script of
Next.js's own, and Next.js writes those scripts when it finishes the page for a request, with that request's nonce.
The root layout (`src/app/layout.tsx`) holds a small part that waits for the request, so every page is finished per
request: its shell is still built ahead and sent at once, and the scripts follow it. Two inline scripts are left in the
shell, each always the same text, so the policy allows each by its SHA-256: React's (`test/security-headers.test.ts`
checks the hash against the React that Next.js bundles) and the site's own theme script in `<head>`, which puts a
player's light or dark choice on the page before it is drawn (`THEME_SCRIPT` in `src/game/theme.ts`;
`test/theme.test.ts` checks its hash). The cost: each page view runs a small render on the server,
and pages are sent `private, no-store`, so a shared cache will not keep them.

### Shown in a frame on petergabor.com

Peter's own site may show the game in an `<iframe>` (Peter, 9 December 2026: "Yes, allow embed"). The policy's
`frame-ancestors` names the site itself and exactly two other origins, `https://petergabor.com` and
`https://www.petergabor.com` (`FRAME_ANCESTORS` in `src/server/security-headers.ts`); every other site's frame is
refused, a subdomain of petergabor.com and plain http among them. There is no `X-Frame-Options`: its only values, `DENY`
and `SAMEORIGIN`, would refuse petergabor.com too, and a browser that knows `frame-ancestors` follows it instead.
`e2e/frame.spec.ts` frames the site from both origins and from three that must be refused.

Inside that frame the site is a third party, and that shapes what plays there:

- **The player cookie is kept, apart.** It is SameSite=None and Partitioned (CHIPS), so the browser keeps it in the
  frame under the top-level site petergabor.com: a player in the frame is a player of its own, not joined to the one
  on globeyear.com. The five-map daily and random sets, whose rounds belong to that player, play there
  (`e2e/frame-five-map.spec.ts`). Chrome, Edge and Firefox partition cookies. Safari does only from 26.2; an older
  Safari blocks the cookie in the frame, so there the five-map daily shows "Can't reach Globeyear" and a random set's
  guess answers 404, as every browser did before 10 December 2026. Only the one-map daily, keyed by its puzzle id,
  plays without a cookie.
- **Sign-in does not work there**: the session cookie stays SameSite=Lax and unpartitioned, so the browser never stores
  it in the frame. A player who wants an account uses globeyear.com itself.
- **Storage is kept apart** per top-level site (theme, How to play seen), so the frame starts as a first visit.
- Share inside the frame needs the parent to delegate it: `allow="clipboard-write; web-share"` on the `<iframe>`.

`/credits` names the sources of the borders and their licences (for Cliopatria, the data build's credit line word for
word: Cliopatria's licence, CC BY 4.0, asks for appropriate credit to the authors and the source, a link to the
licence and a note of the changes made, and that line gives all three; Cliopatria asks for no wording of its own), says borders are approximate, and gives the rules the
border data follows. `src/app/not-found.tsx` answers an unknown address with status 404, and `src/app/error.tsx` (with
`global-error.tsx` for a failure in the root layout) shows a plain sentence, never the error itself. The foot line of
every page links to Credits.

## Link previews and icons

Each playable page carries the tags a shared link's preview card is made from (Open Graph and Twitter's), built by
`pageMetadata` in `src/lib/page-metadata.ts`, with every address absolute on https://globeyear.com. The home page has
a title and description of its own (Peter, 14 December 2026): "Globeyear: guess the year from the world's borders" and
"Five maps a day, 1000 BC to today. Free, no account." The era pages keep "Globeyear, modern daily" and the like, and
"Guess the year of a world map." The picture is `src/app/opengraph-image.tsx`, a globe with no map and no year
(`e2e/link-preview.spec.ts`).

The icons are that globe on its own, drawn once in `src/lib/icon-art.ts`: `src/app/icon.tsx` (the tab, 32 pixels, and
192 for a shortcut Chrome on Android adds to the home screen), `src/app/apple-icon.tsx` (an iPhone's home screen, 180
pixels on the light paper) and `src/app/favicon.ico` (16, 32 and 48 pixels, at `/favicon.ico`). Next.js cannot generate
a favicon, so that one is a committed file: after changing the drawing, run `npm run icons` and commit the new file;
`test/icon.test.ts` fails while it is stale. `e2e/icons.spec.ts` checks every page names all four and each answers.

## Map data

The site serves the maps the data build at the root of the repository compiles. `npm run data` puts them in
`data/` (git-ignored): `index.json` and `maps/<id>.play.json` and `<id>.reveal.json`, and, for each older era the data
has, `eras/<era>/index.json` and `eras/<era>/maps/`; nothing else. Data without `eras/` (a release made before the
older eras) gives the modern era alone, and the site hides the others. `npm run dev` and `npm run build` run it first.

- By default it copies them from the repository's `dist/`. Run `npm ci && npm run fetch && npm run build` at the
  root first; without `dist/index.json` it stops and says so. The files are cloned where the disk allows (APFS), so the
  older eras' 116 MB take no extra room.
- With `DATA_RELEASE` set (like `v0.1.0`) it downloads `globeyear-data-<DATA_RELEASE>.tgz` from that release instead,
  and refuses it unless its SHA-256 is `DATA_SHA256` (from the release notes). While the repository is private the
  download needs `DATA_RELEASE_TOKEN`, a GitHub token that can read the repository's contents.

It reads these from `.env` if there is one; variables set in the environment win. `data/` is replaced as a whole
and only once the new files are checked, so a failed run leaves the old data in place. The server reads it through
`src/server/catalogue.ts`; the unit tests use the small fixture in `test/fixtures/data/` instead.

## Scripts

- `npm run data`: fills `data/` with the map files (see above).
- `npm run dev`: the development server.
- `npm run build`: the production build.
- `npm run start`: serves the production build.
- `npm run lint`: ESLint.
- `npm run typecheck`: writes Next.js's route types, then runs `tsc --noEmit`.
- `npm test`: the tests in `test/` (Vitest), the database tests included (see above).
- `npm run db:generate`: writes a migration in `drizzle/` for the changes to `src/server/db/schema.ts`. Name it with
  `npm run db:generate -- --name <what-changed>`.
- `npm run db:migrate`: applies the migrations in `drizzle/` to the database in `DATABASE_URL` (read from `.env` if
  there is one; real environment variables win).
- `npm run icons`: writes `src/app/favicon.ico` from the icon's drawing (see "Link previews and icons" above).
- `npm run test:e2e`: the browser tests in `e2e/` (Playwright, Chromium). Run `npm run build` first, and once
  `npx playwright install chromium`. They apply the migrations to the database in `DATABASE_URL` as set in the
  environment (Playwright does not read `.env`); only when it is unset, and outside CI, do they fall back to the local
  one from `docker-compose.yml`, so start it first. As for the database tests, an address that is not a Postgres on
  this machine (127.0.0.1, localhost or ::1) stops the run before anything is migrated or started. Then they start the
  production build on port 3100 (or the port in `E2E_PORT`), with the development pages on. `E2E_PORT=3110 npm run
  test:e2e` uses another port, so two checkouts can run them at once. A server already running on that port is never
  reused, since its database and settings cannot be checked: the run stops at once, saying the port is in use; stop
  that server or pick another `E2E_PORT`. Before the specs, `e2e/all-eras.setup.ts` writes today's All eras day with an
  Ancient map in it (a fresh database is needed for that: the run stops saying so when the day was drawn before), so
  the All eras specs meet BC years every run; with `ALL_ERAS_SCREENS=<folder>` they also save phone and desktop
  pictures of a map, its reveal and the day card there. `e2e/headers.spec.ts` also starts a second
  production server of its own, on a free port and without the development pages, to check that `/dev/globe` answers
  404 there. Each test sends a client address of its own in `X-Forwarded-For`, followed by a stand-in for Railway's edge
  as Railway writes the header (`e2e/fixtures.ts`, which every spec takes `test` and `expect` from), so the
  per-address rate limits count each test on its own, as they would each player. `e2e/eras.spec.ts` plays the older eras when `data/` has them, and otherwise checks that the site hides
  them.
- `npm run check`: lint, then typecheck, then `npm test`. CI runs this against its own Postgres, then the build and
  the browser tests (`.github/workflows/site.yml`).

## Two TypeScripts

Two TypeScript packages are installed side by side, because typescript-eslint (which ESLint uses through
`eslint-config-next`) does not support TypeScript 7 yet: it needs TypeScript's programmatic API, which TypeScript 7
does not ship. Its tracking issue is typescript-eslint/typescript-eslint#10940. This is the setup the TypeScript 7
announcement documents:

- `@typescript/native` is TypeScript 7.0.2 and provides the `tsc` command, so `npm run typecheck` checks the code
  with TypeScript 7.
- `typescript` is Microsoft's TypeScript 6.0 compatibility package (`@typescript/typescript6`). ESLint loads its
  API, and `next build` type-checks with its `tsc6` command.

Remove this when typescript-eslint supports TypeScript 7: `typescript` goes back to a plain `7.x` version and
`@typescript/native` is dropped.

Three ESLint plugins that `eslint-config-next` uses (eslint-plugin-react, eslint-plugin-import and
eslint-plugin-jsx-a11y) declare support for ESLint up to 9, so npm prints peer warnings on install. Their rules were
checked to run under ESLint 10.

## Deploying

The site runs on Railway, built from `Dockerfile` in this folder. `docs/deploy.md` at the root of the repository
lists the services, every variable by name, the service settings, the first-deploy checklist, the checks to run after
it, the domain and how to roll back.

## Plans

The design and the build plans live in `docs/superpowers/` at the root of the repository.
