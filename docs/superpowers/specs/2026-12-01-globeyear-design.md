# Globeyear: design

Date: 2026-12-01. Status: draft, waiting for Peter's approval.

Lines marked **(Peter)** are his decisions. Lines marked **(call)** are
Claude's proposals, made because he said "you can decide". Correct any of
them.

## 1. What it is, and why

A daily browser game. The player sees a globe whose borders are from a past
year, reads the countries, and guesses the year. One guess. The score says
how close it was. Everyone gets the same daily puzzle; after it, a player can
keep going with random years. **(Peter)**

It is for people who already play Wordle, Globle and Krillion: a short daily
habit, one clear result, something to share. **(Peter)**

Peter has not said why he wants it beyond building it and maybe earning from
it later. Nothing below depends on more than that.

## 2. Goals

- A daily puzzle, the same for every player. **(Peter)**
- Random play after the daily. **(Peter)**
- One guess per round, scored by distance from the answer. **(Peter)**
- History split into eras, each its own mode. Modern (1880 to today) is built
  first, then early modern, medieval, classical and ancient. **(Peter)**
- Optional sign-up with Google or a 6-digit email code. No passwords.
  **(Peter)**
- A tracker: personal stats, a global daily leaderboard, and friends
  leaderboards, all at launch. **(Peter)**
- The Antique globe look: parchment sea, old-map tones. No second theme.
  **(Peter)**
- Only border data that allows commercial use, so ads or a paid tier stay
  possible. **(Peter)**
- Secure by design (section 9). **(Peter)**
- Looks professional, and works on a phone first. **(Peter; phone-first is a
  call)**

## 3. Non-goals

- Native apps. It is a website.
- A multi-guess mode with hints. Peter chose one guess.
- Country names on the globe during play. Names give the year away. **(call)**
- Borders below country level (states, provinces).
- A realistic 3D globe with terrain. It hides the borders.
- Ads or payments at launch. The data choice only keeps the door open.

## 4. What would make it a failure

- The answer reaching the browser before the guess is locked in.
- A small, fixed answer list that players memorise.
- Maps wrong in ways a history fan spots at once, with nothing saying the
  borders are approximate.
- Made-up data. Every date has a cited source; every approximation is
  labelled as one.
- A leaderboard that offensive usernames or trivial cheating make worthless.

## 5. Constraints found in research (read 2026-12-01)

No ready-made dataset has every year from 1880 and also allows commercial
use.

| Source | Coverage | Licence | Used? |
|---|---|---|---|
| historical-basemaps (A. Ourednik) | 59 world snapshots, 123000 BC to 2012; 12 are 1880 or later | GPL-3.0 | Yes |
| Historical National Boundaries (Univ. of Minnesota) | 1800, 1914, 1918, 1939, 1945, 1970, 1990, 2000 | CC BY 3.0 US | As a cross-check only. Its shapes are not copied until mixing CC BY 3.0 US into a GPL-3.0 file is confirmed allowed. **(call)** |
| Natural Earth (v5.1.2) | Today's countries and their provinces | Public domain (its own terms-of-use page, read 2026-12-01: free for commercial use, no permission or credit needed) | Yes. Every border from 1945 to today can be built by joining its countries and provinces, so the first build uses no GPL data. |
| CShapes 2.0 (ETH Zurich) | Every border change 1886 to 2019 | CC BY-NC-SA 4.0 | **No.** Non-commercial. |
| OpenHistoricalMap | Patchy | CC0 by default, set per feature | Not at first; a possible later source |
| Atlas Pi | Claims 1000+ polities, 4500 BCE to 2024 | Not checked | A lead to check, not relied on |

What follows from that:

- **GPL-3.0 share-alike.** Anything derived from historical-basemaps must be
  published under GPL-3.0 with its source. So the map data, the scripts that
  build it, and the compiled files the site serves all live in a public
  repository. The site serves exactly the files published there.
- **Unconfirmed: does GPL reach the website's code?** The site loads the map
  data as separate data files, which is usually treated as aggregation, not
  a derived work. That is general knowledge, not legal advice. It needs
  confirming before any money is taken. Asking the dataset's author for a
  written clarification is cheap and worth doing.
