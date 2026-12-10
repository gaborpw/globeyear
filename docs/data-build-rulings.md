# Globeyear data build: every call Claude made for you

Written 2 December 2026, at the end of the data build (branch
`build/data-1945`). The plan left some things open, and some of its
instructions turned out wrong. Each time, Claude decided and kept going.
This is the full list, grouped, in plain words. Each line ends with what
it costs to change. The working ledger with dates and evidence is in
`globeyear-data/.superpowers/sdd/2026-12-01-globeyear-data-1945/progress.md`
(scratch, not in git).

Anything here can be overturned. The ones most worth your eye are marked
**(yours to check)**.

## 1. What players see

1. **Contested borders follow Natural Earth's map, literally.**
   **(yours to check)** Kosovo, Taiwan, Northern Cyprus, Somaliland,
   Western Sahara and Palestine are each their own piece from the date
   they separated in fact, with no ruler. The game takes no side.
   *Change: a handful of rows each.*
2. **Crimea** goes with Ukraine from 1991, with Russia from
   18 March 2014. **(yours to check)** Russia was split into provinces
   just so Crimea is its own piece. *Change: two rows.*
3. **Tibet** is its own piece until 1951. **Taiwan** goes with China from
   the 1945 handover, then on its own from 1949. **(yours to check)**
   *Change: a few rows.*
4. **Mandatory Palestine** until the mandate ended; then Israel and
   Palestine as two pieces. Jordanian and Egyptian administration and
   later occupation are in notes, not drawn. **(yours to check)**
5. **East Timor**: Portugal's row runs to 6 December 1975 (marked as an
   inference). A short-lived separate state was removed because its only
   basis was one side's claim. *Change: one row.*
6. **Rhodesia** is its own piece, no ruler, 1965 to 1979. Same rule as
   Northern Cyprus: a split that held in fact.
7. **Western Sahara's two Moroccan-held provinces** follow who held them
   (Spain, then Morocco and Mauritania, then Morocco).
8. **Occupations are not drawn.** An occupied country stays itself. Two
   exceptions with no state at all: Germany 1945 to 1949, Korea 1945 to
   1948. *Amended 3 December 2026 (Peter, "Label the occupier"): the
   Allied occupations of Germany, Austria, Japan and Korea are drawn
   with the occupier as ruler, named like "Germany (Allied occ.)"; see
   docs/conventions.md.*
9. **Colonies wear their ruler's colour**, in a lighter tint. A colony
   and the country it became share one identity (Gold Coast, then Ghana).
10. **Places that belong to a country but are their own piece are named
    for themselves**: tap Greenland and it says Greenland, not Denmark.
    Same for the Faroes, Hong Kong, Macau, Suriname 1954 to 1975, the
    Dutch Caribbean islands, Saint Pierre and Miquelon.
11. **Self-governing parts stay inside their country** (no separate
    colour): the Faroes, Åland, Greenland after 1953.
12. **Names are the common English name of the time**: Burma then
    Myanmar, Zaire, Transjordan until 1949, "Yemen" until a second Yemen
    existed.
13. **A few land specks are never drawn** (unclaimed list of 11:
    Antarctica, some reefs and disputed rocks). *Change: edit one file.*
14. **Trieste and Zanzibar are not separate pieces.** Both are too small
    to see on a globe; their history is in notes. This saved 138 pieces.
15. **Where one piece combines two histories, it follows the larger
    part** (Dadra and Nagar Haveli with India from 1954; Daman and Diu's
    1961 date is in the note).

## 2. How the game works

16. **A change too small to see does not make a new puzzle.** Land under
    3,000 km² is ignored when comparing years. So Hong Kong's 1997
    handover does not split a span. Result: 46 distinct maps for 1945 to
    2025. *Change: one line; 1997 becomes its own map.*
17. **Clue wording** **(yours to check)**: `East Germany (1949 to 1990)`,
    `Burkina Faso (since 1984)`, `Czechoslovakia (until 1992)`. The
    plan's word "exists" was dropped because it was false for renames.
    *Change: one function.*
18. **Clues are picked to pin the years together**, not the three
    tightest one by one. Side effect: some are obscure. The newest map's
    only clue is `Cabo Verde (since 2013)`. Six maps have one clue.
    *Change: the picking rule.*
19. **A clue never shows a colonial year or a made-up founding year.**
    Countries that existed before 1945 get `until`, or no clue.
20. **Eight colours, spread evenly.** No two touching countries share
    one (checked on all 46 maps).
21. **A map's names are the newest ones within its span** (the 2014 to
    2025 map says Eswatini, not Swaziland).
22. **Map ids are a hash of who holds what**, so they never change by
    accident.

## 3. The map files

23. **Every shape sits on a fixed grid, snapped before simplifying.**
    This fixed a defect where a malformed outline could make the globe
    flash one colour. *Cost: build takes about 19 seconds.*
24. **The grid is shifted half a cell.** The globe library paints the
    whole disc when a shape's corner lies exactly on the globe's edge;
    the untouched source Antarctica did this at every view centred on the
    equator. *Cost: a hairline gap along the 180° line; a thin slit in
    Antarctica.*
