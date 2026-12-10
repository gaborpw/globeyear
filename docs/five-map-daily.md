# The five-map daily: a plan

Status: plan, 4 December 2026; Peter answered every decision the same
day (section 8). Nothing is built. His decision,
in his words: "for the daily stuff, it should be a 5 set daily thing so not
just 1 map year but 5 and then it tracks your score acorss the 5 and then
gives ytou the rating after of each and the average." His pick on where the
five come from: "Five from the picked era". Each era keeps its own daily,
now five maps. Random rounds become sets of five too (his answer C2,
section 5, "Random sets").

The numbers in section 2 come from the v0.2.0 release index (SHA-256
`b3a29198…5d5`, checked) and a scratch simulation of the rules below over
5,000 days per era.

## 1. Format

- A day is five maps of one era, the same five for everyone, each player
  playing them in an order of their own ("Order per player" below): their
  map 1, then 2, up to 5.
- Each guess is scored as today: the same curve and pace per era
  (`src/game/score.ts`), out of 100, one guess per map.
- After each guess the reveal shows that map's score, how far off, the
  span and the clues, then "Next map (2 of 5)".
- After the fifth: each of the five scores, their total out of 500, and
  their average. The average, rounded to a whole number, is the day's
  score: it is what the stats, the streak and the spread use. The total
  is only shown, on the day card and in the share text (Peter,
  5 December 2026: "5 guesses that then shows your total score and
  average").
- The day's number stays as it is ("Daily #12"), counted from
  `DAILY_EPOCH`, one number per day for all five maps.

### Order per player (Peter, 5 December 2026)

Peter chose "Shuffle per player", with its cost stated: two friends'
"map 3" are no longer the same map.

- **Same maps, own order.** The day's five maps are the shared `day_round`
  rows, rounds 1 to 5 (the day's common order), as before. Each player
  plays them in an order of their own: a permutation of 1 to 5 from
  HMAC-SHA256 of the era, the day number and the player's id, under a key
  derived from `PLAYER_COOKIE_SECRET` with its own label ("globeyear
  day-order key"), so it never equals a cookie signature or a spread key
  (`src/server/day-order.ts`). The first 8 bytes modulo 120 pick one of
  the 120 orders. It is the same all day, a reload never shuffles it, and
  nothing new is stored.
- **Order rule.** A guess on a round is refused (`bad_request`) until
  every round before it in this player's order has their result. The
  API's `round` is always the place in the player's order ("Map 3 of 5"),
  never the day's round number; the next round's id still leaves the
  server only with the answer to the guess before it.
- **Players part-way through a day** when this shipped (they played the
  day's rounds 1, 2, ... in that order), or whose order changes later (a
  new secret, results moved to an account at sign-in): the rounds they
  have played stay played and first, in the order they played them, and
  the rest follow in their permutation, so `next` is the first unplayed
  round of it.
- **Share text**: its rows go in the day's common order, so row 3 is the
  same map in everyone's text. `GET /api/day` and the fifth guess's
  answer give `common` once the day is finished (the player's map numbers
  in that order), never before.
- **Day card**: the player's own order, Map 1 to 5 as they played them.
- **Spread**: unchanged (day scores, the same five maps). The cap of 3 per
  address is counted at each player's first round of the day, whichever
  of the day's rounds it is, as players of the day.
- **Stats** and random sets: unchanged (stats are per day; a set is one
  player's already).
- **A round's map and names are its player's only.** Each new player's
  first map is a different one of the five, so the ids of new players
  (or ids passed around) would give every map of the day before a guess.
  So `GET /api/puzzle/{id}/map` and `/names` of a round of a five-map day
  answer only the cookie's existing player, and only for their next round
  or one they have played; anyone else, a request with no cookie
  included, gets `not_found`, as for an unknown id (no player is made).
  One-map dailies, random rounds and random sets keep their old rule.
  Every answer stays `private, no-store`, so no cache serves one player's
  round to another.
- **What we accept:** someone with five throwaway cookies can still see
  five first maps before playing. That costs about what playing through
  on one throwaway cookie to peek always did, and no prize or ranking
  rides on it.
- **A browser that blocks cookies** has no player when it asks for a map,
  so it cannot load a five-map day's maps (`not_found`). Before, it could
  play map 1 of the day and no more. One-map dailies and random play
  still work without cookies.

## 2. Schedule per era

One schedule per era, in a new table, `day_round` (section 3). It is a run
of cycles, as now: a cycle is every map of the era once, in a random order.
The cycle is cut into days of five, so a day may span the join of two
cycles. Rules for each map placed, in order of importance:

1. **No map twice in a day.**
2. **No map again within R days**, R = `max(1, floor(maps / 10))`: half
   the average return time. Across cycle joins too.
3. **Older eras (decision C):** the five maps of a day are each at least 5
   places apart in the era's list of spans, and each at least 5 places from
   every map of the day before.
4. **Modern:** the same 5-place gap inside a day, and since 9 December 2026
   a gap against the day before as well (Peter, "yes add the gap", after
   1979/1980 and 1967/1966 fell on back-to-back days). Modern maps one or
   two places apart differ by one change, and 34 of the 46 are one-year
   spans. With 46 maps a full 5-place gap across days does not fit, so the
   generator steps down (5, 4, 3, 2, then 1, then no cross-day rule):
   in the tests and in 400 simulated cycles back-to-back days always ended
   at least 2 places apart, usually 3 (without the rule, 1). That is the
   usual result, not a guarantee: if every try at 2 or more failed, a
   neighbouring map could still follow on the next day. Days already
   stored keep the order they were written with; the rule applies from the
   next cycle the schedule writes.

   **Since 10 December 2026 the modern gap is 8 places** (Peter: "Do 8
   apart and can you update today's so it has the 1880 ones as well"),
   inside a day and against the day before (`MODERN_DAY_GAP` in
   `site/src/server/day-schedule.ts`); the older eras keep 5. With 1880 to
   1944 in (data release v0.4.0) the modern era has 105 places, one a year
   from 1880 to 1982 (93 places) and spans of several years after, and
   Daily #8 showed five maps close in years. A simulation of the generator
   on the v0.4.0 spans, a day's first year to its last: at 5 places, a
   median of 87 years and 11% of days under 60 years; at 8, a median of
   91.5 years and 4% under 60, every day's five at least 8 places apart.
   Against the day before the generator asks for 8 and steps down a cycle
   at a time to what a cycle can keep: on these spans 6 or 7, and 5 in
   about one cycle in 60; no simulated cycle went under the old 5, though
   the step-down could go lower if every try failed. A cycle takes about a
   tenth of a second (the levels it steps down through). Random sets of
   the modern era keep 8 too ("Random sets" below). A smaller catalogue
   steps both gaps down as before and never stops; 46 modern maps keep 5
   or more inside a day but only 1 or 2 against the day before.

Why R is half the average and not more: with R near `maps / 5` the order
freezes. For 46 maps and R = 8, the last eight days cover 40 maps, so only
6 can come tomorrow, and a player keeping notes would know tomorrow's five.
At R = 4 up to 26 stay open.

Built as `spacedCycle` is now: shuffle, then one mending pass, retried up
to 2,000 times, stepping down when a cycle cannot be found (first rule 3
across days, then the gap, then R). The last step, with five maps or
more, is a shuffle that keeps only rule 1: no map twice in a day, across a
cycle join too (a cycle that ends with F and a next one that starts with F
would otherwise put F twice in one day). That always succeeds by mending:
at most four maps of the day are taken, so a fifth is always free. It
**never throws** for the data's shape, as PR 23 requires, so the schedule
extends forever: whole cycles are appended as days are asked for. Only
with fewer than five maps (test catalogues only) does a day repeat maps,
through a plain shuffle. The first cycle also
avoids the maps of the last R single-map days, read from `daily` and
`era_daily`. Each cycle took 0.3 to 3.2 ms in the simulation.

### How often a map comes back

Days between two showings of the same map (5,000 simulated days per row):

| Era | Maps | Average | Never under | Longest |
|---|---|---|---|---|
| Modern | 46 | 9.2 | 4 | 19 |
| Modern, from 1880 | 80 | 16 | 8 | 31 |
| Early modern | 116 | 23.2 | 11 | 46 |
| Medieval | 151 | 30.2 | 15 | 60 |
| Ancient | 151 | 30.2 | 15 | 60 |

- Recounted from v0.2.0: modern 46 maps (1945 to 2025, no aliases);
  ancient 151 (1000 BC to AD 499), medieval 151, early modern 116.
- Today, one map a day, the averages are 46, 151, 151 and 116 days. Five a
  day makes every map come back five times as often.
- **Modern is the weak spot.** 34 of its 46 maps are one-year spans: a
  player who remembers a map from 9 days ago knows the exact year. The
  1880 to 1944 maps (`docs/1880-1944-plan.md`: 34 maps) take modern to 80
  and the average to 16 days. They join at the next cycle after the release
  that carries them, R moves from 4 to 8 on its own, and the 5-place gap
  across days (rule 3) becomes possible for modern too. Section 8, D.
- A note keeper can always tell the last maps of a cycle. That is true
  today; it now happens every 9 to 30 days instead of every 46 to 151.

## 3. Stored data

All additive, in one migration, `0004_five-map-daily` (`0003` went to the
sign-in work's `random-owner-set-null`):

- **New table `day_round`**: era (all four), number, round_no (1 to 5),
  map_id, year, view_lon, view_lat; key (era, number, round_no); the same
  checks as `era_daily` (map id form, no year 0, number from 1).
- **`puzzle`, two new nullable columns**: `round_day` and `round_no`
  (nullable for the other kinds only; the check below makes both required
  on a `day_round` puzzle). A
  new kind, `day_round`, names its day and round there, never in
  `daily_number` or `era_day`, so the one-a-day indexes and the previous
  version's statements are untouched. Foreign key
  (era, round_day, round_no) to `day_round`; unique index on it.
- **Checks**: `puzzle_kind_check` is replaced by one that also takes
  `day_round` (every existing row passes it, as `0002` did for its rule); a
  new check that a `day_round` puzzle has `round_day` and `round_no` not
  null (a null in either would let the composite foreign key pass with no
  `day_round` row behind it), no player, no daily_number, no era_day, and
  round_no 1 to 5; and that other kinds leave both new columns empty.
- **`result` is unchanged**: one row per player per round, as now.
- **The switch**: `FIVE_MAP_FROM` (YYYY-MM-DD), a new variable, checked at
  start as `DAILY_EPOCH` is. Unset, every day is one map, as today. Set,
  each era's days from that date are five-map days. Code ships dark; the
  switch is a variable change on Railway, a day or two ahead, so it
  happens at each player's own midnight.

Rules:

- **A day counts as played** when all five rounds have a result. A
  one-map day (before the switch) counts when its one result is stored.
  The rule is the same in both formats, so a rollback past the switch date
  (old code making one-map dailies again) breaks nothing: a day with five
  results counts as five, else its single result, if any.
- **A half-played day resumes.** `GET /api/day` answers the rounds played
  with their results, and the next round. A reload, or a visit later that
  day on the same browser, opens on the next unplayed map.
- **A day belongs to the date it was started.** The page keeps that date
  for all five rounds, and the day can be finished after the player's
  midnight for as long as the server still takes the date (one day either
  side of its UTC date), as a single daily can now. Finished then, it
  counts for that date and its day number: in the streak, the calendar
  and the spread. A reload after midnight asks for the new date, so a day
  left open is finished only from a page still holding its date.
- **Unfinished day and the streak** (Peter, A1): the streak needs all five
  on the day's own date (finished late as above still counts). A day never
  finished is not played. Alternatives in section 8, A.
- **The next round's id is sent only once the previous guess is stored**,
  and a guess on a round is refused (`bad_request`) until every round
  before it in the player's own order ("Order per player") has a result.
  With all five ids at once a player could fetch the five maps first and
  sort them in time by their borders. With an order per player, a round's
  map and names also answer only its own player ("Order per player").
  Someone with five throwaway cookies can still see five first maps, at
  about the cost of peeking by playing through on one, which was always
  possible; no prize or ranking rides on it.
- **The previous version during the deploy** (and after a rollback): it
  reads and writes only kinds `daily` and `random`, so it ignores
  `day_round` rows. Its stats, spread and schedule see nothing new.
  `test/db/schema.db.test.ts` gets the same check `0002` has: migrate a
  database at `0002`, write as the previous version does, migrate, run its
  statements again.
- **An old tab against the new server**: `GET /api/daily` on a five-map
  day answers the player's current round as a one-map puzzle. Its guess is
  stored as that round; a reload moves to the new page and the next map.
  The old reveal asks for the spread of a round and gets `not_found`,
  which it already shows as nothing.

## 4. Live data

- **One-map dailies already played stay as they are.** Their `daily`,
  `era_daily`, `puzzle` and `result` rows are never changed. The
  one-map code stays for days before the switch; it can be removed in a
  later pull request, once no request can ask for a day before it (two
  days after). The tables stay.
- **The modern days stored ahead were drawn again, once** (Peter, 10
  December 2026: "get rid of the future set dates, tomorrow should have
  the new years added to the modern potential years played"). They had
  been drawn from 1945 to 2025 only; data release v0.4.0 added 1880 to
  1944. Migration `0008_redraw-modern-days` deletes every modern day
  after the last one anyone opened (the last with a puzzle row, a
  five-map round or a one-map daily; a result always has one), from
  `day_round` and from `daily`, and the schedule draws them again from
  the current catalogue, with rule 4's gap across days. The rule goes by
  what players opened, not by the clock, since a player at UTC+14 is a
  day ahead. Days opened, and every day before them, stay as they were;
  the older eras' days are not touched. It was the first exception to
  stored days never changing.
- **The modern days from day 8 were drawn again, once more, the same day,
  played or not** (Peter, 10 December 2026: "Do 8 apart and can you update
  today's so it has the 1880 ones as well"; told it deletes today's
  plays, his included, "Redraw today too"). Day 8 (10 December 2026,
  "Daily #8") was one of the days 0008 kept, up to the last one opened
  when it ran, so it kept its 1945 to 2025 maps, and the days after it
  were drawn at the old gap of 5. Migration
  `0009_redraw-modern-days-8-apart` deletes every modern day from day 8
  on, from `day_round`, with their rounds' puzzles and those puzzles'
  results (today's plays and any of day 9 are wiped, as Peter chose), and
  the one-map `daily` rows from day 8 on that nobody played; the schedule
  draws them again from the whole 1880 to 2025 catalogue at 8 places
  apart. Its guard goes by the database's clock: from 12:00 UTC on
  11 December 2026, when day 8 is over everywhere, it deletes no played
  day and keeps 0008's rule (only the days after the last one opened).
  Days 1 to 7 and the older eras' days are never touched. A tab left open
  on a deleted round asks for the day again on its next guess or map,
  which then opens as unplayed; nothing of a day is kept in the browser.
  Between the migration's commit and the new version taking the traffic
  the previous version still serves, and draws a deleted day again if one
  is asked for. So the migration ships in a pull request of its own,
  merged once the gap of 8 is live: the previous version then already
  draws at 8.
- **Numbering**: day numbers do not change, so "Daily #N" carries on and
  every old result keeps its number and date.
- **Stats** (Peter, B1): an old one-map day is a
  played day whose score is its one score.
  - Played: days played, both kinds.
  - Average, best score, buckets: over day scores, both kinds.
  - Streaks: over days played, each on its own date (section 3), so a
    streak runs across the switch.
  - Calendar: each day's score; its label says "average 74 of 5 maps"
    for a five-map day and "86, off by 6 years" for a one-map day.
  - Milestones: from the streaks, unchanged. A milestone is reached on
    the guess that finishes the day.
  - `GET /api/stats` keeps its shape and adds `maps: 1 | 5` to each day;
    a five-map day's `distance` is the mean of its five, rounded, so an
    old tab still draws it.
  - Random: counted in finished sets (section 5, "Random sets").

## 5. How it meets the rest

- **Map-id aliases (PR 35) first.** The five-map schedule reads stored
  days (rules 2 and 3 look back) and plays stored rounds, both through
  `spanFor`, which PR 35 makes follow a release's aliases. So a renamed
  map still counts as shown, and an old round still plays. Building on it
  saves writing that twice.
- **Spread**: per day, over players who **finished** the day. "Not enough
  players yet today" counts finished days, not rounds: under 5 counted,
  only the count. A player's spread key is set at their first round of
  the day, whichever of the day's rounds their order starts with (as now:
  cookie sent back, at most 3 players per address on that day, keyed on
  the era and day instead of the puzzle) and copied to their other four,
  so a change of address mid-day does not drop them. `GET /api/puzzle/{id}/spread` on any
  of the day's rounds answers the day's spread once the player has
  finished it, `not_found` before.
- **Rate limits**: unchanged. A day is five guesses per era, at most 20 a
  day over four eras. Each map load is one day call plus a map and names
  fetch. All of it stays well inside a player's 30 guesses and 60 new
  puzzles a minute, and an address's 150 and 300 (map and names: 600
  each, per address only). An address's 150 and 300 are five times a
  player's since 10 December 2026, so a classroom on one network can play
  together (Peter's choice). One result per round and the order rule keep
  it at exactly five guesses per day per era.
- **Share text** (after the fifth map only), with PR 36's green squares
  replaced on 10 December 2026 by the look Peter picked (until then a row
  of ten squares per map and a "Total 370/500 · Average 74/100" line),
  and PR 36's address handling (`forShareSheet`):

  ```
  🌍 Dec 10, 2026 🌍
  🔥 5 | Avg. Score: 78
  🟩🟨🟧🟩🟥 = 372

  https://globeyear.com
  #globeyear
  ```

  - Line 1: the day's date, the player's own (the date the day was
    started on, which every guess of the day carries), between two
    globes. An older era puts its name first, with no years:
    `🌍 Medieval · Dec 10, 2026 🌍`.
  - Line 2: the player's current daily streak in the era, the day just
    finished included, and their average over every day played: the
    Stats sheet's numbers, from the stats the page asks for after the
    fifth guess. While those are on their way, or when they could not be
    loaded, the line is left out rather than guessed.
  - Line 3: a square per map, coloured by its score (🟩 90 to 100,
    🟨 75 to 89, 🟧 50 to 74, 🟥 under 50), then ` = ` and the five's
    total out of 500 (the number alone).
  - A blank line, the address (an older era's own page), `#globeyear`.

  The squares go in the day's common order (its rounds 1 to 5), not the
  player's own, so the third square is the same map for everyone
  ("Order per player"). A player who met the day's rounds in the order
  3, 1, 5, 2, 4 and scored 61, 95, 40, 84, 92 shares the same squares
  as above; the total does not change with the order.
  No year, span, clue, "off by" or score per map (five of those would
  give too much); the date's year is the calendar's, never a puzzle's.
  The address is no longer the last line: the share sheet still gets it
  as its own url (`forShareSheet` takes the line that is a web address),
  with `#globeyear` kept in the text; Copy, and the sheet on an iPhone or
  iPad, get the whole text as above. A single round's text and Share
  stats stay as they were; Share stats reads "Played 30 days · average
  74".
- **Result card**: after maps 1 to 4, the reveal as now with "Next map
  (2 of 5)" as its main button, and no Share. After map 5, a day card:
  the total large ("370 / 500") with "Average 74 / 100" under it, the
  five scores in a row of five small columns (score over a mini bar, in
  the player's own order),
  then the countdown, the streak line, a milestone, today's spread, Share
  (main button) and Play random. The era line reads "Daily #12 · Map 3
  of 5".
- **Stats sheet**: "Played" counts days; the streak rule reads "Finish
  all five maps of each day's daily to keep your streak. A day you start
  before midnight can still be finished after it."; How to play
  says "Five maps a day: you get your total out of 500, and your
  average, which is your day's score".
- **Phone**: the page still never scrolls. The day card is the bottom
  panel; five columns instead of five rows keep it about the height of
  today's reveal at 375 by 667. "Hide" still folds it to the score line.
  On a wide screen it is the card at the right, as now. PR 34's row under
  the title holds "Play random" on the daily; the day's progress sits
  in the era line beside it.

### Random sets (Peter, C2)

- **Picked**: `POST /api/random/set` with the era draws five different
  maps of it at random, with the same gap inside the set as a day (rules
  3 and 4 inside a day: 5 places in the older eras, 8 in the modern era
  since 10 December 2026), each with a year from its spans
  (`pickYear`) and a starting view, as a random round's are now. It never
  throws: the gap steps down as the schedule's does, and an era of fewer
  than five maps repeats maps.
- **Stored**: a new table `random_set` (id, player_id with cascade, era,
  created_at), and two more nullable `puzzle` columns, `set_id` (foreign
  key to it, cascade) and the `round_no` above. All five puzzle rows are
  written when the set is made, kind `random` as now; a check requires
  `set_id` and `round_no` together, only on kind `random`, with a unique
  index on (set_id, round_no). Results are one row per round in `result`,
  as now. Additive, in its own migration, the next after `0004`.
- **Played in order, ids one at a time**: as the daily's, the next
  round's id comes only with the previous guess's answer, and a guess out
  of order is refused.
- **Resumed**: `GET /api/random/set?era=` answers the player's latest
  set of that era while it is unfinished: its played rounds and the next.
  `/random` and `/era/<era>/random` open on it after a reload or a later
  visit, on any day, until it is finished or replaced. A new set replaces
  it; an unfinished set never counts. The replaced set is dropped: its
  rounds take no more guesses (`not_found`), even from another tab.
  So "New set" after a bad map leaves the random average untouched, by
  design: only finished sets are scored.
- **Buttons** (PR 34's row): on the daily "Play random" opens the era's
  random page, as now. On a random set, "New set" before the fifth map
  (it starts a fresh set and drops the open one) and "Play again" after
  it. "Skip map" goes: skipping inside a set would let a player pick
  their maps.
- **Stats**: the random line counts finished sets, "Random sets: 4
  played, average 71". A single random round from before is a one-map
  set with its one score, as B1 does for old days.
- **Share** (after the fifth map), in the daily's look (Peter,
  10 December 2026) with "Random set" in place of the date, no streak
  line (the streak and the average are the daily's), and the era's
  random address:

  ```
  🌍 Random set 🌍
  🟩🟨🟧🟩🟥 = 372

  https://globeyear.com/random
  #globeyear
  ```

  An older era's reads `🌍 Medieval · Random set 🌍`.

- **Rate limit**: a set writes five puzzle rows, so it counts 5 against
  the 60 new puzzles a minute (12 sets a minute). Since 10 December 2026
  that is a player's limit; an address has 300 (60 sets).
- **Old tabs**: `POST /api/random` stays as it is and makes a single
  random round, which counts as a one-map set.
- **Switch**: sets start with the daily's, once the server's UTC date
  reaches `FIVE_MAP_FROM`; before that `/random` plays one map, as now.

## 6. Tests

Unit:

- The generator: every map once per cycle; no map twice in a day; no
  repeat within R days, across cycles and across calls that start from
  stored history; older eras' gaps inside the day and against the day
  before; modern's gap inside the day (8 places on v0.4.0's 105 maps
  since 10 December 2026) and at least 5 against the day before; R per
  count (46 gives 4, 80 gives 8, 116 gives 11, 151 gives 15); never
  throws for 0 to 12 maps (and sizes up to 46 at 8), a world that comes
  back, or a catalogue that grows from 46 to 80; seeded runs repeat; 2,000
  days of the largest era in under a second.
- Day score and stats merging: rounding, one-map and five-map days
  together, the streak rule with an unfinished day (A1).
- Random set picking: five different maps, the gap inside the set (8
  places for the modern era since 10 December 2026, 5 for the older
  ones), never throws for 0 to 12 maps (0 to 40 at 8); the set's share
  text.
- Share: the day text above, exactly, for a modern day and an older
  era's; every colour band's edges (49, 50, 74, 75, 89, 90, 100); the
  common order; the streak and the average given, and the line left out
  without them; no year, span or clue; the address split off by
  `forShareSheet` with `#globeyear` kept, and Copy carrying both.
- `FIVE_MAP_FROM`: unset, a bad date, a date before `DAILY_EPOCH`.

Database:

- Migration `0004`: the previous version's statements after it; each new
  check refuses a bad row.
- The schedule: whole cycles appended; it starts at the switch day or
  the day asked for less two, whichever is later; fills backwards; never
  writes a day before the switch; two requests at once write one
  schedule; `schedule_too_far`; a renamed map (alias) counts as shown.
- Rounds: the player's first map before any guess; their second map's id
  only after it; a guess out of the player's own order refused; two
  players get the same five maps in their own orders; a day half-played
  in the common order before the order per player goes on in the
  player's own; one result per round; resuming after a
  reload; a day started before midnight and finished after it counts for
  its own date (stats and streak); a wrong date is `bad_date`; a day before the switch is one map;
  `GET /api/daily` after the switch gives the current round.
- Stats: finished and unfinished days, one-map days before the switch,
  a streak across it, each era on its own.
- Spread: finished days only; 3 per address per day, counted at each
  player's first round of the day, whichever round it is;
  under 5 only the count; `beaten` from day scores.
- Random sets: their migration with the previous version's statements;
  all five rows written at once; ids one at a time; order rule; resume;
  a new set replaces the open one; only finished sets and old single
  rounds in the random stats; another player's set is `not_found`.

Browser (Playwright, phone 375 by 667 and desktop 1280 by 800):

- A whole five-map day: five guesses, each reveal, Next map, the day
  card with five scores, the total and the average, Share copies the
  text above, nothing on the page scrolls, Share and Hide are on screen.
- Reload after map 2 opens map 3; reload after map 5 opens the day card.
- The stats sheet after the day: played 1, the average, the calendar day.
- A one-map day stored before the switch shows in the calendar beside
  a five-map day.
- An older era's five-map day, when the data has eras.
- A whole random set on phone and desktop: five guesses, the set card,
  Share; reload after map 2 resumes; New set starts a fresh one.

## 7. Pull requests, in order

First merge what is in flight: PR 35 (aliases; the schedule and rounds
read through it), PR 34 (random year; changes `Round.tsx`'s header row) and
PR 36 (share; changes `share.ts`). The calmer labels work touches only
`globe/labels.ts` and does not meet this.

1. **The generator** (S, about 350 lines with tests): a pure module,
   `src/server/day-schedule.ts`, rules 1 to 4 and the step-down. Can start
   now; touches no file the open PRs touch.
2. **Storage and schedule** (M, about 600): migration `0004`,
   `ensureDaySchedule`, `FIVE_MAP_FROM`, the schema test. After PR 35.
3. **Server** (L, about 1,200): `GET /api/day`, the guess order rule, the
   next round in the guess's answer, `/api/daily` for old tabs, stats,
   spread, the README's API section. Ships dark: unset, nothing changes.
4. **Page** (L, about 1,000): the round over five maps, Next map, the day
   card, the share text, the stats sheet, How to play, the browser tests
   on phone and desktop. After PRs 34 and 36.
5. **Random sets** (M, about 500): the next migration, the set picker,
   `POST` and `GET /api/random/set`, the random page over five maps, New
   set and Play again, the random stats line, the set's share text, its
   tests. After 4, which it reuses (the order rule, the day card, the
   share rows).
6. **Switch on** (XS): `docs/deploy.md` gets the variable; Peter sets
   `FIVE_MAP_FROM` on Railway. Then section 17 of the design spec gets an
   item for the format and his answers below.

## 8. Decisions for Peter

**Peter's answers, 4 December 2026**, in his words:

- A: "Needs all five (Recommended)"
- B: "Count as played (Recommended)"
- C: "Sets of five". Random rounds become sets of five too (section 5,
  "Random sets"; pull request 5).
- D: "Same day as the eras (Recommended)"

The options as they were put to him:

**A. An unfinished day and the streak**
1. (Recommended) The streak needs all five. Gets one clear rule; costs the
   streak of a player who stops at three.
2. Any round played keeps the streak; only finished days count in played
   and the average. Gets a forgiving streak; costs two meanings of
   "played".
3. An unfinished day neither breaks nor adds to the streak. Gets no lost
   streaks; costs the streak no longer meaning days in a row.

**B. One-map days from before the switch**
1. (Recommended) Each counts as a played day, its one score as the day's
   score. Gets streaks that run across the switch; costs averages that mix
   an easier format with the new one.
2. They count for streaks and played, but average, best score and bars
   use five-map days only. Gets fair averages; costs two sets of numbers
   to explain.
3. Stats start again at the switch; old days stay in the calendar only.
   Gets a clean start; costs every player their streak.

**C. Random rounds**
1. (Recommended) Stay one map at a time, with PR 34's Skip map and Play
   again. Gets quick practice and no rework; costs the two modes feeling
   different.
2. Random becomes a set of five with an average. Gets practice for the
   daily's format; costs one more pull request and PR 34's buttons
   redone.

**D. When modern switches**
1. (Recommended) All four eras on the same date. Gets one format
   everywhere now; costs modern maps coming back about every 9 days
   (memorable one-year maps) until the 1880 to 1944 maps make it 16.
2. Older eras now, modern when the 1880 to 1944 maps are released. Gets
   modern repeats every 46 days meanwhile; costs two formats side by side
   and a switch date per era.

## Sources

- Release v0.2.0, `globeyear-data-v0.2.0.tgz`: `index.json` and
  `eras/*/index.json` (map counts and span lengths),
  https://github.com/gaborpw/globeyear/releases/tag/v0.2.0
- `site/src/server/schedule.ts`, `rounds.ts`, `stats.ts`, `spread.ts`,
  `spread-count.ts`, `api.ts`, `ratelimit.ts`, `db/schema.ts`,
  `drizzle/0002_older-eras.sql` on `main` at `a681464`.
- `site/src/components/Round.tsx`, `Reveal.tsx`, `RevealDaily.tsx`,
  `Stats.tsx`, `Calendar.tsx`, `ShareButton.tsx`; `site/src/game/share.ts`,
  `countdown.ts`, `milestones.ts`, `streak.ts`, `score.ts`.
- `docs/superpowers/specs/2026-12-01-globeyear-design.md`, sections 7 and
  17; `docs/older-eras-proposal.md`, sections 4, 6 and 10 (decision C);
  `docs/1880-1944-plan.md`, sections 3 and 7; `docs/deploy.md`.
- Open pull requests 34, 35 and 36 (branches `site/random-anytime`,
  `data/map-id-aliases`, `site/share-link-green`) and the local
  `site/calmer-labels` work; PR 23 (older eras game mode).
