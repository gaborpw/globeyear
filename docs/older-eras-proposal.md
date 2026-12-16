# Older eras from Cliopatria: a proposal

Status: proposal for Peter, 2 December 2026; his decisions are in section
10 (A and B on 2 December, C, D and E on 3 December). The data build is
done (work items 1 to 6, section 11): `npm run build` writes the three
eras into `dist/eras/` and the release carries them. The site's half
(era picker, BC years, pace, schedule) and dropping historical-basemaps
are separate pull requests. Numbers here are for the eras as decided:
1000 BC to 499, 500 to 1491, 1492 to 1879, with the empires table.

## 1. In short

- Cliopatria gives far more maps than historical-basemaps: 151
  classical-ancient (from 1000 BC), 151 medieval and 116 early-modern
  distinct maps, against 13, 11 and 15 snapshots.
- It is CC BY 4.0: credit and a link, no share-alike. Using it instead of
  historical-basemaps takes third-party GPL data out of every file the
  site would serve.
- It leaves much more land blank. In 1000 BC 1.2% of the land holds a
  polity; in 1700 it is 44%. historical-basemaps names 62% to 96% of the
  land, because it also names peoples and cultural regions.
- Spans are short (median 6, 6 and 3 years). With the score scaled to the
  era's width, a guess 100 years off in the classical-ancient era still
  scores 88. The pace from map density (decision B1) is 228, 151 and 77
  years.
