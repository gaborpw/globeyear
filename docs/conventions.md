# Rules for editing the periods table

This file says how to change `data/periods.csv`, the table of who held which land and when. Every map the build writes comes from that table, so every row follows these rules. They cover where a date may come from, which date counts, who the ruler is, how disputed land is handled, and how polities and names are written. The tests check some of the rules and a person has to check the rest. The last section says which is which.

The table is being extended back to 1880 (`docs/1880-1944-plan.md`, pull request 22, approved by Peter on 3 December 2026). The rules for 1880 to 1944 are in "Before 1945: who actually held the land" below; the rest of this file applies to every year unless that section says otherwise. Until a region's 1880 to 1944 rows are written, its 1945 floor rows stay as they are.

## What a row is

One row says: polity X held these atoms from `start` to `end` (both days included), under `ruler` if there is one.

An atom is a fixed piece of land: a whole country as Natural Earth draws it, or one province of a country that is cut into provinces (`data/split-countries.json` lists those countries).

The columns are `polity,name,start,end,ruler,atoms,source,source_kind,note`. `loadPeriods` in `src/periods.ts` checks every row and names the line of any problem. Read the header comment of that file once.

The map for a year is the world on 31 December of that year. Nothing between two 31 Decembers is drawn. The first map is 31 December 1945 today, and 31 December 1880 once the earlier rows are in. The last is 31 December of the last full year.

## Sources

- Every date comes from a page you opened while making the change. Never from memory. If you cannot open a page, do not write the row from memory. Leave the gap and say so.
- Preferred sources, in order: a treaty or UN document (`treaties.un.org`, `un.org`, `digitallibrary.un.org`); a government's own page; the US State Department's Office of the Historian (`history.state.gov`). These are `primary` (a treaty or a UN record) or `official` (a government or the State Department).
- The CIA World Factbook is no longer live. On 2026-12-01 every `cia.gov/the-world-factbook` address redirected to a farewell story. Do not cite `cia.gov`. A Factbook country page may be cited only as an Internet Archive snapshot (`web.archive.org/web/<timestamp>/https://www.cia.gov/the-world-factbook/...`) that you opened and that shows the date. It counts as `official`, and `note` says `archived Factbook`. The archive limits how fast it answers: prefer the UN and State Department pages, and use the archive only where they do not give the date.
- Any government page whose live `https://` address cannot be opened may be cited as an Internet Archive snapshot of that page (`https://web.archive.org/web/<timestamp>/<original address>`) that you opened and that shows the date. It keeps the kind the live page would have had, and `note` says `archived` and why the live page was not used.
- Before 1945 there is no UN record. For older dates:
  - A treaty's text read in a scanned public-domain compilation (the League of Nations Treaty Series, the British and Foreign State Papers, Hertslet's treaty collections and the like) counts as `primary` (Peter, 3 December 2026). `source` is the page of the scan that shows the text (an Internet Archive or library page with the page number in its address where it has one), and `note` names the compilation, volume and page.
  - The Office of the Historian's country pages also cover events before 1945, and stay `official`.
  - A government's official history of a war (for example the US Army's) is `official`. A dated map in it may date a holding or a front.
- OpenHistoricalMap, Cliopatria, Correlates of War and Historical National Boundaries may be read to find a date or a border, like Wikipedia. They are never the `source` of a date.
- Britannica, a university page, or a national archive's explainer is `secondary`. It is allowed when nothing above gives the date. Say why in `note`.
- Never cite Wikipedia, Wikidata or Wikimedia (the loader refuses them). You may read them to find a primary page.
- The `source` is the exact page that shows the date, not a home page.
- CShapes may not be downloaded, opened or copied.
- Omniatlas (`omniatlas.com`) is reference only (Peter, 3 December 2026). You may look at its maps to check a date or find where to look for a primary page. Copy no border, shape or outline from it (traced or otherwise), and never cite it, neither as a `source` nor in `note`. Its own page says its maps may be shared if Omniatlas is notified and credited, names no licence, says nothing about derivative or commercial use, and offers no border data, which does not allow republishing its borders in this repository or in the maps the site serves.
- If two sources give different dates, use the more primary one and put the other date and its source in `note`. A date seen only on Omniatlas is not such a source: find the primary page behind it, or leave it out.

## The floor (things that already existed)

