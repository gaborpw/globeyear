# The All eras daily: a design

Status: design, 10 December 2026; Peter answered every decision the same day
(section 10). Nothing is built. His decision, in his words: "all eras so they
stay within their era for a guess so its not too hard but it can be modern or
ancient or the other ones we have". So a new daily joins the four there are:
five maps a day, each from one of the four eras, and each guessed inside its
own era. It becomes the home page when it ships, and the Modern daily moves
to an address of its own, `/era/modern` (his answer C, section 5). The Modern
daily and the three era dailies otherwise stay as they are
(`docs/five-map-daily.md`).

The counts of places come from the v0.5.0 release index (the latest release;
SHA-256 `22a22e68…fcce`, checked): modern 104 (104 map ids, 1880 to 2025),
early modern 116, medieval 151 and ancient 151. The era shares in section 2
are counted exactly; the return times come from a scratch simulation of the
rules below over 20,000 days.

## 1. Format

- A day is five maps, the same five for everyone, each from one of the four
  eras, drawn at random, with at most two from one era (section 2). Each
  player plays the five in an order of their own, as on the other dailies
  (Peter, 5 December 2026: "Shuffle per player").
- Each map says its era before the guess (section 4). The slider and the
  typed year take only that era's years, and the guess is scored with that
  era's curve and pace (`paceOf` in `site/src/game/score.ts`), out of 100.
- The day's total is out of 500 and its score is the mean of the five,
  rounded, as on the other dailies. Its number is every daily's number for
  that date ("Daily #12"), counted from `DAILY_EPOCH`.
- It has its own page, the home page, and its own stats, streak, share text
  and spread (sections 4 to 6). The era picker gains it as its first entry.
- At most two maps from one era (Peter, 10 December 2026, his default, kept
  in his answer B), so a day is never all Ancient. The rule is the
  generator's alone, so changing it later needs no migration.

## 2. Drawing a day

Each day is drawn once, on its first request, with the server's secure random
numbers, and stored (section 3); everyone then plays the stored rows. It is
never computed from the date: a seed in the code would let anyone work out the
days ahead, which the stored schedules exist to prevent.

**The eras.** The day's five eras, in its common order (rounds 1 to 5), are
drawn first, once: one of the orders of the held eras in which no era comes
more than twice, all equally likely. They are never drawn again for that day,
whatever the maps' rules then find: a failed try draws the maps again, not the
eras, so an era short of open maps never makes the orders that leave it out
likelier (section 9, PR 1, tests it). With four eras that is 600 orders.
Every day has three or four eras, and one of them twice at least; 40% of days
have all four; a given era is missing on 15% of days; each era has 1.25 maps a
day on average.

With fewer eras held the cap rises to what five maps need (three with two
eras), and further while that is needed for five different maps: rule 1 below
wins over the cap. Two eras holding 1 and 4 maps take 1 and 4 rounds. Only
when the data holds fewer than five maps in all does a map repeat (test
catalogues only), and then only once its era has shown all of its own
(`slotsFor`).