- All 418 maps compile in the modern format, under 350,000 bytes, on the
  lattice, with every ring simple, clipped to Natural Earth's coastline,
  and with colonies in their empire's colour.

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
> (colonies in their empire's colour), with some names corrected, and
> grouped into maps; land with no recorded polity drawn from Natural Earth
> (public domain).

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
- A relation rules only while its ruler holds land. Cliopatria draws the
  Holy Roman Empire as a polity only until 1259 (and 1619 to 1621), so
  Bohemia is tinted in its colour from 1202 to 1259 and reads as itself
  from 1260, as do Brandenburg and every other member of the Empire (the
  empires table treats them as keeping their own lords). Naming the
  Empire as ruler later would need a polity that holds land in its name,
  and Cliopatria has none; before this, medieval maps tinted Bohemia and
  Brandenburg in the colour of an owner they did not draw.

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

### The corrections table (Peter, 15 December 2026)

Names are on the globe and in the clues, so a name on land before that
state existed misleads the player. `data/cliopatria-corrections.json` has
one row for each source row whose name is corrected:

| Source row | Years | Cliopatria | Corrected |
|---|---|---|---|
| 441 | 331 to 327 BC | Ptolemaic Kingdom | Macedonian Empire |
| 457 | 326 to 324 BC | Ptolemaic Kingdom | Macedonian Empire |
| 473 | 318 to 316 BC | Seleucid Empire | Seleucus |

- The first two are Alexander's conquests. Ptolemy became satrap of Egypt
  in 323 BC, after Alexander's death, and king in 305 BC. The land joins the
  Macedonian homeland, which Cliopatria draws as a row of its own.
- The third is Seleucus's satrapy of Babylonia. His empire is counted from
  312 or 309 BC. It is named for him, as Cliopatria names the land of
  Perdiccas, Laomedon and Polyperchon.
- Only names change. Borders, years and the number of maps are the
  source's. The three maps get new ids, and the index aliases the old ones.
- Each row has a note and at least two sources, opened on 15 December 2026.
  The loader refuses a row whose source name or years are not the ones
  written down, so a new Cliopatria release cannot rename the wrong land.
- Seen between 340 and 300 BC and left as they are: "Kingdom of Lysimachus"
  from 323 BC (he held Thrace, but was not yet king), "Ptolemaic Kingdom"
  from 307 BC (about two years before the title), and Persia as Achaemenid
  until 327 BC (Alexander reached Persepolis in January 330 BC; a matter of
  borders and years, not of a name).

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

With the empires table, whose ruler changes are frames too:

| Era | Years | Frames | Maps |
|---|---|---|---|
| 1000 BC to 499 | 1,499 | 157 | 151 |
| 500 to 1491 | 992 | 151 | 151 |
| 1492 to 1879 | 388 | 116 | 116 |

With a larger limit:

| Era | 10k km2 | 30k | 100k |
|---|---|---|---|
| Ancient | 150 | 146 | 131 |
| Medieval | 151 | 151 | 144 |
| Early modern | 116 | 116 | 115 |

Before decision E2 the ancient era ran from 3000 BC: 172 maps, 21 more,
the earliest with 4 polities on an almost empty globe.

### Span lengths

| Era | Shortest | Longest | Median |
|---|---|---|---|
| Ancient | 284 BC, 1 yr | 1000 to 901 BC | 6 yrs |
| Medieval | 626, 1 yr | 1152 to 1168 | 6 yrs |
| Early modern | 1762, 1 yr | 1556 to 1563 | 3 yrs |

One-year spans: 12, 13 and 21.

### Does 3,000 km2 suit ancient data?

Yes, and it hardly matters. Cliopatria changes only in its frame years,
and nearly every frame is a real change: dynasties replaced, conquests,
polities appearing. In two changes I checked by hand (1000 to 1010 and
1206 to 1216), holder changes under 3,000 km2 added up to 27,000 and
50,000 km2, against 2.0 and 5.7 million km2 of change in all, so the
frames are not retrace noise. Even at 100,000 km2 the counts fall only to
131, 144 and 115. The paper says that, with rare exceptions, polities
occupy at least 5,000 km2 and last at least 50 years, which matches.

### Cut-offs (decision E2)

`data/eras.json` holds the bounds: 1000 BC to 499, 500 to 1491, 1492 to
1879. The ancient era starts at 1000 BC (Peter, 3 December 2026), when 11
polities hold land, instead of 3000 BC, when 4 did. The three
historical-basemaps snapshots before 1000 BC left the manifest with it.

## 5. Scoring

The existing curve: 100 inside the span, else
`100 * e^(-distance / (0.5 * width))`.

| Years off | Ancient | Medieval | Early mod. |
|---|---|---|---|
| 5 | 99 | 99 | 97 |
| 25 | 97 | 95 | 88 |
| 50 | 94 | 90 | 77 |
| 100 | 88 | 82 | 60 |
| 250 | 72 | 60 | 28 |

Widths: 1,500, 992 and 388 years (the next era's first year minus this
one's, as the site counts). The modern era (1945 to 2025, 46 maps by the README's count)
for comparison: 5 off scores 88, 25 off 54.

The problem: the curve was set when older eras had a snapshot each
century. Cliopatria's maps are dense, so a player can be many maps away
and still score in the 90s. In the modern era the score falls to 37 at
about 23 maps away; under the width rule that happens about 76 maps away
in the ancient and medieval eras and 58 in the early modern.

The pace from map density (decision B1: 37 points at about 23 maps away,
as in the modern era; pace = width x 23 / maps) gives:

| Years off | Ancient | Medieval | Early mod. |
|---|---|---|---|
| 5 | 98 | 97 | 94 |
| 25 | 90 | 85 | 72 |
| 50 | 80 | 72 | 52 |
| 100 | 64 | 52 | 27 |
| 250 | 33 | 19 | 4 |

Paces: 228, 151 and 77 years (0.15, 0.15 and 0.20 of the width; the
ancient pace was 468 when the era began in 3000 BC). The
curve's shape stays the same; only the one constant per era changes, as
section 7 of the design allowed.

## 6. Puzzle picking

- The pool is every map of the era: each span's first year (decision C
  keeps every map).
- Two maps one or two places apart in the era's list can look nearly the
  same: they differ by one or two changes of 3,000 km2 or more.