A polity that already held its land on 31 December 1945, and whose beginning is before the dataset, gets `start` `1945-01-01`, and its `note` begins with `floor;`. When the rows before 1945 are written, the floor moves to 1880: a polity that already held its land on 31 December 1880 gets `start` `1880-01-01`, with the same `floor;` note and a page showing it held that land in 1880. A 1945 floor row then gets its real start (or the 1880 floor), and its `floor;` goes. The floor is the edge of the dataset, not a founding date. Its `source` is a page showing that the polity existed and held that land in the floor's year: 1945 for a 1945 floor (a Factbook country page or a UN founding-member record is enough), 1880 for an 1880 floor. It is `official` unless the page is a treaty (`primary`) or only `secondary` is found, which `note` then says.

If something changed during 1945 with a known date (a transfer, or a surrender that moved a border), use the real date. Make sure the row is true on 1945-12-31.

A `note` on a floor row always begins `floor;`, before anything else (`floor; archived Factbook; ...`). Only a floor row says `floor` at all.

## Which date counts

- Use the date sovereignty was transferred or recognised by the former holder. If a declaration came earlier, put it in `note` (`declared 1945-08-17`).
- Where there was no transfer and no agreed recognition (a unilateral separation), use the declaration date and say so in `note`.
- When a separation was fought over and the former holder recognised it only years later, use the date the former holder lost control (a surrender or a withdrawal). Put the declaration and the later recognition in `note`, and say which rule you used.
- Recognised borders, not front lines. Wartime and post-war occupations are not drawn: an occupied state stays itself. The exceptions are the Allied occupations after the Second World War, which are drawn with their occupier (Peter, 3 December 2026: "Label the occupier", one shape per occupied country, named like "Germany (Allied occ.)", no zone borders): Germany from 1945 to 1949 (the polity `germany-occupied`, as it had no state), Austria to 1955, Japan to 1952, and Korea from 1945 to 1948 (`korea-occupied`). They are written as occupied land is written before 1945 (see "Occupied land" below): the land keeps its own polity and `name` (`Germany`, `Austria`, `Japan`, `Korea`), the occupier is `ruler`, and `note` begins `occupied;`. Where the four powers occupied together (Germany, Austria) or the Supreme Commander for the Allied Powers held authority (Japan), `ruler` is `allies`, the Allied Powers. It is the one ruler that is no row's polity, since it held no land of its own: `JOINT_RULERS` in `src/periods.ts` names it, and the loader takes it only on occupied land. A single occupier is its own polity: Korea is two rows, `united-states` in the south and `ussr` in the north, drawn as Natural Earth's two Korea units. Zones inside one occupied shape are not drawn. Each such row cites a page for the occupation itself, not only for its dates. The wartime occupations that ran on past 1944 without a new state are drawn too until the dated act that ended them (Peter, 9 December 2026, fixing the seam at 1945): Libya, Eritrea and Italian Somaliland stay `occupied;` under `united-kingdom` until the Treaty of Peace with Italy took effect on 15 September 1947, and the Marshall Islands, Palau, the Carolines (Micronesia) and the Northern Marianas under `united-states` until the trusteeship agreement of 18 July 1947. Likewise the four old French colonies (French Guiana, Guadeloupe, Martinique, Reunion) stay colonies until the law of 19 March 1946 made them departments.
- If two rows of one polity hold the same atom, they must not overlap in time. A border change on 1961-12-19 means the old row ends on 1961-12-18 and the new row starts on 1961-12-19.

## Before 1945: who actually held the land

From 31 December 1880 to 31 December 1944 the map shows the de facto holder: whoever actually ran the land on 31 December, occupations included (Peter, 3 December 2026: "we want defacto owners of land"). The rules in "Which date counts" above about recognised borders and occupations apply from the 1945 table on, not before it.