**The maps.** Each round's map is drawn evenly from its era's places
(`placesOf` in `site/src/server/five-map-schedule.ts`: an older era's spans in
time order, the modern era's map ids in time order), keeping these rules, in
order of importance:

1. **No map twice in a day.**
2. **No map again within R days** of its last showing on All eras, R = 4 ×
   `repeatWindow(places)`, from the era's current count of places: 40 days
   for modern, 44 for early modern, 60 for medieval and ancient. An era has about a quarter as many maps a day here as
   on its own daily (1.25 instead of 5), so R is four times its daily's: still
   half a map's average return.
3. **The gap.** The day's places are at least the era's gap apart (`dayGapOf`:
   8 in the modern era, 5 in the older ones), and as far from the places of
   the day before and the day after, where those are stored. The four eras'
   places are read as one list in time order (Ancient, Medieval, Early modern,
   Modern), so the gap holds across the join of two eras too: Ancient's last
   maps (to AD 499) never come with Medieval's first (from 500), nor Early
   modern's last (to 1879) with Modern's first (1880). Between two eras the
   larger gap counts.
4. **Not next to the era's own daily.** Each round keeps its era's gap from
   the five maps of that era's daily of the same day, so a player who has
   just played the Modern daily does not meet one of its maps, or a
   neighbour, on All eras. With `FIVE_MAP_FROM` set to `off` there are no
   five-map days to read, and the rule is passed over.

**Why a window and not cycles.** The era dailies run in cycles: every map once
before any twice. An era's maps come here on 0 to 2 rounds a day at random, so
a cycle per era would need its place in the cycle stored; the window needs
only the days around the one drawn. Every map is equally likely, so the
average return is what cycles would give; the cost is no ceiling on the
longest wait. Days between two showings of a map, in the simulation:

| Era (places) | R | Average | Shortest | 99% under | Longest |
|---|---|---|---|---|---|
| Modern (104) | 40 | 83 | 41 | 240 | 605 |
| Early modern (116) | 44 | 93 | 45 | 265 | 504 |
| Medieval (151) | 60 | 120 | 61 | 340 | 693 |
| Ancient (151) | 60 | 121 | 61 | 342 | 640 |

A long wait here matters little: the same map comes every few weeks on its
era's own daily. A map that a data release adds can come the next day drawn,
with no cycle to wait for.

**Step-down, never throwing.** For the day's order, each try draws the maps,
up to 2,000 tries a level, then a level asks for less: first rule 4's gap, one
place at a time down to 1 (never one of the daily's own maps), then rule 4
goes; then rule 3 against the days around, then rule 3 inside the day, then R
down to 0, leaving rule 1 alone. That always succeeds when the held eras have
five different maps between them, as the slots then never ask an era for more
maps than it has. A level the order can never fill is skipped without trying.
So it never throws for a catalogue with maps, as PR 23 requires of every
schedule. Keeping the order once drawn, the module of PR 1 steps rule 4 down
by one place on 1 to 5 days in 20,000 (three seeds on v0.5.0's eras), and
nothing else ever; a day takes about 0.1 ms.

**Stored, under a lock.** `ensureAllErasDay(n)`, beside `ensureDaySchedule`:

1. If day n's five rounds are stored, it is done (most calls).
2. It makes sure each held era's own five-map day n is stored
   (`ensureDaySchedule`), before taking its own lock, so no lock is ever held
   while another is waited for. If that fails for an era, rule 4 is passed
   over for that era; it never stops All eras.
3. In one read-committed transaction it takes
   `pg_advisory_xact_lock(hashtextextended('all-eras-schedule', 0))`, checks
   again, reads the stored All eras days n - H to n + H and the eras' own
   days n, draws, and writes the five rows in one insert. H is the largest R
   of the eras held now (`historyDays`): 60 on v0.5.0, and it grows with an
   era (64 for 160 places), so rule 2 always sees every day it needs.

Only the day asked for is drawn, never days ahead. The rules look both ways,
so a day drawn out of order (a player at UTC+14 asks for tomorrow first) keeps
them with the days on either side; a day nobody asked for is never drawn and
is simply absent for the rules. The date check (`dayNumber`: within a day of
the server's UTC date) keeps requests to yesterday, today and tomorrow.
Stored rounds are read back through `spanFor` and `placeOf`, so a renamed map
(an alias) still counts as shown and a map the data no longer has is passed
over.

Each round takes a year from its place's spans (`pickYear`) and a starting
view: near the largest polity of an older era's map (`eraCentre`,
`viewNear`), anywhere on a modern one (`pickView`). Its puzzle moves the view
onto land when it is made (`plannedOnLand`), as a five-map round's does.

## 3. Stored data

All additive, in one migration, `0010_all-eras-daily`. No existing row is
changed.

- **New table `all_eras_round`**: number, round_no (1 to 5), era (the map's
  own, one of the four), map_id, year, view_lon, view_lat. Key (number,
  round_no), and a unique constraint on (number, round_no, era) for the
  foreign key below. The same checks as `day_round`: era one of the four,
  number from 1, round_no 1 to 5, no year 0, the map id's form. The
  at-most-two rule is the generator's, not a check, so changing it (decision
  B) needs no migration.
- **`puzzle`**: a new kind, `all_eras_round`, and one new nullable column,
  `all_eras_day`; the round's number goes in the existing `round_no`. `era` is
  the map's own era, so scoring (`paceOf(row.era)`), the map and names files
  and the reveal work as they are. Foreign key (all_eras_day, round_no, era)
  to `all_eras_round` (number, round_no, era), so a puzzle's era is always its
  round's; unique index on (all_eras_day, round_no).
- **Checks**: `puzzle_kind_check` and `puzzle_round_no_check` are replaced by
  ones that also take the new kind (every existing row passes them, as with
  0004 and 0006). New: `puzzle_all_eras_shape_check` (an `all_eras_round`
  puzzle has all_eras_day and round_no 1 to 5, and no player, daily_number,
  era_day, round_day or set_id) and `puzzle_all_eras_day_check` (any other
  kind leaves all_eras_day empty).
- **Unchanged**: `result`, `day_round`, `daily`, `era_daily`, `random_set`.

**Why not a mode key in `day_round`.** `puzzle_day_round_fk` ties a five-map
round's puzzle era to its `day_round` row's era, so a mixed day's puzzles
would carry the mode key as their era, and scoring, the map files and the
reveal would each need the real era from elsewhere. And the previous
version's schedule reads `day_round` by era alone (`boundsOf`, `isComplete`,
`roundsOf`): rows of a mixed day filed under a real era would join that era's
schedule during the deploy, or after a rollback. A table of its own leaves
both untouched.

**The previous version** (during the deploy, and after a rollback) reads only
its own kinds: its stats and spread filter by kind, its schedules never read
the new table, so it ignores every new row. Given an All eras round's id it
refuses a guess (`bad_date`: the row names no day it knows), and its spread
answers `not_found`. `test/db/schema.db.test.ts` gets the usual check: migrate
a database at 0009, write as the previous version does, migrate, run its
statements again; and each new check refuses a bad row.

**Who may load a round's map and names, at every version.** An All eras
round's map and names must answer only its own player, for their next round
or one they have played, as a five-map round's do. The live code does not do
that for a kind it does not know: `mayView` in `site/src/server/rounds.ts`
checks only kind `day_round` and lets every other kind through, an unknown
one included, to anyone holding the id, with no player needed (`mapGet` and
`namesGet` in `site/src/server/api.ts`). So the code on `main` today, and any
version before PR 2, would serve an All eras round's map and names to anyone
holding its id, during a deploy or after a rollback, however long that lasts.
Hence:

- **PR 2**, before any API hands out an All eras id, makes `mayView` a list of
  the kinds it knows: `daily` and `random` (a set's rounds included) as now,
  `day_round` by its rule, and every other kind, `all_eras_round` among them,
  `not_found`. The guess refuses a kind it does not know the same way. PR 3
  then lets `all_eras_round` through by the next-or-played rule. So the
  version a deploy of PR 3 replaces, and every version from PR 2 on that a
  rollback can land on, refuses those ids; and a later new kind is refused
  until its own rule ships.
- **Rollbacks**: once PR 3 has been live, never roll back past PR 2: a version
  before it would serve those rounds' maps and names to anyone. PR 2 adds that
  line to the rollback steps of `docs/deploy.md`.

## 4. The All eras page

- **Address**: `/`, the home page, from the day it ships (section 5):
  `site/src/app/page.tsx` renders `<Round kind="daily" era="all" />`.
- **Switching**: "All eras" is the first entry of the era picker, with its
  Daily link and the line "Five maps a day, each from one era." A player
  switches with Change era, as now; on `/` the entry is marked as the current
  page.
- **Header**: the era line reads "All eras · Daily #12 · Map 3 of 5 ·
  Medieval (500–1491)": the map on screen names its era and years. On a phone
  "Map 3 of 5 · Medieval (500–1491)" takes the line of its own the progress
  has now, and the years give way on the narrowest phones, as they do now.
  The globe's label for land with no name follows the map's era.
- **Slider and box, per map**: each round brings its era and range (section
  9, PR 3), and every map starts with no year, the slider resting in the
  middle of its own era. On an Ancient map the box takes "200 BC" with the
  full keyboard; on the others, digits. A year outside the map's era gets the
  box's message ("Pick a year from 500 to 1491"), and the server checks it
  against the puzzle's own era already (`guess` in `rounds.ts`).
- **How to play** on `/` adds: "Each map says which era it is from. Guess a
  year in that era.", and on the first visit after the switch the line about
  Modern in section 5.
- **Play random** on `/` opens All eras' own random sets at `/random`
  (section 7). Until 16 December 2026 it opened Modern's
  (`/era/modern/random`).

## 5. The home page, and Modern's own address

Peter, 10 December 2026, answer C: "All eras is home". All eras becomes the
home page when it ships, so the Modern daily needs an address of its own.

- **`/`** plays All eras.
- **`/all`** has no page: it redirects permanently (308) to `/`
  (`redirects()` in `site/next.config.ts`). Recommended over a second copy of
  the page: one address per page keeps every share text and preview card on
  one og:url, and `/all` was only ever in this design, so nobody holds a link
  to it; the redirect costs a line and catches anyone who learnt it here.
- **Modern's daily moves to `/era/modern`**, matching the older eras'
  `/era/<era>` (`site/src/app/era/[era]/page.tsx`), rather than a new
  `/modern`: the route, its preview card and the proxy's era check exist
  already, and take Modern by going from `OLDER_ERAS` and `isOlderEra` to
  `ERAS` and `isEra` (in `isUnknownEra`, `site/src/proxy.ts`, too). Modern's
  random sets move with it, to `/era/modern/random`. `/random` redirects
  there temporarily (307), so it stays free for All eras' own random sets if
  they come (section 7), with no permanent redirect cached in browsers.
- **The paths**: `dailyPath("modern")` is `/era/modern`, `randomPath("modern")`
  is `/era/modern/random`, and `dailyPath("all")` is `/`. The
  `era === "modern" ? "" : dailyPath(era)` in `DayCard.tsx`, `Reveal.tsx` and
  `Stats.tsx` becomes `dailyPath(era)`.

**What assumes `/` is Modern, and what changes** (checked on `main` at
`84a7179`):

- **Share texts**: every daily now names itself and links to its own page.
  Modern's day reads `🌍 Modern · Dec 10, 2026 🌍` and ends with
  `https://globeyear.com/era/modern`; a Modern random set's,
  `🌍 Modern · Random set 🌍` with `/era/modern/random`. A Modern round's
  text ("Globeyear Modern #12") and Modern stats' ("Globeyear Modern stats")
  name it already, and now link `/era/modern`. Modern's texts left its name
  out as the home page's daily; with All eras at home that would make an old
  Modern text and a new All eras one look alike. All eras' text names itself
  too and links `https://globeyear.com` (section 6).
- **Stats sheet**: its headings named only the older eras ("Daily puzzle" for
  Modern). Every daily now names itself: "Modern daily", "All eras daily",
  "Your stats: Modern (1880–2025)".
- **Link preview cards** (`site/src/lib/page-metadata.ts`): `/` keeps the
  title "Globeyear" and its og:url, now for All eras; `/era/modern` gets
  "Globeyear, modern daily" and `/era/modern/random` "Globeyear, modern random
  year", in the older eras' pattern. The description ("Guess the year of a
  world map.") and the picture (`opengraph-image.tsx`: a globe with no map
  and no year) are true of every page and stay. `e2e/link-preview.spec.ts`
  checks the new pages. (Later, for Show HN: `/` got a title and a
  description of its own, Peter's words of 14 December 2026;
  `site/README.md`, "Link previews and icons".)
- **Sitemap, robots, canonical**: the site has none (no `sitemap.ts`,
  `robots.ts`, `public/` folder or `alternates`). og:url is its only address
  tag, and each page gives its own. Nothing to change.
- **Links to `/`** (the title, and "Play today's daily" or "Play today's
  puzzle" on not found, the error pages, Credits, Privacy and Account, and
  sign-in's return) stay `/`: the site's daily, now All eras. Their words stay
  true.
- **The era picker**: All eras first, then Modern, Ancient, Medieval and
  Early modern, each with Daily and Random.
- **Data with the modern era alone** (a data folder with no `eras/`, as in
  some tests and local setups): All eras needs two eras, so `/` gets
  `not_found` for it and plays the Modern daily in its place.
- **Tests**: 13 Playwright specs open `/` or `/random` today. Those that
  mean the Modern daily or its random sets move to `/era/modern` and
  `/era/modern/random`; those that only need a page (headers, the client's
  address, sign-in) stay on `/`. The frame specs frame `/`, now All eras.
- **Docs**: `site/README.md` and the design spec's section 17.

**What an old link opens.** A `globeyear.com` link shared before the switch
(every Modern day's, round's and stats' text) opens today's All eras day.
Nothing in the address says it meant Modern, so it cannot be sent there;
Change era is one tap away. `globeyear.com/random` opens Modern's random sets
(the redirect), and `/era/<era>` links are unchanged. If petergabor.com frames
`globeyear.com/`, its frame shows All eras from the switch; to keep Modern
there, its frame's address becomes `https://globeyear.com/era/modern`. That
is Peter's site and his change; this repository cannot see which address it
frames.

**What a Modern player sees the day it ships.**

- globeyear.com opens today's All eras day at map 1 of 5, with How to play
  open once, under a new seen key (`gy_seen_howto_all`), so everyone sees it
  once more: "Five maps a day, each from one era. Your Modern daily, with its
  streak, is under Change era, at globeyear.com/era/modern."
- Their Modern streak, stats and calendar are untouched at `/era/modern`:
  stats are kept per era on the server. A Modern day started before the
  switch resumes there.
- The Stats sheet on `/` shows All eras' own, starting from none.
- A tab left open on `/` from before the deploy keeps playing Modern (its
  page asks the API with no era, which stays Modern) until it is reloaded.
- A bookmark of globeyear.com opens All eras.

## 6. Stats, streak, share and spread

- **Stats and streak of its own**, apart from Modern's and each era's: All
  eras is a daily of its own, as each era's is, and its days mix four eras'
  curves, so one average over both would mean little. `GET
  /api/stats?era=all` counts only `all_eras_round` days, by the rules of a
  five-map day: a day counts once all five are played, and the streak needs
  all five on the day's own date (Peter, 4 December 2026, answer A: "Needs
  all five"). A Medieval map played here does not count in the Medieval
  stats.
- **Day card**: as on a five-map day (the total out of 500, the average, the
  five scores in the player's own order, the countdown, streak, milestone,
  spread, Share and Play random), with each column labelled by its map's era
  in place of "Map 1": "Ancient", "Medieval", "Early modern" (on two lines at
  320 px), "Modern". A screen reader hears "Map 1, Medieval: 84".
- **Share text**: Peter's look of 10 December 2026, with "All eras" before the
  date, an era mark before each square, and the home page's address:

  ```
  🌍 All eras · Dec 10, 2026 🌍
  🔥 5 | Avg. Score: 78
  🏺🟩 🏰🟨 🏰🟧 ⛵🟩 🏢🟥 = 372

  https://globeyear.com
  #globeyear
  ```

  - The marks: 🏺 Ancient, 🏰 Medieval, ⛵ Early modern, 🏢 Modern. Each is
    drawn as an emoji by default (Unicode's Emoji_Presentation), so no
    platform shows a plain symbol; 🏛 and 🏙 fail that test. Peter can swap
    any of them in review.
  - Squares and marks go in the day's common order, so friends' texts line up
    map by map. The streak and the average are All eras' own. An era is no
    spoiler: the page names it before the guess.
- **Spread** ("how everyone did"): the day's, as on a five-map day: over the
  players who finished it, each with their day score; under 5 counted, the
  count only; at most 3 players per address, counted at each player's first
  round of the day under the subject `all:<day>` (`spreadSubject`), the key
  copied to their other four. `getSpread` gets a branch for the new kind that
  groups by `all_eras_day`, with no era filter.

## 7. Random sets

Peter, 10 December 2026, answer D: "Later, if players ask". Asked for on
16 December 2026, after his first TestFlight game: "if you do the 5 non era
specific it won't choose a random of the eras and default to modern. Fix
this". Built as planned here:

- **The set**: a `random_set` whose era is "all" (its check widened in
  migration 0012). Its five rounds are drawn by `allErasDay` with no days
  around and no era dailies, so a set keeps a day's rules inside itself: at
  most two maps of one era, no map twice, the eras' gaps. Each round is a
  `random` puzzle of its own map's era.
- **The page**: `/random` (the 307 to `/era/modern/random` is gone), and
  `randomPath("all")`. Play random on `/` goes there; the era picker's All
  eras row has Daily and Random. Each round names its era and range, as on
  the All eras daily: the era line reads "All eras · Random set · Map 3 of 5
  · Medieval (500–1491)". The set card labels each map with its era, and its
  share text marks each square with its era and links `/random`.
- **The guess**: the set check reads the set's own era, "all", not the map's.
  A newer All eras set replaces the open one; an era's set does not, nor the
  other way round.
- **Stats**: a set counts under its own era only. All eras' Stats sheet gets
  its random line ("Random sets: 2 played, average 71"); an era's random line
  never counts an All eras set's rounds.
- **The API**: `GET /api/random/set?era=all` and `POST /api/random/set` with
  `{"era":"all"}`, not_found while the data holds fewer than two eras (the
  page then plays Modern's random rounds, as the daily falls back).
  `POST /api/random` (a single round) takes no "all".
- **The iPhone app** shows `/random` as a screen of its own.

## 8. Edge cases

- **An era the data does not hold**: the day is drawn from the held eras, the
  cap rising to what five maps need (three with two eras). With the modern
  era alone, `GET /api/day?era=all` answers `not_found` and `/` plays the
  Modern daily instead (section 5). A stored round of an era a later release
  drops is `puzzle_retired`, as a round whose map is gone is now, and that
  day cannot be finished. No release has dropped an era.
- **A data release renaming maps**: a stored round keeps its id; `spanFor`
  follows the release's aliases to play it and, in the draw, to count it as
  shown (rules 2 to 4). R and the gap follow each era's current count.
- **BC years** (`site/src/game/years.ts`): only Ancient maps have them. The
  slider skips year 0 (`toSlider`) on that map's range only, year 0 is never
  stored (the table's check) nor taken (`parseYear`), and the distance across
  1 BC and AD 1 counts no year 0 (`distance`). Going from an Ancient map to a
  Modern one resets the slider, the box and its keyboard to the new era. The
  day card and the share text hold no years.
- **Time zones and day numbers**: as every daily. The day is the player's
  local date, taken within a day of the server's UTC date; a day started
  before midnight can be finished after it and counts for its own date. A
  player at UTC+14 may draw tomorrow first; the rules hold both ways
  (section 2).
- **The per-player order**: `dayOrder` takes "all" in place of an era, so its
  HMAC's message differs from each era's and a player's All eras order is not
  their Modern order. The order rule, the next round's id sent only with the
  guess before it, and map and names only for a player's next or played round
  (`mayView`) all apply to the new kind. A browser that blocks cookies cannot
  load the maps, as on the other five-map dailies.
- **The API's default era** stays Modern: a request that names no era (an old
  tab, `curl`, the deploy checks in `docs/deploy.md`) gets Modern, as now.
  Only the page at `/` changes what it asks for.
- **Rate limits**: one more daily, so at most 25 guesses a day over the five,
  well inside a player's 30 a minute.

## 9. Pull requests, in order

Each can merge and deploy on its own; nothing a player sees changes until
PR 4, and All eras appears only with PR 5.

1. **The draw** (M, about 850 lines with tests): a pure module,
   `site/src/server/all-eras-day.ts`: the era order drawn once, the slots
   (`slotsFor`), rules 1 to 4 with the gap across era joins, the step-down,
   and `historyDays`. Tests: the cap; every order about equally likely; an
   era with one open map still coming twice on 40% of days; five different
   maps when the data has them (two eras of 1 and 4 maps); each rule; R per
   count and the history from the largest R (64 at 160 places); history on
   both sides; a renamed or missing place passed over; never throws for 1 to
   4 eras of 0 to 12 places; seeded runs repeat; a day in under a
   millisecond. Live after it: nothing.
2. **Storage and access** (M, about 550): migration `0010_all-eras-daily`,
   `schema.ts`, `ensureAllErasDay` and its lock, reading `historyDays` of
   history each side; `mayView` and the guess as lists of the kinds they
   know, every other kind `not_found`; the rollback line in
   `docs/deploy.md`. Tests: the previous version's statements after 0010;
   each new check; two requests at once write one day; the eras' own days
   stored first; an alias counts as shown; an era the data lacks; an All
   eras round's map, names and guess refused to everyone, the other kinds as
   before. Live after it: the new table, empty, and every kind the code does
   not know refused.
3. **Server** (L, about 900): `GET /api/day?era=all` with each round's era
   and range in `DayRound`, the order rule, `mayView` letting
   `all_eras_round` through by the next-or-played rule, the guess's day check
   (`dayOf`), `GET /api/stats?era=all`, the spread's branch, `dayOrder` with
   "all", the API section of `site/README.md`. Tests: a whole day through the
   API; two players in their own orders; a guess out of order refused; map
   and names refused to others; stats and spread over finished days only; the
   Modern daily's stats and spread untouched by an All eras day. Live after
   it: the API answers; no page links to it.
4. **Modern's own address** (M, about 350 with tests): `/era/modern` and
   `/era/modern/random` (the era routes and the proxy take every era), the
   307 from `/random`, `dailyPath` and `randomPath`, every share text and the
   Stats sheet naming Modern and linking its page, the preview cards, the
   specs that open `/random`. `/` still plays Modern. Live after it: Modern at
   both `/` and `/era/modern`, its share texts linking `/era/modern`. Safe on
   its own, at any time before PR 5.
5. **All eras at home** (L, about 1,000): `/` plays All eras and `/all`
   redirects to it; the round over five eras (range, slider, box and header
   per map), the day card's era labels, the share text, the Stats sheet, How
   to play with its new key and the Modern line, the era picker with All eras
   first, Play random, the fallback to Modern with one era. The Playwright
   specs that open `/` for Modern move to `/era/modern`; new ones at 375 by
   667 and 1280 by 800, and the header and day card at 320 px: a whole day
   with an Ancient and a Modern map, a reload after map 2, Share's exact
   text, How to play's first visit. Then `site/README.md` and section 17 of
   the design spec. Live after it: All eras is the home page. Peter can hold
   this merge until the day he wants it out.

All eras random sets came later, on 16 December 2026 (section 7).

## 10. Decisions for Peter

**Peter's answers, 10 December 2026**, by the choices put to him:

- A: "All eras", the name. Its address follows C: `/`, not `/all`.
- B: "At most two", his default, kept.
- C: "All eras is home": All eras becomes the home page when it ships, and
  Modern moves to `/era/modern` (section 5).
- D: "Later, if players ask" (section 7).

The options as they were put to him:

**A. The mode's name** (the picker, the header, the share text, the address)

1. (Recommended) "All eras", at `/all`. Gets a plain name that matches
   "Change era"; costs nothing to explain.
2. "Mixed eras". Gets the mix said outright; costs a name that can read as
   harder than it is.
3. "Time travel". Gets a playful name; costs saying nothing of the rule,
   which How to play must then carry.

**B. Maps from one era in a day**

1. (Recommended) At most two, Peter's default. Gets three or four eras every
   day, at random; costs 60% of days missing one era.
2. One from each era, and a fifth from any. Gets all four every day; costs
   the surprise: only the doubled era is random.
3. No limit. Gets each map's era fully at random; costs lopsided days: 41%
   have three or more maps of one era, and one day in 256 is all one era.

**C. The home page**

1. (Recommended) Not now: Modern stays the home page; look again after a
   month of play counts. Gets the choice made on numbers; costs nothing now.
2. All eras becomes the home page when it ships. Gets every visitor into the
   new mode; costs Modern players' habit, links to globeyear.com opening
   another game, and a new address for Modern.
3. The home page offers both. Gets both in view; costs a tap before every
   game and a new home page.

**D. Random sets for All eras**

1. (Recommended) Later, if players ask. Gets the daily out a pull request
   sooner; costs no practice at the mix meanwhile (each era's sets stay).
2. Yes, in this build. Gets practice at `/all/random`; costs one more pull
   request and a migration.

## Sources

- Release v0.5.0, `globeyear-data-v0.5.0.tgz` (SHA-256 checked against the
  release notes): `index.json` and `eras/*/index.json`, for the counts of
  places, https://github.com/gaborpw/globeyear/releases/tag/v0.5.0
- `site/src/server/five-map-schedule.ts`, `day-schedule.ts`, `rounds.ts`,
  `random-set.ts`, `set-pick.ts`, `stats.ts`, `spread.ts`,
  `spread-count.ts`, `day-order.ts`, `api.ts`, `env.ts`, `db/schema.ts` and
  `drizzle/0004_five-map-daily.sql`, on `main` at `84a7179`.
- `site/src/game/eras.ts`, `score.ts`, `years.ts`, `share.ts`, `day.ts`;
  `site/src/components/Round.tsx`, `DayCard.tsx`, `Reveal.tsx`, `Stats.tsx`,
  `SetCard.tsx`, `HowToPlay.tsx`, `Eras.tsx`, `YearPicker.tsx`;
  `site/src/app/` (every page, `layout.tsx`, `opengraph-image.tsx`, and
  `api/day`); `site/src/lib/page-metadata.ts`; `site/src/proxy.ts`;
  `site/next.config.ts`; `site/e2e/` (the specs that open `/`).
- `docs/five-map-daily.md` (Peter's answers of 4 and 5 December 2026, the
  share look of 10 December 2026, the modern gap of 8).
- Unicode's Emoji_Presentation property, read through Node 24's regular
  expressions (Unicode 17.0), for the era marks.