- Decision C counts the gap between two consecutive days in maps (places
  in the era's ordered list of spans), not in years. The table gives, for
  a gap of N maps, the median years between two maps N apart and what a
  guess of yesterday's answer would score today at that distance (pace
  above):

| Gap (maps) | Ancient | Medieval | Early mod. |
|---|---|---|---|
| 1 | 6 yrs, 97 | 6 yrs, 96 | 3 yrs, 96 |
| 2 | 14, 94 | 13, 92 | 7, 91 |
| 3 | 21, 91 | 20, 88 | 10, 88 |
| 5 | 33, 87 | 34, 80 | 17, 80 |
| 8 | 50, 80 | 54, 70 | 29, 69 |
| 10 | 64, 76 | 68, 64 | 36, 63 |
| 15 | 100, 64 | 100, 52 | 58, 47 |
| 23 | 169, 48 | 140, 40 | 82, 34 |

- Proposed default: 5 maps. No two days in a row are fewer than 5 maps
  apart, so at least five visible changes lie between them (a median of
  17 to 34 years), and the near-twins one to three maps apart never meet.
  It costs little: a shuffle of 116 to 151 maps meets it with a few
  swaps, and it rules out only the 9 maps around yesterday's (6 to 8% of
  the pool), so yesterday's answer tells a player little about today's.
  A larger gap tells more: at 10 maps it rules out 19 maps (13 to 16%), at
  23 maps 45 (30 to 39%).
- The schedule itself is site work (work item 8).
- For the record, the old rule in years (maps kept with a hard minimum
  gap, taking the earliest first): 5 years keeps 107, 117 and 58; 10
  years 80, 76 and 33; 25 years 42, 37 and 15.

## 7. Blank regions and estimated borders

Land holding a polity, as a share of land outside Antarctica:

| Era | First year | Last span | Over the era |
|---|---|---|---|
| Ancient | 1.2% | 17.0% | 9.1% |
| Medieval | 17.3% | 30.7% | 23.8% |
| Early modern | 30.8% | 71.5% | 44.5% |

Blank share by region, over the era's years:

| Region | Ancient | Medieval | Early mod. |
|---|---|---|---|
| Americas, Oceania | 99.7% | 99.4% | 76.8% |
| Africa | 96.1% | 92.2% | 85.5% |
| Europe, ex-USSR | 91.3% | 61.4% | 19.8% |
| Asia, Middle East | 68.4% | 30.2% | 18.2% |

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
(historical-basemaps first, then Cliopatria): 1000 BC 95.7% and 1.2%;
500 BC 79.8% and 6.0%; 1000 73.2% and 21.7%; 1492 85.1% and 30.8%; 1700
70.8% and 44.4%; 1879 84.7% and 71.5%. Much of historical-basemaps' named
land is peoples and cultural areas, not states.

How to draw blank land:

- The build draws Natural Earth's land (public domain, already pinned) as
  neutral land under the polities. The site already says borders are
  approximate; the reveal for blank land can say "no state recorded here".
- Coastlines disagree: Cliopatria's shapes were smoothed to about 0.07
  degrees from a different base map. Its polity land lying on Natural
  Earth's sea: 116,613 km2 in 200 BC, 385,894 km2 in 1000, 1,052,594 km2
  in 1700. The build clips every polity to Natural Earth's land, so the
  maps have one coastline (work item 4, section 11).
- Estimated borders for blank regions (peoples, chiefdoms) are not in
  Cliopatria. Filling them would mean either historical-basemaps (GPL) or
  our own researched shapes; neither is proposed now.

## 8. The built maps

`npm run build` compiles all 418 maps (about 3 minutes on a laptop for the
whole build, modern maps and snapshots included). Largest play files:
248,496, 325,213 and 349,886 bytes; every one under 350,000. Each map is
simplified by the first of 60, 50, 40, 30, 20, 15 and 10 percent that
fits; none needed less than 50%. Nothing of 3,000 km2 or more is left
out (the build stops if it is), and no group at all was left out.
`dist/eras/` is 116 MB; the release archive grows from about 5 MB to
37 MB.