25. **350 KB limit per map file.** **(yours to check)** This is the
    plan's number, not your design's. Its cost: small islands are eroded
    (Bahamas about two thirds drawn, Maldives possibly not visible), and
    Gibraltar, Vatican City and Coral Sea Islands have no shape at all
    and cannot be tapped. *Change: raise the limit; islands sharpen,
    downloads grow.*
26. **Nothing of 50 km² or more may vanish silently.** The build stops
    if it would.
27. **A play file holds shapes and two numbers per shape, nothing
    else.** Tests check every key. Order is shuffled.
28. **Simplification runs once**, so every map shares the same borders.

## 4. Sources and research

29. **Every date comes from a page opened during the work.** UN, treaty
    and government pages first. No Wikipedia (the loader refuses it).
30. **The CIA Factbook is gone from cia.gov.** It is cited only as
    Internet Archive snapshots, labelled so.
31. **Archive snapshots are allowed** when a government page's secure
    address can't be opened (the Kremlin's 2014 page).
32. **"Floor" rows**: a country that already existed at the start of
    1945 starts on 1 January 1945, marked `floor`. That is the dataset's
    edge, not a founding date.
33. **The date used is the day a change took effect**, not the signing
    day (Vietnam's division: 22 July 1954, not 20 July).
34. **UN "as from" dates are labelled as UN designation dates**, not
    renames (Cambodia, Saint Kitts and Nevis).
35. **Inferences are labelled `inferred`** and say what from.
36. Five rows rest on a secondary source and say so.

## 5. Old eras (3000 BC to 1879)

37. **42 snapshots are loaded; five older ones are not** (they fit no
    era).
38. **Where the source draws one area on top of another, the smaller
    keeps the land.** The first rule Claude gave did the opposite and
    silently deleted 272 large polities; a size guard caught it.
39. **Every polity is accounted for**: drawn, fully covered by smaller
    ones, or lost to detail (never 3,000 km² or more).
40. **These files are not in the release archive** until a game mode
    uses them, so the first release carries no third-party GPL data.
41. **1492 is crude**: 1,946 shapes squeezed under the size limit.
    *Change: with item 25.*
42. **Files are named by year for now.** They must be renamed before any
    old-era mode serves them, since the name is the answer.

## 6. Release and repository

43. **Task 1 went to `main`; everything else is on one branch**, one
    pull request at the end.
44. **The repository stays private** until you flip it.
45. **No tag was pushed.** `v0.1.0` publishes a release; that is yours.
46. **The release notes carry two checksums.** Claude's first rule,
    "same code, same archive bytes on any machine", was too strong; only
    the uncompressed contents can be compared across machines.
47. **The pack step cannot fail silently**, and a bad tag name is
    refused.
48. **CI must have the source files**: the real-data tests fail there
    instead of quietly skipping.
49. **Tools**: no `tsx` (it can't run in the sandbox); Node 24 runs the
    TypeScript directly.
50. **The final review ran on the second-strongest model**, to spare the
    limit you hit twice. *Change: ask for a second pass.*

## 7. Claude's own mistakes, found and fixed

- Told you build commits might have reached `main`. Wrong; retracted
  the same hour.
- Reported "0 rows changed" from a check that had not run. Redone.
- Wrote a ledger line saying a worker was dispatched before it was.
- Plan errors: a rule that would have blanked Israel, Palestine, Western
  Sahara and Kosovo; a from-memory list of countries to split; the
  Factbook listed as live.
- Suggested a test fix that was wrong; the worker showed why.
- "Same archive bytes everywhere" (item 46).
- The overlap rule that deleted 272 polities (item 38).
- A first flash test that was too lenient; a worker's stricter one found
  230 shapes in the modern maps.
- Misused that worker's helper and briefly believed every small shape
  was faulty.

## Your decisions after the build (2 December 2026)

- **Names are on the globe from the start**, like a real globe. Your
  words: "they should be on so you can tell ... my original idea was
  that it would have the names of the country on it as well." A harder
  edition with borders only may come later. This replaces the approved
  design's "no names until the reveal". What follows for the site: the
  names are sent with the map; only the year stays hidden.
- **Palette**: Ink and wash first, Old atlas second. Replaced on 10
  December 2026 (Peter): no palette menu and no Old atlas; Ink and wash is
  the light theme, and a dark theme follows the device's setting, with a
  button to pick the other.
- **One repository**: `gaborpw/globeyear` (renamed from
  `globeyear-data`); the site goes in a `site/` folder.
- **Who does what**: Fable plans, runs and checks; coding goes to
  Opus 5.5 at extra-high effort.
- **Kept your own address** in the commits.
- **Rulings read and accepted** as written (Peter, 2 December 2026).

## 8. Left open on purpose

- Two territory names with no dated source: `Territory of Papua and New
  Guinea` (used from 1945) and `Saint Christopher-Nevis-Anguilla`.
- Whether the GPL on the old-era data reaches the site's own code. A
  legal question.
- Your email address is in all 74 commits on the branch and the 5
  already on GitHub. That matters once the repository is public.
- The release notes say the archive holds "the contents of dist/". It
  holds the modern maps and the licence only. One line to correct.
- Old-era map files are still named by their year (item 42).
- Once the data is public, anyone can match a served map to its year.
  The site plan already serves maps under random ids.
- The site should nudge the globe's rotation by a tiny amount, as a
  second guard for item 24.
- The domain `globeyear.com` looked unregistered. Not bought.