- **Who holds the land.** The authority that ran it on the day: its own state, a colonial power, an occupying power's military or civil administration, a puppet or client state, or a breakaway government that held it. Recognition does not matter.
- **Only 31 December counts** (Peter: "Only on 31 Dec"). A holding that began and ended inside one calendar year gets no row. Every row before 1945 covers at least one 31 December.
- **Control, not a raid.** Land changes holder when the new authority holds it and runs it: an administration is set up, the forces holding it surrender, or a dated source says the area was occupied or under that side's control. A raid, a siege, a passing advance or a claim on paper is not a change.
- **Fronts.** Land in active fighting on 31 December goes to the side that held it that day. The evidence must be for that day: a map or account dated 31 December, or dated within 7 days of it with a source showing no movement between that date and 31 December, or a later dated source that gives the line on 31 December. `note` gives the evidence's date. Weaker evidence (an older map, a front known only to have been near a place) still gives a row, but its `note` begins `uncertain;` with the evidence's date, so it is never read as a confirmed 31 December holding. The front is drawn as a cut through the atoms. Below 3,000 km2 a change is not drawn, as with any change.
- **Occupied land** keeps its own polity slug and its own `name`, with the occupier as `ruler`, and `note` begins `occupied;`. On the globe it takes the occupier's lighter tint, and its tag names the occupier with `occ.`, so it does not read as a colony ("Norway (Ger. occ.)"). Land the Allied Powers occupy (ruler `allies`: the Allied-held part of Italy in 1943 and 1944, under the Allied Commander-in-Chief by the armistice, and the occupations after 1945) keeps its own colour in the lighter tint, as they hold no land ("Germany (Allied occ.)"). The loader refuses an `occupied;` row with no `ruler`.
- **Annexed land** (declared part of the occupier and run as such: Austria from 1938) joins the occupier's polity, and `note` says `annexed;` and by what act.
- **Puppet and client states** (Manchukuo, Slovakia, the Independent State of Croatia) are their own polity with no ruler, as for puppet states after 1945.
- **Dating a row.** Where a page dates the start of the control that lasted to a 31 December, `start` is that day: the day a capitulation or armistice took effect, the date of the decree setting up the administration, or the day the page says the area was taken. `end` is the day before the next holder's `start`.
- **Markers in `note`.** A note may carry several markers. They come in this order, each followed by `; `: `floor;`, then `occupied;` or `annexed;`, then `year-end only;`, then `uncertain;`, then the rest (`inferred;`, `approximate:`, `archived`). Where a rule here says a note "begins" with a marker, it means it begins with that marker after any marker that comes earlier in this order: an occupation known only from a year-end map is `occupied; year-end only; ...`.
- **Year-end only.** Where the only page is the holder on 31 December (a dated front map or account), the row starts on 1 January of its first year and ends on 31 December of its last, and `note` begins `year-end only;` with the page's date and words. These dates are placeholders: the row claims only the 31 Decembers it covers.
- **The seam at 1945.** Every occupation row before 1945 ends no later than the day before the 1945 table's row for that land starts. Land still occupied on 1 January 1945 stays with its occupier until a page dates the end (a liberation, a surrender, a withdrawal), and the later row starts the next day. From then on the rules above this section apply: post-war occupations are not drawn, except the Allied occupations of Germany, Austria, Japan and Korea and the occupations that ran on from the war (see "Which date counts"). The rows before 1945 do not change the 1945 to today maps, except where the seam was fixed on 9 December 2026: the maps of 1945 and 1946 changed id (aliased), and the colours of the later ones moved.
- **Land with no recorded state.** An African (or other) state is drawn where a page dates it and it holds at least 3,000 km2 (Zululand, Asante, Sokoto, Merina and the like). Other land that no state held on 31 December is "no state recorded": it is listed by atom and dates in `data/unclaimed.json`, with a reason, and is drawn as neutral land with no name. Each entry under `noState` gives `atoms`, `start`, `end` (both days included, from 1880-01-01 to 1944-12-31) and `why`; `loadUnclaimed` in `src/unclaimed.ts` checks them. Never list land that a dated row could give to a holder.

## Ruled from elsewhere

`ruler` is set for colonies, protectorates, League of Nations mandates, UN trust territories and dependencies, and for occupied land: before 1945, and the Allied occupations after it (see the sections above). It is the ruler's polity slug, or `allies` for the Allied Powers.

`ruler` is empty for independent states, self-governing dominions (Canada, Australia, New Zealand, South Africa), puppet states and satellite states.

A self-governing part of a state (home rule or autonomy inside the kingdom or republic: the Faroe Islands, Aland, Greenland once it stopped being a colony, Hong Kong and Macau after their handover, and the like) stays in that state's own row, with the autonomy named in `note`. It is not a separate polity and takes no `ruler`. Home rule is not a change of holder, so it starts no new row. A territory that moves from colony to an integral part of the state IS a change (the `ruler` goes away). Source its date.

A federation of colonies (French West Africa, French Equatorial Africa, the West Indies Federation, Rhodesia and Nyasaland) is not a polity. Each territory is its own polity with the European power as `ruler`. Mention the federation in `note`.

The loader refuses a `ruler` that is not some row's polity, except `allies`. If a land has a ruler, the ruler's own home row must exist (usually a floor row, sourced like any floor row).

## Disputed land: follow Natural Earth's units

The game takes no position on disputed territory. It follows its source, and the source is Natural Earth. So:

