# globeyear-data

Compiles historical world-border maps (1945 to the last full year) for a daily
"guess the year of this globe" game. The output is one simplified border map per year.

The game's website lives in `site/`: a Next.js app with its own `package.json` and its own CI workflow (`.github/workflows/site.yml`), apart from the data build here at the root. `site/README.md` says how to run it. The design and the build plans are in `docs/superpowers/`.

## Sources and licences

Each source keeps its own licence. Licences checked on 2026-12-01: Natural Earth on its terms-of-use page, CShapes on its own page, historical-basemaps on GitHub's licence record for the repository, and Historical National Boundaries on the University of Minnesota repository's record for the dataset.

- [Natural Earth](https://www.naturalearthdata.com/) v5.1.2: public domain (its terms of use: free for personal, educational and commercial use, no permission or credit needed). Used for every border from 1945 to today, by joining its countries and provinces.
- [historical-basemaps](https://github.com/aourednik/historical-basemaps) by A. Ourednik: GPL-3.0, pinned to commit `2bc211ee968eef5706857a171e68c199ae47c80f` (its `LICENSE` is fetched beside the data). Used only for the years before 1880: 42 world snapshots, from 3000 BC to 1879, are fetched, checked against their SHA-256 and compiled into `dist/snapshots/`. Its five older snapshots (123000 BC to 4000 BC) belong to no era and are left out. This data is GPL-3.0, so the files built from it (`dist/snapshots/`) are GPL-3.0 too. Its borders before 1880 are historians' estimates, each drawn with a precision grade. No game mode uses these files yet.
- [Historical National Boundaries](https://conservancy.umn.edu/handle/11299/227302), University of Minnesota: CC BY 3.0 US. Read as a cross-check only; its shapes are not copied.
- [CShapes 2.0](https://icr.ethz.ch/data/cshapes/): CC BY-NC-SA 4.0 (non-commercial). Deliberately not used: never downloaded, copied or committed.
- This repository's own work (the periods table and the build scripts) is GPL-3.0 (see `LICENSE`).

## Usage

Needs Node 24 (`.nvmrc`). Scripts run with Node 24 directly (its built-in TypeScript support).

```sh
npm ci --ignore-scripts   # the same install CI and the release use: no package runs code while installing
npm run fetch   # download the source datasets into sources/
npm run build   # compile the play maps, reveals and index into dist/
npm run check   # typecheck and run the tests
```

`npm run fetch` downloads the pinned Natural Earth files and the 42 snapshot files and checks each against
the SHA-256 in `sources.manifest.json`; a file already present and matching is skipped.
In a sandbox whose network goes through a proxy, Node's `fetch` ignores the proxy
unless told to: run `NODE_USE_ENV_PROXY=1 npm run fetch`.

Borders are approximate and drawn for world scale.

## Changing a border

Every border comes from one table, `data/periods.csv`: a row says which polity held which pieces of land (atoms) from one day to another, under which ruler, with the page that shows the date. The columns are `polity,name,start,end,ruler,atoms,source,source_kind,note`. The rules for every column are in [`docs/conventions.md`](docs/conventions.md). Read the part that matches your change first.

1. Run `npm ci --ignore-scripts` and `npm run fetch` once. The checks need the source files, and without them most of them are skipped.
2. Open `data/periods.csv` and find the row. To move a border, end the old row the day before the new one starts: a change on 1961-12-19 is `end` 1961-12-18 on the old row and `start` 1961-12-19 on the new one, with no gap and no overlap.
3. Put the page that shows the date in `source`, set `source_kind`, and say in `note` what the page says. Do not write a date you have not seen on a page.
4. Run `npm run check`. It typechecks and runs every test. It fails with one of these:
   - `line N: ...` is the table loader. A row has a wrong column count, a bad date, a bad slug, a source that is not allowed, or a ruler no row has.
   - A list of lines like `1962 A0:XYZ unclaimed` or `1962 A0:XYZ claimed-twice a,b` is the coverage gate. On every 31 December from 1945, every atom must have exactly one holder. `unclaimed` means a gap between two rows, and `claimed-twice` means two rows overlap. The year and the atom id tell you where to look. `node scripts/list-atoms.ts <word>` finds an atom id.
   - A test in `test/facts/` fails with the polity or name it expected. Those tests pin dates checked against a source. If your source is right, change the test in the same commit.
5. Run `npm run build`. It prints how many distinct maps, answer spans and snapshots it wrote (today 46 maps and 42 snapshots), and the states it left out for being too small. A border change usually changes some map ids and the clues of the years it touches. If a play file goes over its size limit, the build stops and says so.
6. To publish, open a pull request. When CI is green and it is merged, push a new tag as the Releases section below says. The game's site then pins the new tag and checksum.

## What the build writes

`npm run build` writes four kinds of file under `dist/` (git-ignored). Each distinct map (a run of years that looks the same on a globe) gets two:

- `dist/maps/<id>.play.json`: the shapes of that map as TopoJSON (one object, `w`), one geometry per polity, name and ruler (all the land one state held under one name and one ruler is one shape), each with only `c` (colour 0 to 7, or 8 for land nobody holds) and `d` (1 for land ruled by another state). The play file carries no names, years or ids, so a player cannot read the answer from it. Every play file is under 350,000 bytes.
- `dist/maps/<id>.reveal.json`: `{ "names": [{ "name", "ruler" }] }`, in the same order as the play file's geometries, shown only after a guess. Names are those of the last year the map is on screen.
- `dist/index.json`: era, first and last year, and every answer span with its map id and up to three clues.

The play files' order is shuffled with a seed taken from the map id, so it tells nothing and is the same on every build. All maps are cut from one simplified copy of the land, so a border two maps share is drawn the same in both. The land is first snapped to a fixed lattice (0.036 degrees of longitude by 0.018 of latitude, so every point is exact at three decimals) and every ring made simple with mapshaper's `-clean`, then simplified, then repaired again, and the play files' arcs are the lattice's own integers (`transform` scale `[0.036, 0.018]`, translate `[-179.982, -89.991]`), so nothing is rounded after the checks. Rings must be simple because d3 clips each shape at the horizon of the globe, and a ring that retraces a line, has a spike or crosses itself can make it fill the whole visible disc in that shape's colour for a frame; a ring that only touches itself at one vertex is allowed. A source coordinate of exactly 180 or 90 (or -180 or -90) is moved to the nearest lattice point, which is the last one (or the first). The lattice starts half a cell in from -180 and -90, so no vertex can sit exactly on the equator, a pole or a meridian at 0, 90 or 180, where d3 paints the whole disc when a round view puts that vertex on the horizon; the cost is a hairline gap at the 180 meridian and a slit from Antarctica's coast to the pole. A state whose whole shape is lost at that size (under 50 km2) is left out, and the build prints it; a larger one stops the build.

The pre-1880 snapshots (when their files are fetched; otherwise the build prints `snapshots skipped: sources missing`) go in `dist/snapshots/`, in the same two formats:

- `dist/snapshots/<year>.play.json` and `<year>.reveal.json` (a year before our era keeps its minus sign: `-1500.play.json`): one shape per name and ruler, with all unnamed land as one neutral shape (`c` 8, no name). Colours are assigned last, from the finished shapes: two owners (the ruler, else the name) are neighbours when their shapes share a border in the written file, and the shared rule (most neighbours first, fewest-used free colour) gives neighbours different colours, so no two touching shapes of different owners share one. A part smaller than a lattice cell is lost in the snapping, and a part that d3 would read as the whole globe minus a sliver (a thin one whose great-circle edges wind it the other way round from the flat map) is dropped. Each play file is under 350,000 bytes and is simplified by the first of 100, 60, 40, 25, 15, 10, 6, 4, 2.5, 1.5 and 1 percent that fits.
- `dist/snapshots/index.json`: the source repository, pinned commit and licence, which years belong to which era (`data/eras.json`), and per snapshot its shapes, how many groups are covered (smaller groups lie over all their land, which is still drawn under those names), how many were left out (a group whose shape is lost to simplification, never 3000 km2 or more: that stops the build) with the largest of each in km2, and the percentage kept. Where the source overlaps shapes, the smaller one keeps the land.

## Releases

A release is made by pushing a tag like `v0.1.0`; the release workflow then fetches the sources, runs the checks and the build, and publishes `globeyear-data-<tag>.tgz` on the GitHub release, with two checksums in the notes. The archive holds the modern maps only: `index.json` and `maps/` at its root, plus `LICENSE`. `dist/snapshots/` is not in it (no game mode uses those files yet, and they are built from third-party GPL-3.0 data). `npm run build`, then `node scripts/pack.ts <tag> [outDir]` prints the archive path, `SHA-256: <hex>` and `TAR-SHA-256: <hex>`.

The archive's SHA-256 is what the game's site pins (with the tag) and what a downloader checks: `shasum -a 256 globeyear-data-<tag>.tgz` must match the `SHA-256:` line in the release notes.

What is the same and what is not:

- The tar inside the archive is the same for the same map files: its entries are sorted, with one fixed date and no owner. Two builds that write identical `dist/` files give identical tar bytes.
- The map files are not promised to be the same on every build. They depend on the date of the build, because the last full year sets the last year of the index, the spans and the clues, so a build after 1 January is different. They also depend on the machine's libraries (mapshaper and the rest), which have not been compared across machines. So the same commit does not promise the same bytes.
- The gzip wrapper depends on the machine's zlib, so the `.tgz` can differ between machines even for identical map files.

To check that two archives hold the same map files, compare the tar checksum: `gunzip -c globeyear-data-<tag>.tgz | shasum -a 256` must match the `TAR-SHA-256:` line. A release's checksums describe that release's files. They are not a promise that a later rebuild of the same tag matches.

## Lessons

- The periods parser merged text after a closing quote and accepted loose source URLs; `test/periods.test.ts` now locks in the refusals.
- Italy and Tanzania were split for Trieste (176 km²) and Zanzibar (2,511 km²), both under the 3,000 km² visibility threshold, adding 138 atoms the globe never shows; `test/facts/europe-ussr.test.ts` checks the region against the unsplit atoms.
- Natural Earth files Crimea and Sevastopol under Russia, so one Russia atom drew them Russian for every year from 1991; Russia is now split into provinces and the Crimea fact tests in `test/facts/europe-ussr.test.ts` check who holds them before and after 2014.
- Four floor notes began `archived Factbook; floor`, archived Factbook citations pointed at captured 404 pages, and the Faroes were a separate polity after home rule; `test/facts/table.test.ts` now requires every floor note to begin `floor;`, the citations name the re-opened `page-data.json` captures, and a fact test keeps self-governing parts with their state.
- A nameless Natural Earth province with punctuation in its code (Russia's `RUS+99?`) crashed the atom builder and would have made an id the loader refuses, and dozens of provinces share one ISO code; `every province in the file can become an atom` builds the whole province file and checks every id.
- Colonies took a slug of their own in Europe (`cyprus-british`, `malta-british`) but their successor's slug in Africa (`nigeria` with a ruler), so one country's maps changed polity at independence in one region and not the other; a colony now shares its successor's slug, with only `ruler` changing, and the fact tests check both polity and ruler on each side of independence.
- Fact tests checked only `ruler` and could pass on the wrong polity, notes credited facts to a `(same page)` that did not state them, and two 1979 handover dates rested on scanned UN letters with no text layer; Africa's facts now compare polity and ruler together, every `(same page)` claim was re-read, and those dates cite pages whose text states them (A/AC.109/667, Lords Hansard).
- Dadra and Nagar Haveli's atom (mostly land freed in 1954) was drawn Portuguese until 1961 after its smaller part, a gazette notice enforcing Jordan's 1946 name was written as a rename, and North Yemen carried that name before South Yemen existed; an atom now follows its larger part, a name changes only on a dated rename or a sourced date tied to it, and fact tests check the Dadra and Nagar Haveli atom in 1953, 1954 and 1961 and the Yemen names either side of 1967.
- Vietnam divided on the day the Geneva ceasefire agreement was signed though the cited UN Treaty Series text gives the day it came into force, Portuguese Timor ended on a day inferred from Indonesia's arrival, and Cambodia's names were dated by the UN's designation records as if they were renames; the division now starts on the day the agreement took effect, the Cambodian rows say which dates are UN-record dates, and fact tests check Cambodia's names either side of 1970.
- Round 1 drew East Timor's August to December 1975 under a FRETILIN polity whose only dated basis was one delegation's statement, and called Cambodia's 1975 name a rename on the day a government's fall was acknowledged; the interval now stays with Portugal as a labelled inference with each delegation's account in the note, the 1975 name is tied to the fall and marked `inferred;`, and no fact test names the deleted polity.
- Saint Kitts and Nevis took a second independent row on the date the UN's treaty records stopped using the designation Saint Christopher and Nevis, and notes said less than or other than their pages (Greenland's constitution read as only adopted, Japan's ceased authority left out, the Dutch Charter rows not saying the territories became constituent countries of the Kingdom); the country is now one row from independence with the UN date labelled as a designation date, the notes quote their pages, and fact tests pin its name in 1983, 1986 and 1987.
- Eleven rows holding a distinct territory under its state's polity carried the state's name, so tapping Suriname, Greenland or Hong Kong at the reveal said Netherlands, Denmark or People's Republic of China; they are now named for the territory, Aruba, Curacao, Sint Maarten, Saint Barthelemy and Saint Martin each follow the Netherlands Antilles or Guadeloupe from the day their own status began, and `test/facts/table.test.ts` pins these names and that no name has a non-ASCII letter.
- Saint Barthelemy's 2007 row was sourced to a central-bank note and labelled secondary on the claim that no government page gave its day, though the Senate report already cited for Saint Martin states 15 July 2007 as the date Saint-Barthelemy's collectivity was created; the row now cites that report as official, keeps the note as a second page, and the two Guadeloupe rows say they end the day before.
- A skipped vitest suite still runs its body, so `test/spans.test.ts` reading the sources there failed a checkout without them instead of skipping; the real data is now read in `beforeAll`, and a mocked-missing-sources run showed the three real tests skip.
- The compile tests could pass without checking anything (a neighbour loop that never ran, a subset check that let a dropped group through, a leak guard that read only `properties`) and an atom with no simplified shape inside a kept group vanished silently; the tests now count neighbouring pairs, require every atom to be in a group or reported left out, pin every key of a play file, and `prepare` stops the build when an atom of 50 km2 or more has no shape.
- The release packing first claimed the whole `.tgz` was byte-identical across machines, but its gzip header and compressed stream come from the machine's zlib, and the workflow's `tee` could hide a failed pack; the `.tgz` checksum is now what is pinned, rebuilds are compared by the tar's checksum (`test/pack.test.ts` pins its reproducibility and the gzip OS byte), and the workflow step fails unless both checksums are valid.
- Snapshot colours were taken from the source borders, which rarely share points, so touching states shared a colour (1,067 pairs over 42 files), and slivers on the horizon could paint a whole globe one colour; colours now come from the written shapes (`test/snapshots.test.ts` checks every touching pair), parts under thinness 1e-4 are dropped, and the release archive holds the modern maps only.
- Shapes were simplified first and snapped to the output grid last, which collapsed small detail into spikes, retraced lines and self-crossings (983 of 52,514 rings in the modern maps and 1,488 of 24,932 in the snapshots) that can make d3 fill the whole disc with one colour at the horizon; shapes are now snapped to a fixed lattice and repaired first, simplified after, and repaired again, and `test/compile.test.ts` and `test/snapshots.test.ts` check every ring of every built file and probe every small, thin or self-touching part at the horizon.
- A play file's ring with a vertex exactly on the horizon of a round view (latitude 0 or 90, longitude 0, 90 or 180) made d3 paint the whole disc though every ring was simple, as Antarctica did at every equatorial view; the lattice now starts half a cell in so no vertex can sit there, and `test/compile.test.ts` and `test/snapshots.test.ts` paint every part near an axis (and every part of sample files) with a canvas-style winding test at nine axis views.
- `ringFaults` let two kinds of self-crossing through (a ring passing through itself at a shared vertex, which it called only a repeated point, and a vertex lying on the inside of another of the ring's edges, which it did not see at all), so the repair loop and the "every ring is simple" tests could have accepted a figure eight; the check now sorts the edges round a repeated vertex by exact integer angle and reports `crossing` when the two visits interleave, reports a vertex inside another edge as `crossing` or `touch`, and `test/lattice.test.ts` pins the figure eight, the pinched ring and a plain touch.
- `scripts/fetch-sources.ts` wrote wherever a manifest path pointed (`../x` left the repository), fetched any URL scheme, and had no time limit on a download, so a stalled connection could hold a release job for hours; it now refuses a path that does not resolve inside `sources/` or a URL that is not https before the first download, gives each download five minutes, and `test/fetch.test.ts` pins both checks.
- The first CI run failed on a correct test: a GitHub runner ran the suite about five times slower than a laptop (151 seconds against 31), and a real-data test that loops over every map hit Vitest's default limit of 5 seconds; `vitest.config.ts` now sets the default to two minutes, so a limit catches a hang and not a slow machine.
- The site's `npm run data` failed an update already in place when the old data folder could not be removed afterwards, copied nothing yet exited 0 on Node 24.0 and 24.1 (no `import.meta.main` before 24.2), and sent `DATA_RELEASE_TOKEN` as it was, so a line break in it made fetch print the whole token; removing the old folder now only warns and names the folder left behind, the entry point is also found from `process.argv[1]`, the token is trimmed at its end and refused before any request if anything else in it is not visible ASCII, the printed error masks it in any case, and `site/test/sync-data.test.ts` pins each (a locked old folder, both entry-point answers without `main`, tokens with leading, inner and trailing line breaks, and the masking).
