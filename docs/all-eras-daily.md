# The All eras daily: a design

Status: design, 10 December 2026. Nothing is built. Peter's decision, the same
day, in his words: "all eras so they stay within their era for a guess so its
not too hard but it can be modern or ancient or the other ones we have". So a
new daily sits beside the four there are: five maps a day, each from one of
the four eras, and each guessed inside its own era. The Modern daily and the
three era dailies stay exactly as they are (`docs/five-map-daily.md`).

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
- It has its own page, stats, streak, share text and spread (sections 4
  and 5). The era picker gains one entry; nothing else on the other dailies
  changes.
- At most two maps from one era is Peter's default (10 December 2026), so a
  day is never all Ancient. It is adjustable: decision B, section 9.

## 2. Drawing a day

Each day is drawn once, on its first request, with the server's secure random
numbers, and stored (section 3); everyone then plays the stored rows. It is
never computed from the date: a seed in the code would let anyone work out the
days ahead, which the stored schedules exist to prevent.

**The eras.** The day's five eras, in its common order (rounds 1 to 5), are
one of the orders of the held eras in which no era comes more than twice, all
equally likely. With four eras that is 600 orders. Every day has three or four
eras, and one of them twice at least; 40% of days have all four; a given era
is missing on 15% of days; each era has 1.25 maps a day on average.