- A piece of land that Natural Earth draws as its own country-level unit, and that separated de facto, is its own polity from the date it separated: Kosovo (`A0:KOS`), Taiwan (`A0:TWN`), Northern Cyprus (`A0:CYN`), Somaliland (`A0:SOL`), Western Sahara (`A0:SAH`), Palestine (`A0:PSX`). No ruler. `note` says `disputed; follows Natural Earth's unit`.
- Before it separated, the unit belongs to whoever held it under the rules above.
- Do not write a row whose only basis is one side's claim.
- A province atom that Natural Earth files under one country but that lies in disputed land follows its de facto holder as Natural Earth draws it, from a sourced date, with `note` beginning `disputed; follows Natural Earth's unit` (Crimea; the two Moroccan province atoms in Western Sahara).

## Slugs and names

- `polity` is a stable lowercase slug: `ussr`, `russia`, `germany-west`, `germany-east`, `germany`, `germany-occupied`, `yemen-north`, `yemen-south`, `yemen`, `vietnam-north`, `vietnam-south`, `vietnam`, `korea-north`, `korea-south`, `india-british`, `india`, `united-kingdom`, `france`, `united-states`. A state and its successor are different polities when the land or the state changed (`ussr` then `russia`; `czechoslovakia` then `czech-republic` and `slovakia`).
- A colony and the state that succeeded it on the same land share ONE slug: `nigeria` with `ruler` `united-kingdom` until independence, then `nigeria` with no ruler, each row with the `name` used at the time (`Gold Coast`, then `Ghana`). Never `-british`, `-french` or the like in a slug, except `india-british`, which the fact tests name, or where the colony covered different land from its successors.
- The slug is the state's modern common English name (`myanmar`, `sri-lanka`, `burkina-faso`, `eswatini`, `dr-congo`), whatever it was called at the time. A rename with no change of land or state keeps the slug and gets a new row with the new `name` (slug `myanmar`, `name` `Burma`, then a row with `name` `Myanmar`). Find the rename's date in a source like any other.
- `name` is the short common English name used at the time (`Soviet Union`, `East Germany`, `Zaire`). It uses plain ASCII letters only (`Curacao`, `Saint Barthelemy`).
- A row for a territory that is its own atom carries the TERRITORY's name even when its polity is the state it belongs to: polity `netherlands`, `name` `Suriname`; polity `denmark`, `name` `Greenland`; polity `china`, `name` `Hong Kong`. The polity decides the colour. The name is what the player sees on tapping that piece. A province atom of a split country that is simply part of its state (a German state, a Russian province, Newfoundland after it joined Canada) keeps the state's name.
- A UN treaty-record "formerly ... until" or "as from" date is the date from which the UN's records use a designation. It is not a rename and starts no row by itself. Put it in `note`, labelled as a UN designation date.
- A `name` changes only on a date a page gives for a rename. Do not call a date a rename when the page describes something else (a notice enforcing an existing name, or a recognition). Where the common English name changed without a dated act, tie the new `name` to a date already sourced in the table, and say why in `note`.
- Use the slugs the fact tests in `test/facts/` name, exactly. Check `data/periods.csv` for a slug that already exists before inventing one.

## Atoms