- **Attribution.** A credits page names each source and its licence.
- **Accuracy.** The snapshot data is drawn for world scale. Each border
  carries a precision grade from 1 (approximate) to 3 (set by international
  law). The site says borders are approximate.
- **CShapes may be read as a reference** to check our dates, never copied.
  Dates are facts; its shapes and its table are not ours to take.

## 6. Approaches considered

### Border data for the modern era

1. **Build our own timeline (picked, Peter).** Shapes come from the
   commercial-safe snapshots and Natural Earth. Our own table says which
   country held which shape from when to when, each row with a cited source.
   From that, a map for any year is compiled. Gets every year from 1880 to
   today, and ads stay possible. Costs the most work, rougher borders than
   CShapes, and the data must be public.
2. **CShapes first, ask ETH Zurich for a commercial licence.** Accurate and
   fast. No ads until they agree, a "no" means route 1 anyway, and it stops
   at 2019.
3. **Snapshots only.** Fastest. Only 12 modern answers, memorised in two
   weeks.

### How the site is built

1. **One Next.js app (TypeScript) with Postgres (picked, call).** Pages, the
   small API and the server-side scoring live in one codebase. The mainstream
   choice, so libraries for sign-in, testing and hosting are well trodden.
   Costs a running server and a database to pay for.
2. **Static site plus Cloudflare Workers and D1.** Cheapest to run and fast
   everywhere. Friends, leaderboards and sign-in fit a real Postgres better,
   and it has fewer ready-made pieces.
3. **Go API plus a separate web client,** like Playthroughd. Peter's other
   project already works this way, but it means two codebases for a game
   whose server side is small.

## 7. The game

### A round

1. The globe appears, turned to a starting view. Drag to spin, pinch or
   scroll to zoom. No names. Each country has its own muted colour, and no
   two neighbours share one.
2. Territories ruled from elsewhere take a lighter tint of their ruler's
   colour, so empires read as empires. **(call)**
3. The player sets a year with a slider and a number box, limited to the
   era's range, and presses Guess. One guess; it cannot be changed.
4. The reveal shows the answer, the score, and how far off the guess was.
   Names switch on: tap a country to see what it was called. Two or three
   "what gave it away" facts appear, built from the data, such as "Germany is
   divided (1949 to 1990)". **(call)**
5. A Share button copies a short result with no spoilers: puzzle number, how
   far off, score.

### The answer is a span

Borders do not change every year. Each puzzle year has a span: the run of
years over which the map shown is the same. A guess anywhere in the span is
perfect. Distance is counted in years outside the span.

- A year's map is the world on 31 December of that year. **(call)**
- A change too small to see at globe scale does not split a span. The
  threshold is left to the builder.

### Scoring

- 1000 points for a guess inside the span.
- Points fall smoothly with distance. For the modern era, about 660 at 5
  years off, 430 at 10, 125 at 25. **(call; the curve is one tunable
  constant per era)**
- Older eras use a wider curve, since their snapshots are a century apart.

### Daily and random

- **Daily.** One puzzle per calendar day, the same for everyone, numbered.
  At launch it is from the modern era. When another era ships it gets its own
  daily beside it. **(call)**
- The day changes at the player's local midnight, as Wordle's does. The
  server accepts a date within one day of its own. **(call)**
- The daily order is a shuffle through every distinct map of the era (one
  per span, not one per year), with no repeats until all have appeared. So
  two days never show the same globe back to back, and a long quiet span
  counts once. It is generated on the server ahead of time and stored, so it
  cannot be worked out from the site's code. **(call)**
- How soon a map returns depends on how many distinct maps the timeline
  holds, which is known only once it is built. It opens on a different part
  of the world each time.
- **Random.** Any distinct map of a chosen era, a random starting view,
  unlimited. Random rounds count in personal stats and never on a
  leaderboard.
- Each result stores the puzzle number, the player's local date, the
  server's time, and how long the guess took, so later features need no
  backfill.

### Eras

| Mode | Years | Data | Scored by |
|---|---|---|---|
| Modern | 1880 to today | Our timeline, every year | Year |
| Early modern | 1492 to 1880 | 16 snapshots | Decades |
| Medieval | 500 to 1492 | 11 snapshots | Century |
| Classical and ancient | 3000 BC to 500 AD | About 19 snapshots | Century |