**The maps.** Each round's map is drawn evenly from its era's places
(`placesOf` in `site/src/server/five-map-schedule.ts`: an older era's spans in
time order, the modern era's map ids in time order), keeping these rules, in
order of importance:

1. **No map twice in a day.**
2. **No map again within R days** of its last showing on All eras, R = 4 ×
   `repeatWindow(places)`: 40 days for modern, 44 for early modern, 60 for
   medieval and ancient. An era has about a quarter as many maps a day here as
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

**Step-down, never throwing.** As the other generators do: each try draws the
eras and then the maps, up to 2,000 tries a level, then a level asks for less.
First rule 4 keeps only "not the same map", then it goes; then rule 3 against
the days around, then rule 3 inside the day, then R down to 0, leaving rule 1
alone, which always succeeds when the held eras have five different maps
between them. Only a test catalogue with fewer repeats a map. So it never
throws for a catalogue with maps, as PR 23 requires of every schedule. In the
simulation no day stepped down at all (every one kept all four rules on its
first or second try), and a day took under 0.1 ms.

**Stored, under a lock.** `ensureAllErasDay(n)`, beside `ensureDaySchedule`:

1. If day n's five rounds are stored, it is done (most calls).
2. It makes sure each held era's own five-map day n is stored
   (`ensureDaySchedule`), before taking its own lock, so no lock is ever held
   while another is waited for. If that fails for an era, rule 4 is passed
   over for that era; it never stops All eras.
3. In one read-committed transaction it takes
   `pg_advisory_xact_lock(hashtextextended('all-eras-schedule', 0))`, checks
   again, reads the stored All eras days n - 60 to n + 60 and the eras' own
   days n, draws, and writes the five rows in one insert.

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
answers `not_found`. It would serve that round's map and names to anyone
holding the id (its `mayView` knows only `day_round`); only the new version's
players have such ids, and only for the minutes of the switch.
`test/db/schema.db.test.ts` gets the usual check: migrate a database at 0009,
write as the previous version does, migrate, run its statements again; and
each new check refuses a bad row.

## 4. Page and address

- **Address**: `/all`, a page of its own (`site/src/app/all/page.tsx`,
  `<Round kind="daily" era="all" />`). The Modern daily stays the home page
  and the era dailies stay at `/era/<era>`. If Peter names the mode otherwise
  (decision A), the address follows the name.
- **Switching**: "All eras" is the first entry of the era picker, with its
  Daily link (and Random, if decision D adds it) and the line "Five maps a
  day, each from one era." A player switches with Change era, as now; on
  `/all` the entry is marked as the current page. It is offered only when the
  data holds at least two eras, as the picker itself is.
- **Header**: the era line reads "All eras · Daily #12 · Map 3 of 5 ·
  Medieval (500–1491)": the map on screen names its era and years. On a phone
  "Map 3 of 5 · Medieval (500–1491)" takes the line of its own the progress
  has now, and the years give way on the narrowest phones, as they do now.
  The globe's label for land with no name follows the map's era.
- **Slider and box, per map**: each round brings its era and range (section
  8, PR 3), and every map starts with no year, the slider resting in the
  middle of its own era. On an Ancient map the box takes "200 BC" with the
  full keyboard; on the others, digits. A year outside the map's era gets the
  box's message ("Pick a year from 500 to 1491"), and the server checks it
  against the puzzle's own era already (`guess` in `rounds.ts`).
- **How to play** on `/all` adds: "Each map says which era it is from. Guess a
  year in that era."
- **Play random** on `/all` opens `/random`, the modern era's, until decision
  D says otherwise.

## 5. Stats, streak, share and spread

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
  date, an era mark before each square, and the page's address:

  ```
  🌍 All eras · Dec 10, 2026 🌍
  🔥 5 | Avg. Score: 78
  🏺🟩 🏰🟨 🏰🟧 ⛵🟩 🏢🟥 = 372

  https://globeyear.com/all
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

## 6. Random sets

Peter's to decide (decision D). The recommendation is not in the first build:
the daily is the request, and each era keeps its random sets meanwhile. What
it would take: a set whose era is "all" (`random_set`'s era check widened in
a migration of its own), five rounds drawn by a day's rules, and the guess's
set check reading the set's own era, since it asks `latestSet(player,
row.era)` today, which would be the map's era. One pull request after the
page (section 8, PR 5).

## 7. Edge cases

- **An era the data does not hold**: the day is drawn from the held eras, the
  cap rising to what five maps need (three with two eras). With the modern
  era alone, `GET /api/day?era=all` answers `not_found` and the picker has no
  entry: it would be the Modern daily under another name. A stored round of
  an era a later release drops is `puzzle_retired`, as a round whose map is
  gone is now, and that day cannot be finished. No release has dropped an
  era.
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
- **Rate limits**: one more daily, so at most 25 guesses a day over the five,
  well inside a player's 30 a minute.

## 8. Pull requests, in order

Each can merge and deploy on its own; nothing is visible until PR 4.

1. **The draw** (S, about 350 lines with tests): a pure module,
   `site/src/server/all-eras-day.ts`: the era orders and their cap, rules 1 to
   4 with the gap across era joins, the step-down. Tests: the cap; every order
   equally likely over 60,000 days; each rule; R per count; history on both
   sides; a renamed or missing place passed over; never throws for 1 to 4
   eras of 0 to 12 places; seeded runs repeat; 20,000 days in under 2
   seconds. Live after it: nothing.
2. **Storage** (M, about 450): migration `0010_all-eras-daily`, `schema.ts`,
   `ensureAllErasDay` and its lock. Tests: the previous version's statements
   after 0010; each new check; two requests at once write one day; the eras'
   own days stored first; an alias counts as shown; an era the data lacks.
   Live after it: the new table, empty.
3. **Server** (L, about 900): `GET /api/day?era=all` with each round's era
   and range in `DayRound`, the order rule, `mayView`, the guess's day check
   (`dayOf`), `GET /api/stats?era=all`, the spread's branch, `dayOrder` with
   "all", the API section of `site/README.md`. Tests: a whole day through the
   API; two players in their own orders; a guess out of order refused; map
   and names refused to others; stats and spread over finished days only; the
   Modern daily's stats and spread untouched by an All eras day. Live after
   it: the API answers; no page links to it.
4. **Page** (L, about 800): `/all`, the round over five eras (range, slider,
   box and header per map), the day card's era labels, the share text, the
   Stats sheet, How to play, the era picker's entry, Play random. Playwright
   at 375 by 667 and 1280 by 800, the header and day card at 320 px: a whole
   day with an Ancient and a Modern map, a reload after map 2, Share's exact
   text. Section 17 of the design spec gets an item for the mode and Peter's
   answers. Live after it: All eras, in the picker. Peter can hold this merge
   until the day he wants it out.
5. **Random sets** (M, about 450; only if decision D says so): migration
   0011, the set's draw, `/all/random`, its share text.

## 9. Decisions for Peter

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
2. Yes, in this build (PR 5). Gets practice at `/all/random`; costs one more
   pull request and a migration.

## Sources

- Release v0.5.0, `globeyear-data-v0.5.0.tgz` (SHA-256 checked against the
  release notes): `index.json` and `eras/*/index.json`, for the counts of
  places, https://github.com/gaborpw/globeyear/releases/tag/v0.5.0
- `site/src/server/five-map-schedule.ts`, `day-schedule.ts`, `rounds.ts`,
  `random-set.ts`, `set-pick.ts`, `stats.ts`, `spread.ts`,
  `spread-count.ts`, `day-order.ts`, `api.ts`, `env.ts`, `db/schema.ts` and
  `drizzle/0004_five-map-daily.sql`, on `main` at `84a7179`.
- `site/src/game/eras.ts`, `score.ts`, `years.ts`, `share.ts`, `day.ts`;
  `site/src/components/Round.tsx`, `DayCard.tsx`, `Eras.tsx`,
  `YearPicker.tsx`; `site/src/app/` (the pages and `api/day`).
- `docs/five-map-daily.md` (Peter's answers of 4 and 5 December 2026, the
  share look of 10 December 2026, the modern gap of 8).
- Unicode's Emoji_Presentation property, read through Node 24's regular
  expressions (Unicode 17.0), for the era marks.