- Run `node scripts/list-atoms.ts` to list every atom id with its name, parent, region and area. It needs the sources (`npm run fetch`). Add a word to keep only the lines that contain it: `node scripts/list-atoms.ts DEU`.
- Every atom must be held by exactly one polity on every 31 December from 1945, and from 1880 in a region whose earlier rows are complete (the change that completes them adds the region to `REGIONS_FROM_EARLIEST` in `src/years.ts`). The eleven ids in `data/unclaimed.json` (Antarctica and ten small or contested units) are never claimed. Before 1945, land listed there as "no state recorded" for given dates is unclaimed on those dates only. A row that holds such land on one of those days fails the gate as `claimed-while-no-state`.
- Tiny islands and dependencies get rows too, because they are atoms. A dependency that never changed hands is one floor row.
- To split a country into provinces, add its code to `data/split-countries.json` with a one-line reason that states no date and no holder. If a listed split turns out to be unnecessary, leave it.
- An atom that combines parts with different histories follows its LARGER part by area. The smaller part's different holder and dates go in `note` as an approximation. Check the areas on a page you open, or with the lister, before choosing.
- An inference is allowed only where no page gives the date. `note` must then say `inferred;` and what it is inferred from.
- An approximation (provinces that only roughly follow an old border) is allowed and must be named in `note` (`approximate: 17th parallel drawn along province borders`).
- Where no province line follows a border or a 31 December front before 1945 closely enough to matter (3,000 km2 or more on the wrong side), the atom is cut along a line instead. Each cut line names its own source and licence (public domain, CC0 or CC BY only; never GPL, NC, ND or a page with no licence). A line only says where; its dates always come from the rows. The cuts are in `data/cuts.geojson`, one polygon per piece, with `atom` (the whole-country or province atom it cuts), `piece` (a lowercase slug), `name`, `source`, `licence` (`public-domain`, `CC0-1.0`, `CC-BY-4.0` or `CC-BY-3.0-US`), `credit` (the attribution, required for CC BY) and `note`. The piece is the polygon's overlap with its atom, so the polygon may run out over sea or other countries; only its edge inside the atom matters. The piece's atom id is `<atom>~<piece>` (`A0:POL~posen`), the rest of the atom keeps the atom's id. Each piece needs its own holder on every 31 December the gate checks, like any atom: a row names a piece only when that row's polity held the piece then (which may or may not be the rest's holder), and the coverage gate reports a piece unclaimed only when no row holds it. `src/cuts.ts` checks the file and makes the pieces.

## Regions

`data/regions.json` sorts each Natural Earth country code (`ADM0_A3`) into one of four regions, so that the fact tests and the coverage check can look at one part of the world at a time. Every code is in exactly one region, except the codes whose atoms are unclaimed. A dependency belongs to the region where it lies, not to its ruler's.

- `europe-ussr`: Europe, all fifteen former Soviet republics (so the Caucasus and Central Asia are here), Cyprus and Northern Cyprus.
- `africa`: the African continent and its islands.
- `asia-middle-east`: the rest of Asia, including Turkey, the Middle East and East Timor.
- `americas-oceania`: North, Central and South America, the Caribbean, Greenland, Australia, New Zealand, Papua New Guinea and the Pacific islands.

## What the tests check

Run `npm run check` after every change. The real-data tests need the sources (`npm run fetch`). Without them they are skipped on your computer, and in CI they fail instead of skipping.

- **The loader** (`loadPeriods`, run by every test and build that reads the table). It refuses a wrong column count, a date that is not a real `YYYY-MM-DD` day, an end before its start, a polity or ruler that is not a lowercase slug, a malformed or repeated atom id, a `source` that is not an https page or is on Wikipedia, Wikidata, Wikimedia or Omniatlas, a `source_kind` other than `primary`, `official` or `secondary`, a `ruler` that is no row's polity (other than `allies`), an `occupied;` row with no ruler, `allies` as the ruler of land not marked `occupied;`, and `allies` as a row's polity. Each message starts `line N:`.
- **The coverage gate** (`test/coverage.test.ts`, and the same check per region in the fact tests). On every 31 December from 1945 to the last full year, every atom except the unclaimed ones must have exactly one holder. A failure prints one line per problem, `year atom kind polities`, for the first 20, then `... and N more`:
  - `1962 A0:XYZ unclaimed` means nobody held the atom that year. Look for a gap between two rows, or a row that ends too early.
  - `1962 A0:XYZ claimed-twice a,b` means two polities held it. Look for two rows that overlap.
  - `unknown atom X` means a row names an id that is not an atom. `unclaimed atom X is claimed by P` means a row claims one of the eleven.
  - A build or a world lookup on a double claim throws `claimed twice: ATOM on DATE by a, b`.
- **The table checks** (`test/facts/table.test.ts`): every atom a row names is real and claimable; no polity holds one atom twice at once; every `ruler` is the polity of some row; a note says `floor` only as its leading `floor;`, and floor rows start on 1945-01-01; named territories carry the territory's name; the colonial rows before the UN Charter spell their names in plain letters; no name has a letter outside plain ASCII; an ordinary part of a state keeps the state's name.
- **The fact tests** (`test/facts/*.test.ts`, one or two files per region) pin dates and holders that were checked against a source: who held an atom on a given 31 December, and whether a polity existed. They use `exists(year, polity)` and `holder(year, atom)` from `test/facts/helpers.ts`. If you move a date and one of them fails, the test is doing its job. Check your source again. If the new date is right, change the test in the same commit. A new fact test asserts exact values (a polity, a name, a ruler), not only that something exists.
- **The region test** (`test/regions.test.ts`): every Natural Earth country code is in exactly one region.
- **The build tests** (`test/compile.test.ts` and the others) build the maps from the table and check what comes out: leak guards, simple rings, colours, sizes.

No test checks these, so a person must:

- that a date is right, or that the page you cite says what the note says;
- the choice of `source_kind`;
- the `disputed; follows Natural Earth's unit` note, the `inferred;` and `approximate:` forms, and the rule that a colony shares its successor's slug;
- the choice of slug for a new polity, and when a name is a dated rename;
- before 1945: whether land was held or only raided, which side held a front on 31 December and whether the evidence is for that day, and the `occupied;`, `annexed;`, `year-end only;` and `uncertain;` forms;
- that a cut line follows its source and that the source's licence allows it.
