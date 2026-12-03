# Older eras from Cliopatria: a proposal

Status: proposal for Peter, 2 December 2026. Nothing here is built into a
game mode. The loader, the counts and three sample maps exist; the game
mode waits for Peter's yes on the decisions in section 10.

## 1. In short

- Cliopatria gives far more maps than historical-basemaps: 172
  classical-ancient, 151 medieval and 116 early-modern distinct maps,
  against 16, 11 and 15 snapshots.
- It is CC BY 4.0: credit and a link, no share-alike. Using it instead of
  historical-basemaps takes third-party GPL data out of every file the
  site would serve.
- It leaves much more land blank. Before 1000 BC under 2% of the land
  holds a polity; in 1700 it is 44%. historical-basemaps names 26% to 96%
  of the land (over 60% from 2000 BC on), because it also names peoples
  and cultural regions.
- Spans are short (median 8, 6 and 3 years). With the score scaled to the
  era's width, a guess 100 years off in the classical-ancient era still
  scores 94. Section 5 proposes a pace based on how dense the maps are.
- Three sample maps compile in the modern format, under 350 KB, on the
  lattice, with every ring simple.

## 2. Source and licence

- Repository: https://github.com/Seshat-Global-History-Databank/cliopatria
- Release `v0.2.2`, published 2026-11-25. The release has no assets, so
  `sources.manifest.json` pins the files on the commit the tag names,
  `04b4e06bb4cce4f4834a057efbd23d4453619256`:
  - `cliopatria.geojson.zip`, 47,151,553 bytes, SHA-256
    `20d8e38baf8ea958d149883bc9b8e10f72c703bfdc79cb655b4fe16534c2f003`.
    Its git blob id matches the tag's tree. Inside is one file,
    `cliopatria.geojson`, 177,317,136 bytes (the "about 49 MB" in the
    research notes of 2 December is close to the zip's size, not the
    data's).
  - `LICENSE.md`, SHA-256
    `62ca7e92dee4ebe402372d5e64f87845de445a6c0e5d76fddb68b3e33739d1a6`.
- Licence: CC BY 4.0, read in two places: the repository's `LICENSE.md`
  and the Zenodo record of v0.2.2 (DOI 10.5281/zenodo.24518977, licence
  `cc-by-4.0`). It asks for credit, a link to the licence, and a note of
  changes. No share-alike, commercial use allowed.
- The data has 13,246 rows (not about 14,000), 1,644 names, years
  3400 BC to 2024.

### Credit line

To go on the credits page and in the release notes of any build that uses
it:

> Borders before 1880: Cliopatria v0.2.2, Seshat Global History Databank
> (Bennett et al., "Cliopatria - A geospatial database of world-wide
> political entities from 3400BCE to 2024CE", Scientific Data 12, 247,
> 2025, doi:10.1038/s41597-025-04516-9), CC BY 4.0
> (https://creativecommons.org/licenses/by/4.0/),
> https://github.com/Seshat-Global-History-Databank/cliopatria. Changed by
> Globeyear: clipped to Natural Earth's coastline, simplified, recoloured
> (colonies in their empire's colour) and grouped into maps; land with no
> recorded polity drawn from Natural Earth (public domain).

### The atlases behind it

- Neither the repository nor the paper says anything about the licences
  of the sources behind the shapes.
- The paper says the shapes come from 508 map images Andrew Tollefson
  made in 2014, redrawn by hand from "source maps, typically in bound
  volumes", checked against four general atlases (the Penguin Atlas of
  World History, Shepherd's Historical Atlas of 1926, Cassell's Atlas of
  World History, the Times Atlas of World History) and regional books
  listed in its Table 1.
- So the borders are redrawn, not copied files, and the dataset is
  released as CC BY 4.0 by its authors. Whether redrawing from in-copyright
  atlases leaves any claim is a legal question I cannot answer; it is the
  same kind of question historical-basemaps already raises. Not legal
  advice.

## 3. What the loader decides

`src/cliopatria.ts` loads the file. It refuses a malformed row with
`cliopatria row N: <Field> ...` (rows counted from 0, as `features` is),
never quoting the content.

### Rows

- **Plain POLITY rows** hold land in every year from FromYear to ToYear,
  both included. These are what the map draws.
- **Composites** (1,365 POLITY rows with a bracketed name and
  `Components`, 43 names such as `(Holy Roman Empire)`, `(Warring States
  China)`, `(Spanish Empire)`) are unions of their members. They are not
  drawn. Measured on the grid in the three sample years, composites and
  relations cover under 1,000 km2 that no plain polity covers (the test
  pins this), so nothing is lost.
- **RELATION rows** (377, all in four forms) are composites too and are
  not drawn.

### Ruler and the dependent tint

| Form | Rows | Ruler? |
|---|---|---|
| `(X subject to Y)` | 47 | X ruled by Y |
| `(X nominally subject to Y)` | 169 | no |
| `(Alliance between X and Y)` | 122 | no |
| `(Personal union of X with Y)` | 39 | no |

- Only "subject to" sets a ruler, so X takes the lighter tint of Y's
  colour and the reveal says "ruled by Y". The play file's `d` is 1 and
  the reveal's `ruler` is Y's name.
- "Nominally subject to" sets none, as the modern table gives no ruler to
  puppet and satellite states. Alliances and personal unions join two
  states that keep their own colours.
- The loader refuses two "subject to" relations giving one polity two
  rulers in overlapping years.
- In all of Cliopatria there are only six such pairs: Western Xia under
  Great Jin (1126 to 1226), Bohemia under the Holy Roman Empire (1202 to
  1452), Jaffna under Vijayanagara (1385 to 1501), Georgia under the
  Timurids (1395 to 1406), Qara Qoyunlu under the Timurids (1407 to 1467)
  and Brandenburg under the Holy Roman Empire (1422 to 1458). None of the
  three sample years has a dependent.

### Why composites give no ruler

The obvious rule, "a composite's member named like the composite is the
core and rules the rest", is wrong on the real data:

- `(Spanish Empire)` has members `Spanish Empire`, `Kingdom of Spain` and
  `Iberian Union`. The `Spanish Empire` polity is the colonies (7.08
  million km2 in 1700, centred in the Atlantic world); `Kingdom of Spain`
  is the homeland. The rule would make Spain a dependent of its colonies.
  Portugal and Britain are built the same way.
- `(Eighteen Kingdoms)`, `(Mahajanapadas)`, `(Anglo-Saxon England)` and
  `(Duchies of Poland)` have a member named like the composite, but their
  members were peers, not subjects.

So no rule reads empires from the composites. Since decision D1 a
reviewed table does it instead.

### The empires table (decision D1)

`data/cliopatria-realms.json` has one row for each of the 39 composites
that overlap the eras, so none is skipped unread:

- 17 are empires. Each names who rules, in which years, and which polities
  it rules: Spain, Portugal, Britain (and England before it), the Dutch
  Republic, the Batavian Republic and the Netherlands, the French monarchy
  and each French regime from 1792 to 1879, and Bahrain from 1861. A ruled
  polity is drawn in the lighter tint of its ruler's colour (`d` 1), and the
  reveal says "ruled by" the ruler.
- 22 are peers with no ruler: leagues, partitions among heirs, warring
  states, taifas, unions of crowns, the Holy Roman Empire, and France's and
  England's medieval fiefs, which kept their own lords (as "nominally
  subject to" does). Phoenicia's colonies are here too: no source I could
  open says Tyre governed them.
- A ruler must hold land in every year it rules: Cliopatria has no
  Kingdom of Portugal from 1582 to 1639, so the Iberian Union rules
  Portugal's colonies then, and no Kingdom of England from 1653 to 1661,
  so the Commonwealth rules the English colonies.
- Nine colonies that Cliopatria leaves out of their composite are added,
  each named in the row's note: English Colonial Empire after 1708, Colony
  of Natal, New Netherland, the Dutch Gold Coast after 1795, the
  Netherlands Antilles, French India after 1814, First French colonial
  empire, French Louisiana and New Caledonia.
- Left alone: Danish and Swedish posts (no composite; none larger than
  about 3,000 km2), the Trucial States (protected only from 1892) and Bahrain before
  1861 (Cliopatria puts it in the British Empire from 1783; Britannica
  dates its British protection from 1861).
- The loader refuses a polity with two rulers in one year (from two rows,
  or from a row and a "subject to" relation) and a ruler that is itself
  ruled. The fact tests (`test/facts/cliopatria-empires.test.ts`) pin
  Madrid, Mexico City, Lima, Lisbon, Rio, Luanda, London, Boston, Bombay,
  Quebec, Cape Town, Paris and Guadeloupe in 1700 and 1800.
- Each row has a note and a source. The sources are Britannica pages,
  read in a browser on 3 December 2026 (its pages refuse automated reads);
  the peer rows cite Cliopatria's own composites.

### Overlaps

- Plain polities rarely overlap. The largest overlap between two
  polities found in any year of each era:
  - classical-ancient: 79,136 km2 in 443 (Western Roman Empire and the
    Burgundian Kingdom);
  - medieval: 11,218 km2 in 1363 (Holy Roman Empire Minor States and the
    Swiss Confederation);
  - early modern: 61,730 km2 in 1556 (Kingdom of France and House of
    Bourbon).
- Each is a smaller polity lying inside a larger one, so "the smaller
  keeps the land", the rule the snapshot compiler already uses, gives the
  answer a historian would. I kept it.

### Years

- Cliopatria counts a year 0. No row ends at -1 or starts at 0, so its -1
  and 0 are always the same world. Globeyear's 1 BC reads that world and
  every other year reads as it is. The loader refuses a row that would
  split them.
- The site's `distance()` subtracts years, so a guess across 1 BC and AD 1
  is counted one year too far. Work item 7.

## 4. Distinct maps per era

`src/cliopatria-spans.ts`. Cliopatria has no fixed atoms, so each year is
painted on a 0.1 degree grid (`src/raster.ts`; Cliopatria's own areas
agree with the grid's to 0.4% on average). A new map starts when a
connected piece of land of at least 3,000 km2 has passed from one holder
(name and ruler) to another since the span began. "Frames" are the years
in which any row starts or ends: the only years the world can change.

### Counts

| Era | Years | Frames | Maps |
|---|---|---|---|
| 3000 BC to 499 | 3,499 | 178 | 172 |
| 2500 BC to 499 | 2,999 | 176 | 170 |
| 500 to 1491 | 992 | 151 | 151 |
| 1492 to 1879 | 388 | 116 | 116 |

With a larger limit:

| Era | 10k km2 | 30k | 100k |
|---|---|---|---|
| From 3000 BC | 171 | 167 | 144 |
| From 2500 BC | 169 | 165 | 144 |
| Medieval | 151 | 151 | 144 |
| Early modern | 116 | 116 | 115 |

Other ancient starts (maps to 499, and polities in the first year): 2000
BC 165 (5 polities), 1500 BC 159 (10), 1000 BC 151 (11), 500 BC 138 (44).
3000 BC has 4 polities, 2500 BC has 3.

### Span lengths

| Era | Shortest | Longest | Median |
|---|---|---|---|
| From 3000 BC | 284 BC, 1 yr | 3000 to 2701 BC | 8 yrs |
| From 2500 BC | 284 BC, 1 yr | 2500 to 2301 BC | 7 yrs |
| Medieval | 626, 1 yr | 1152 to 1168 | 6 yrs |
| Early modern | 1762, 1 yr | 1556 to 1563 | 3 yrs |

One-year spans: 12, 12, 13 and 21.

### Does 3,000 km2 suit ancient data?

Yes, and it hardly matters. Cliopatria changes only in its frame years,
and nearly every frame is a real change: dynasties replaced, conquests,
polities appearing. In two changes I checked by hand (1000 to 1010 and
1206 to 1216), holder changes under 3,000 km2 added up to 27,000 and
50,000 km2, against 2.0 and 5.7 million km2 of change in all, so the
frames are not retrace noise. Even at 100,000 km2 the counts fall only to
144, 144 and 115. The paper says that, with rare exceptions, polities
occupy at least 5,000 km2 and last at least 50 years, which matches.

### Recommended cut-offs

Keep `data/eras.json`'s bounds: 3000 BC, 500, 1492, 1880.

- Starting at 2500 BC gains nothing measurable: the world is as empty
  (0.2% of land held against 0.1%, 3 polities against 4) and it loses two
  maps.
- If the earliest maps feel too empty in play, 1000 BC is the next real
  step (151 maps, 11 polities in the first year).

## 5. Scoring

The existing curve: 100 inside the span, else
`100 * e^(-distance / (0.5 * width))`.

| Years off | Ancient | Medieval | Early mod. |
|---|---|---|---|
| 5 | 100 | 99 | 97 |
| 25 | 99 | 95 | 88 |
| 50 | 97 | 90 | 77 |
| 100 | 94 | 82 | 60 |
| 250 | 87 | 60 | 28 |

Widths: 3,500, 992 and 388 years. The modern era (1945 to 2025, 46 maps by the README's count)
for comparison: 5 off scores 88, 25 off 54.

The problem: the curve was set when older eras had a snapshot each
century. Cliopatria's maps are dense, so a player can be many maps away
and still score in the 90s. In the modern era the score falls to 37 at
about 23 maps away; under the width rule that happens about 86 maps away
in the ancient era, 75 in the medieval and 58 in the early modern.

A pace from map density (37 points at about 23 maps away, as in the
modern era) would give:

| Years off | Ancient | Medieval | Early mod. |
|---|---|---|---|
| 5 | 99 | 97 | 94 |
| 25 | 95 | 85 | 72 |
| 50 | 90 | 72 | 52 |
| 100 | 81 | 52 | 27 |
| 250 | 59 | 19 | 4 |

Paces: 468, 151 and 77 years (0.13, 0.15 and 0.20 of the width). The
curve's shape stays the same; only the one constant per era changes, as
section 7 of the design allowed.

## 6. Puzzle picking

- The pool is the span starts: years where the map changed.
- Two maps a few years apart can look nearly the same. A minimum gap
  between puzzle years removes that, at a cost (maps kept, taking the
  earliest first):

| Gap (yrs) | Ancient | Medieval | Early mod. |
|---|---|---|---|
| 0 | 172 | 151 | 116 |
| 5 | 128 | 117 | 58 |
| 10 | 101 | 76 | 33 |
| 25 | 61 | 37 | 15 |
| 50 | 45 | 19 | 8 |

- The design already orders the daily puzzles as a shuffle through every
  map. Applying the gap only between consecutive days (never two days in a
  row closer than N years) keeps every map in the pool and still avoids
  near-repeats. That is my recommendation (section 10, decision C).

## 7. Blank regions and estimated borders

Land holding a polity, as a share of land outside Antarctica:

| Era | First year | Last span | Over the era |
|---|---|---|---|
| From 3000 BC | 0.1% | 17.0% | 4.3% |
| Medieval | 17.3% | 30.7% | 23.8% |
| Early modern | 30.8% | 71.5% | 44.5% |

Blank share by region, over the era's years:

| Region | Ancient | Medieval | Early mod. |
|---|---|---|---|
| Americas, Oceania | 99.9% | 99.4% | 76.8% |
| Africa | 97.8% | 92.2% | 85.5% |
| Europe, ex-USSR | 96.3% | 61.4% | 19.8% |
| Asia, Middle East | 85.1% | 30.2% | 18.2% |

Countries of 100,000 km2 or more that are at least 99% blank for the whole
era:

- Classical-ancient: 59, among them Canada, the United States, Brazil,
  Australia, Argentina, DR Congo, Greenland, Indonesia, Japan, Finland and
  Iceland.
- Medieval: 36, among them Canada, Brazil, Australia, Argentina,
  Greenland, South Africa, Colombia, Bolivia, Tanzania, Venezuela and
  Madagascar.
- Early modern: 8: Namibia, Zambia, Central African Republic, Botswana,
  Papua New Guinea, Zimbabwe, Congo and Malawi.

For comparison, historical-basemaps' named land in the same years
(historical-basemaps first, then Cliopatria): 2000 BC 83.6% and 0.8%;
500 BC 79.8% and 6.0%; 1000 73.2% and 21.7%; 1492 85.1% and 30.8%; 1700
70.8% and 44.4%; 1879 84.7% and 71.5%. Much of historical-basemaps' named
land is peoples and cultural areas, not states.

How to draw blank land:

- The samples draw Natural Earth's land (public domain, already pinned)
  as neutral land under the polities (`withLandBase`). The site already
  says borders are approximate; the reveal for blank land can say "no
  state recorded here".
- Coastlines disagree: Cliopatria's shapes were smoothed to about 0.07
  degrees from a different base map. Polity land lying on Natural Earth's
  sea: 116,613 km2 in 200 BC, 385,894 km2 in 1000, 1,052,594 km2 in
  1700. Clipping the polities to Natural Earth's land would give one
  coastline (work item 4).
- Estimated borders for blank regions (peoples, chiefdoms) are not in
  Cliopatria. Filling them would mean either historical-basemaps (GPL) or
  our own researched shapes; neither is proposed now.

## 8. The sample maps

`node scripts/cliopatria-report.ts <outDir> <previewDir>` compiled three
years with the snapshot compiler, in the same play and reveal format as
the modern maps:

| Year | Polities | Shapes | Kept | Bytes |
|---|---|---|---|---|
| 200 BC | 39 | 40 | 10% | 264,697 |
| 1000 | 126 | 127 | 10% | 289,204 |
| 1700 | 104 | 105 | 10% | 315,653 |

Shapes are the polities plus one neutral land shape. Every file is under
350,000 bytes, nothing was left out or covered, no part was dropped, and
the arcs are the lattice's integers. `test/cliopatria-maps.test.ts`
checks each ring is simple and runs the horizon probes the snapshot files
get. Previews (d3-geo orthographic, two globes each, as SVG and PNG) are
written to the preview folder as `era-ancient`, `era-medieval` and
`era-early-modern`.

## 9. Can historical-basemaps be dropped?

Yes, once a Cliopatria mode is approved.

| | historical-basemaps | Cliopatria |
|---|---|---|
| Licence | GPL-3.0 | CC BY 4.0 |
| Maps, 3000 BC to 1879 | 42 | 439 |
| Land named | 26% to 96% | 0.1% to 72% |
| Border grade | 1 to 3 | none |
| Review | one author | Seshat review |

- What it removes: the third-party GPL data in `dist/snapshots/`, and
  with it the open question in design section 5 about GPL reaching the
  served files. The repository's own code stays GPL-3.0 by choice.
- What it costs: the named peoples and cultural regions that fill
  historical-basemaps' blank land, and its precision grades.
- Until a mode ships, nothing changes: no game mode uses
  `dist/snapshots/`, and it is not in the release archive.

## 10. Decisions for Peter

**A. Data source for the older eras**
1. (Recommended) Cliopatria only; drop historical-basemaps when the mode
   ships. Gets 439 maps and no third-party GPL; costs blank land.
2. Cliopatria for states, historical-basemaps for blank land. Gets fuller
   globes; keeps GPL in served files and two coastlines to reconcile.
3. Keep historical-basemaps only. No new work; 42 maps, GPL stays.

**B. Score pace**
1. (Recommended) From map density: 468, 151 and 77 years. Gets the same
   feel per map as the modern era; costs one constant per era to explain.
2. The width rule as decided (0.5 of the width). No change; costs scores
   bunching in the 90s.

**C. Puzzle picking**
1. (Recommended) Every map in the pool; no two consecutive days closer
   than 10 years. Keeps 172, 151 and 116 maps.
2. A hard minimum gap of 10 years. Fewer near-twins anywhere; pools fall
   to 101, 76 and 33.

**D. Empires**
1. (Recommended) A reviewed table naming, for each empire composite, the
   polity that rules its colonies (Kingdom of Spain for the Spanish
   Empire, and so on). Empires read as empires; costs about 40 rows of
   checked judgement.
2. No table: only Cliopatria's six "subject to" pairs tint. No work;
   colonies show as separate colours.

**E. Ancient start**
1. (Recommended) Keep 3000 BC. 172 maps; the earliest are nearly empty.
2. 1000 BC. 151 maps, fewer near-empty globes.

**Peter's answers, 2 December 2026:** A1, Cliopatria only (historical-basemaps
is dropped when the mode ships); B1, the score pace from map density.

**Peter's answers, 3 December 2026:**

- C, in his words: "the years thing we should base on how many maps we
  have ... base it off the map difference". Read as: every map stays in the
  pool, and the gap between two consecutive days is counted in maps (places
  in the era's ordered list of spans), not in years. The schedule itself is
  site work (item 8); section 6 proposes the default number of maps.
- D1: the reviewed empires table (`data/cliopatria-realms.json`), so
  colonies take their empire's colour, with the "ruled by X" reveal and
  the lighter tint.
- E2: the ancient era starts at 1000 BC, not 3000 BC. `data/eras.json` and
  every count, pace and table here follow.
- The go-ahead for items 1 to 6 of the work list (the data build). Items 7
  and 8 (site) and 9 (dropping historical-basemaps) are separate pull
  requests.

## 11. Work list for the game mode

Items 1 to 6 are done on the `data/cliopatria` branch (pull request 14).

1. Done. `npm run build` writes `dist/eras/<era>/` (play, reveal, index
   with spans and clues) with the land base; the index names the source,
   commit, licence and the credit. How: README, "What the build writes".
2. Done. Map ids are hashed from the world (the live rows with their
   rulers), so a world that returns keeps its id.
3. Done. Section 3, "The empires table".
4. Done. Polities are clipped to Natural Earth's land: the mosaic drops
   every piece on its sea, and thin strips between the two coastlines go
   to the neighbouring polity. `test/eras.test.ts` requires that no map
   puts more than 1,000 km2 of polity land more than one 0.1 degree cell
   out to sea (the built maps put at most 86 km2; Cliopatria's own shapes
   up to 1,515 km2 more than three cells out). Polity land on the sea
   right along the coast remains, as on every simplified coast: about a
   fifth of what Cliopatria's own coastline puts there.
5. Done. Up to three "Name (from to to)" clues per span, chosen as the
   modern ones; years as Cliopatria has them, "AD" when the other end is
   BC, "until" or "since" where a name reaches the data's first or last
   year.
6. Done for the data: the release archive holds `eras/` with Cliopatria's
   `LICENSE.md` and `CREDITS.md`, the release notes carry the credit line,
   and the README says so. The credits page is the site's (item 7).
7. Site: an era picker, the slider bounded by the era, BC years shown as
   BC, the score pace per era (decision B), the credits page, and
   `distance()` counting across 1 BC and AD 1 without a year 0.
8. Daily schedule per era (decision C, section 6), generated on the server
   like the modern one.
9. Drop historical-basemaps (decision A): manifest entries, loader,
   compiler, tests, README and `dist/snapshots/`. A separate pull request.

## 12. Not verified

- Historical accuracy of any Cliopatria border or date: I checked the
  data's structure and consistency, not history.
- The licence position of the atlases behind Tollefson's images.
- How the maps look on the site's real globe: the previews are my own
  renders of the play files, not the site.
- The empires table's judgements, row by row (section 3). Least sure:
  the Iberian Union ruling Portugal's colonies from 1582 to 1639 (Portugal
  kept its own officials at first), Bahrain from 1861 (other sources say
  1880 or 1892), and Phoenicia's colonies left without a ruler.
- The clues' years are Cliopatria's rows, not checked against history.
- The density-based pace: computed, not play-tested.
- The 0.1 degree grid's error on small or thin changes near 3,000 km2.

## Sources

- Cliopatria repository, README and LICENSE.md at commit `04b4e06`:
  https://github.com/Seshat-Global-History-Databank/cliopatria (read with
  the GitHub API)
- Cliopatria release notes, v0.0.0 to v0.2.2:
  https://github.com/Seshat-Global-History-Databank/cliopatria/releases
  (GitHub API)
- Zenodo record v0.2.2: https://doi.org/10.5281/zenodo.24518977 (read
  through the Zenodo API, record 24518977; the page itself not opened)
- Bennett et al. 2025, Scientific Data 12, 247:
  https://doi.org/10.1038/s41597-025-04516-9 (nature.com refused the
  automated read; full text read through the Europe PMC API, PMC11822181;
  the page https://europepmc.org/article/PMC/PMC11822181 itself not
  opened)
- Numbers: `node scripts/cliopatria-report.ts`, run 2 December 2026 on
  the pinned file.