Older eras have small answer pools, so they are side modes, and each says
its borders are historians' estimates. Loading their snapshots into the data
pipeline starts alongside the modern work **(Peter: "start doing the work
now")**; their game modes ship after the modern game is live.

## 8. The border timeline (the hard part)

One public repository, `globeyear-data`, GPL-3.0. It holds:

- **Shapes.** Named pieces of land as GeoJSON, each recording its source and
  licence. A shape is cut from a snapshot, or built by joining or splitting
  Natural Earth units (the USSR is its fifteen republics joined).
- **Polities.** A country, colony or territory: an id, the name shown at the
  reveal, and who ruled it, if anyone.
- **Periods.** The table that is our own work. Each row says polity X had
  shape S from date A to date B under ruler R, with a source for the dates.
  The world in a year is every period that contains it.
- **A build script** that compiles, per year: a simplified map file for the
  globe, the neighbour-safe colour for each polity, and the span.
- **Checks that fail the build:** land claimed twice in one year; land
  unclaimed beyond a tolerance; a row with no source; and a list of known
  facts ("1985: the USSR exists, Germany is two states, Eritrea does not
  exist").

Rules for the judgement calls **(all call)**:

- **Who writes the rows.** Claude researches them; Peter does not have to.
  Each row cites a primary or official source where one exists: a treaty, a
  UN membership record, a government's own page, the CIA World Factbook.
  Wikipedia is used to find those, not cited in their place. A row whose
  date could only be found in a secondary source says so.
- **When no allowed source has a border.** In order: build it from Natural
  Earth's country and province shapes; use an OpenHistoricalMap feature
  whose own licence tag is CC0; take the nearest snapshot's border and grade
  it 1 (approximate). Hand-tracing an old public-domain map is the last
  resort and is graded 1.
- **"Ruled from elsewhere"** means colonies, protectorates, mandates and
  dependencies: they take a tint of the ruler's colour. Self-governing
  dominions, puppet states and satellite states are recognised states and
  get their own colour. The snapshot data's own "subject to" field is the
  starting point. The credits page states the rule.
- Recognised borders, not front lines. Wartime occupations are not drawn.
- Disputed territories follow the snapshot source for that period. The
  credits page states the rule. The game takes no position.
- Where two sources give different dates, the row records both and uses the
  one from the more primary source.

The pipeline is TypeScript scripts run by hand or in CI, never on the
server. The site ships only the compiled files.

## 9. Security

- **The answer stays on the server.** The browser asks for a puzzle by a
  random id and gets shapes and colours with no names, dates or source
  years. It sends one guess; the server scores it and only then returns the
  answer and the names.
- **An honest limit.** The border data is public, because the licence
  requires it. Someone determined can match the map they were sent against
  the public files. That cannot be prevented. The leaderboard is protected
  as far as it can be: one scored attempt per player per daily, rate limits,
  the server's own clock, and a flag on impossible patterns. It is not
  presented as cheat-proof.
- **Sign-in.** Google: the ID token is verified on the server (signature,
  issuer, audience, expiry) and people are matched on Google's stable id,
  never on email alone. Email: a 6-digit code, stored hashed, good for 10
  minutes and 5 tries, rate limited per address and per email, with the same
  answer whether or not the email has an account.
- **Sessions.** An opaque token in an httpOnly, Secure, SameSite cookie,
  stored hashed. Requests that change something are protected against
  cross-site forgery.
- **Playing without an account.** A signed cookie holds an anonymous player
  id; results are kept on the server under it. Signing up moves them to the
  account.
- **Every input is checked on the server** for shape, length and range.
  Queries are parameterised. Request bodies are capped.
- **Rate limits** on guessing, sign-in, code sending, username changes and
  follows.
- **Other people's data.** A leaderboard row shows a username and a score,
  never an email. Each account chooses who sees its stats: everyone, friends
  or nobody. Blocking hides both people from each other everywhere.
- **Usernames** are unique, pass a filter for slurs and profanity, and can
  be reported.
- **Secrets** live in the host's settings and a git-ignored `.env`, never in
  the repository. CI runs a dependency audit and fails on high or critical
  findings.
- **Errors.** People see a plain sentence. The detail goes to the server log
  with a request id. Logs never hold emails, codes or tokens.
- **Before the public can sign up:** a privacy policy, terms, a contact
  address, account deletion, and a cookie notice if the law where it is
  offered requires one. The legal wording needs a professional's eye before
  any money is involved.

## 10. Accounts, tracker and social

- **Personal stats.** Current and best streak, games played, average score,
  a spread of scores, and history per era. Kept for anonymous players too.
- **Global daily leaderboard.** One board per puzzle number, not per clock
  day, since a puzzle is open for about 48 hours around the world. Best
  score first. Equal scores share a rank; nothing breaks the tie, because
  guessing earlier or faster would favour some time zones and reward
  rushing. Needs an account and a username. **(call)**
- **Friends.** Follow someone by username. A friend is a mutual follow. The
  friends board shows today's and this week's scores among friends.
  **(call: the mutual-follow model)**
- **Account deletion** removes the account, its results and its follows.

## 11. The look

- Antique: parchment sea, muted earth tones for land, dark brown ink
  borders, a faint grid of latitude and longitude. One theme. **(Peter)**
  Since 10 December 2026 there are two, light and dark (see section 17,
  item 3).
- Muted colours make neighbours harder to tell apart, the cost Peter
  accepted. The build assigns colours so neighbours always differ, and
  borders are drawn dark enough to read on a phone.
- One screen for a round: the globe takes most of it, the year control and
  the Guess button sit under the thumb. Stats, leaderboards and How to play
  open as sheets over the game.
- Type and spacing follow the plain, confident style of the popular daily
  games: one typeface family, large numerals for the year and the score.
  Exact fonts and palette are left to the builder, shown to Peter as a
  mockup before they are built.
- The globe is drawn with D3's orthographic projection on a canvas: sharp
  at any zoom and light on a phone. **(call)**

## 12. Technology (all call)

- Next.js with TypeScript. Postgres. An established ORM with parameterised
  queries and migrations in the repository.
- An established sign-in library, not a hand-rolled one. Which one is chosen
  in the plan, after reading current documentation.
- D3 (geo) and TopoJSON for the globe.
- Resend for the email codes. Peter already has an account.
- Hosting on Railway with Cloudflare in front, both of which Peter already
  uses. Map files are static and cached at the edge.
- Tests: unit tests for scoring, spans and the daily schedule; database
  tests against a real Postgres; browser tests for a full round and for
  sign-in; a test that a second account cannot read or change the first's
  data.
- GitHub Actions runs lint, typecheck, tests and the audit on every pull
  request.
- Exact versions are looked up when the plan is written, not taken from
  memory.

## 13. Repositories

- `globeyear`: the website. Private. **(call)**
- `globeyear-data`: the border timeline and its build scripts. Public,
  GPL-3.0, because the licence requires it. **(call: two repositories, so
  the site's code stays apart from the GPL data)**

Both sit under `~/Globeyear/` on the Mac.

## 14. Order of work

The whole product is too much for one plan. It is built in milestones, each
with its own plan, each ending in something Peter can try.

1. **A playable game, 1945 to today (Peter).** Both repositories and CI.
   The data pipeline with the timeline from 1945. The globe, one round, the
   reveal. Random play and the daily. Stats and streak kept without an
   account. Share text. Deployed to a test address. The 1880 to 1945 rows
   are researched behind it and added as they pass the checks; nothing
   launches publicly until the timeline reaches 1880.
2. **Accounts.** Google and email code, moving anonymous results over,
   account deletion.
3. **Leaderboards and friends.** Usernames, the filter, reports, the global
   board, follows, blocks, the privacy setting.
4. **Launch readiness.** Legal pages, credits, domain, a security review,
   load check.
5. **Older eras,** one mode at a time.

Loading the older eras' snapshots into the pipeline happens during
milestone 1, since it is the same code.

## 15. Left to the builder

- The exact scoring constants, after trying them on real rounds.
- The visibility threshold for a change that splits a span.
- The file format and simplification level of the compiled maps.
- Fonts, palette values and motion, shown as a mockup first.
- The sign-in library and the ORM, from current documentation.

## 16. Open risks

- **Curation effort.** The periods table for 1880 to 1945 (the partition of
  Africa, the Balkans, the peace treaties after 1918) is the slowest part,
  and its shapes are the roughest.
- **GPL reach** (section 5). Unconfirmed until checked.
- **Contested borders** will draw complaints whatever rule is used. The rule
  in section 8 is at least stated and consistent.
- **Cheating** cannot be ruled out (section 9).
- **The domain.** `globeyear.com` had no DNS record on 2026-12-01, which
  suggests it is unregistered but does not prove it. Nobody has bought it.

## Sources

- historical-basemaps: https://github.com/aourednik/historical-basemaps
  (licence and file list read from GitHub's API; README read directly)
- CShapes 2.0: https://icr.ethz.ch/data/cshapes/ (read directly)
- Historical National Boundaries, University of Minnesota:
  https://conservancy.umn.edu/handle/11299/227302 (repository record and map
  service read; the page itself refused automated reading)
- OpenHistoricalMap licence:
  https://wiki.openstreetmap.org/wiki/OpenHistoricalMap/License (via search
  result)
- Map Year Guesser, the closest existing game:
  https://swarajthegreat.itch.io/map-year-guesser (via search result)

## 17. Amendments, 2 December 2026 (Peter's decisions after the data build)

These replace what the sections above say where they differ.

1. **Names are on the globe from the start.** Country and empire names
   are drawn on the globe before the guess, "like a real globe". This
   replaces "No names" in section 8 and "no names" in section 7's list
   of what the browser gets. What stays hidden until the guess is stored:
   the year, the span, the clues and the map's id. A harder edition with
   borders only may come later; it is not in milestone 1.
2. **How names are drawn.** Independent countries in spaced serif
   capitals; territories ruled from elsewhere in lighter italic with the
   ruler in brackets when there is room, as printed globes do: (Br.),
   (Fr.), (Port.). Bigger countries get bigger text, smaller names appear
   on zooming in, a thin country's name may lie along it, and a long name
   is shortened only when the full one cannot fit. Tapping a country shows
   its full name and ruler at any time. The prototype in
   `~/Globeyear/prototype/index.html` is the reference.
3. **Palette.** "Ink and wash" is the default; "Old atlas" is offered as
   a second choice. This settles section 11's palette mockup.
   Replaced on 10 December 2026 (Peter: "get rid of the color change, we
   should just add a dark mode theme. round sign in button works"): the
   palette menu and Old atlas are gone. Ink and wash is the light theme,
   and the whole site has a dark theme, the globe included. The site
   follows the device's light or dark setting, and a round sun and moon
   button where the menu was picks the other theme, kept on the device
   until it matches the device's setting again. The Sign in button stays
   as it is. `site/README.md`, "Light and dark", has the details.
4. **One repository.** The whole game lives in `gaborpw/globeyear`
   (renamed from `globeyear-data`). The data build stays at the root; the
   site goes in `site/`. This replaces the two repositories of section 13.
   No third-party GPL data is stored in the repository (the old-era source
   files are downloaded at build time), and the old-era files are not in
   the release archive.
5. **The globe never sits on a round view.** The site adds a tiny fixed
   offset to the globe's rotation: the drawing library mis-paints a shape
   whose corner lies exactly on the globe's edge. The data's grid is
   already shifted for the same reason; this is the second guard.
6. **Who builds.** The session's model plans, briefs, checks and decides;
   code is written by Opus 5.5 at extra-high effort. CodeRabbit reviews
   each pull request once, when it opens.
7. **The score is out of 100 and scaled to the era's range**, as MapTap
   scores each answer 0 to 100 by closeness. 100 for a guess inside the
   span; otherwise 100 times e to the power of minus the distance over
   (0.3 times the era's width in years), rounded. Peter picked this
   "gentle curve": for 1945 to 2025, one year off scores 96, five 81, ten
   66, twenty-one 42, forty 19. An era thousands of years wide falls at
   the same pace relative to its width. This replaces the 1000-point scale
   in the scoring section.
8. **Merging.** As on Playthroughd: the session's model checks what
   CodeRabbit says, has the real points fixed, and merges a pull request
   itself once CI passes again. CodeRabbit reviews each pull request once
   and is never asked for a second review (five reviews an hour).
9. **Security.** A full audit with Peter's own security-audit skill runs
   once, when the site is built and before it goes on a public address.
   GitHub's Dependabot alerts were switched on for the repository on
   2 December 2026.
10. **A more forgiving score.** After playing the prototype, Peter asked
    for near misses to score higher (3 years off gave 88). The pace
    changes from 0.3 to 0.5 times the era's width: for 1945 to 2025,
    one year off scores 98, three 93, five 88, ten 78, twenty-one 59,
    forty 37. This replaces the numbers in item 7.
11. **The audit stops partway (3 December 2026).** Peter: finishing it is
    too expensive; merge what is ready and go on. The first run of the
    security-audit skill (commit `14170a2`) stopped in its hunting phase
    and will not be finished or run again before the test address. Its
    partial report (`~/security-audit-skill/globeyear/run-1/REPORT.md`,
    marked incomplete) stands as it is. This replaces item 9's "full
    audit" and lifts the gate Task 11b of the site plan put on Task 12.
    What it never reviewed is an accepted gap, not clean coverage:
    Peter's private security-gaps note (kept outside the repository) lists each area and which were hardened
    anyway.
12. **Occupied countries show their occupier (3 December 2026).** Peter
    played a 1947 round and took occupied Germany for a mistake: nothing
    at world zoom said it was occupied. His pick, "Label the occupier":
    one shape per occupied country, named like "Germany (Allied occ.)",
    using the data's ruler column, with no zone borders. The Allied
    occupations after the Second World War (Germany to 1949, Austria to
    1955, Japan to 1952, Korea to 1948 in its two zones) are drawn with
    the occupier as ruler; the name is the country's own. Occupied land
    is set like a territory (lighter italic, lighter tint) with "occ."
    in the tag, "(Allied occ.)", "(U.S. occ.)", "(U.S.S.R. occ.)", and
    its tag is tried at every zoom, not only when it fits inside the
    land; it still gives way to another name. Tapping it says "occupied
    by" the occupier. Land the Allied Powers occupy keeps its own colour
    in the tint; land one power occupies takes that power's tint, as a
    colony does. This replaces item 2's tag rule for occupied land and
    the "occupations are not drawn" rule for these four. The maps of
    1945 to 1954 change, and with them their ids; nothing reaches
    players before a new data release.
13. **The daily becomes five maps (4 and 5 December 2026).** Peter: "it
    should be a 5 set daily thing ... gives you the rating after of each
    and the average", five from the picked era. Each era's day is five
    maps in order, each with its reveal, then a day card with the five
    scores and their average (`docs/five-map-daily.md`). His answers: A,
    the streak needs all five; B, one-map days from before the switch
    count as played; C, random play becomes sets of five as well; D, all
    four eras switch on the same date. On 5 December he asked for five
    maps at once, with no host setting: five maps is the default, and
    `FIVE_MAP_FROM=off` brings back one map a day (`docs/deploy.md`).
    This replaces the one-map-a-day rule for the daily only; random play
    stays one map at a time until random sets of five ship, a later
    change (`docs/five-map-daily.md`, section 7, pull request 5).
14. **The All eras daily, at the home page (10 December 2026).** Peter:
    "all eras so they stay within their era for a guess so its not too
    hard but it can be modern or ancient or the other ones we have".
    Five maps a day, the same for everyone, each from one of the eras,
    at most two from one era, each guessed inside its own era and
    scored on that era's curve (`docs/all-eras-daily.md`). His answers:
    A, the name "All eras"; B, at most two maps from one era; C, "All
    eras is home": it is the home page, and the Modern daily moved to
    `/era/modern` (its random sets to `/era/modern/random`; `/random`
    redirects there, `/all` to the home page); D, random sets for All
    eras "Later, if players ask". It has its own stats, streak, share
    text (an era mark before each square) and spread. This replaces the
    Modern daily as the home page; the four era dailies are unchanged.