`node scripts/cliopatria-report.ts <outDir> <previewDir> [distDir]`
draws three of the built play files as two orthographic globes each (SVG
and PNG, d3-geo), as `era-ancient`, `era-medieval` and `era-early-modern`:

| Year | Map's years | Shapes | Ruled | Bytes |
|---|---|---|---|---|
| 200 BC | 202 to 198 BC | 40 | 0 | 241,258 |
| 1000 | 1000 to 1002 | 127 | 0 | 305,547 |
| 1700 | 1700 to 1701 | 105 | 10 | 344,650 |

Shapes are the polities plus one neutral land shape. `test/eras.test.ts`
checks every file: the format, the lattice, every ring simple, the
horizon probes on the first, a middle and the last map of each era, the
coastline clip, colours of touching owners, the index and the clues.

## 9. Can historical-basemaps be dropped?

Yes, once a Cliopatria mode is approved.

| | historical-basemaps | Cliopatria |
|---|---|---|
| Licence | GPL-3.0 | CC BY 4.0 |
| Maps, 1000 BC to 1879 | 39 | 418 |
| Land named | 62% to 96% | 1.2% to 72% |
| Border grade | 1 to 3 | none |
| Review | one author | Seshat review |

- What it removes: the third-party GPL data in `dist/snapshots/`, and
  with it the open question in design section 5 about GPL reaching the
  served files. The repository's own code stays GPL-3.0 by choice.
- What it costs: the named peoples and cultural regions that fill
  historical-basemaps' blank land, and its precision grades.
- Today: no game mode uses `dist/snapshots/`, and it is not in the
  release archive. Nothing in the archive or on the site is built from
  historical-basemaps; the site's Credits page still names it (text and a
  link, no data), which the site pull request should change.

## 10. Decisions for Peter

**A. Data source for the older eras**
1. (Recommended) Cliopatria only; drop historical-basemaps when the mode
   ships. Gets 439 maps (418 from 1000 BC) and no third-party GPL; costs
   blank land.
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

With E2, B1's paces become 228, 151 and 77 years (section 5).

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
- Cliopatria's LICENSE.md, read again at the pinned commit through the
  GitHub API on 3 December 2026: unchanged (same SHA-256 as the manifest).
- Empires table (section 3), Britannica pages read in a browser on 3
  December 2026 (automated reads are refused): Viceroyalty of New Spain
  (https://www.britannica.com/place/Viceroyalty-of-New-Spain); history of
  Portugal, Union of Spain and Portugal 1580-1640
  (https://www.britannica.com/topic/history-of-Portugal/Union-of-Spain-and-Portugal-1580-1640);
  American colonies (https://www.britannica.com/topic/American-colonies);
  East India Company (https://www.britannica.com/topic/East-India-Company);
  history of Bahrain (https://www.britannica.com/topic/history-of-Bahrain);
  Dutch East India Company
  (https://www.britannica.com/topic/Dutch-East-India-Company); Ghana,
  contact with Europe
  (https://www.britannica.com/place/Ghana/Contact-with-Europe-and-its-effects);
  New France (https://www.britannica.com/place/New-France); Puducherry
  (https://www.britannica.com/place/Puducherry-union-territory-India);
  Lebanon, Phoenicia as a colonial and commercial power
  (https://www.britannica.com/place/Lebanon/Phoenicia-as-a-colonial-and-commercial-power).
  Natal (annexed 1843, a separate colony from 1856) and the Gulf truces
  (1820, 1853, exclusive agreement 1892) from Britannica's Natal and
  United Arab Emirates history pages.
- Numbers: `node scripts/cliopatria-report.ts`, run 3 December 2026 on
  the pinned file with the empires table and the built maps.
