# Rules for editing the periods table

This file says how to change `data/periods.csv`, the table of who held which land and when. Every map the build writes comes from that table, so every row follows these rules. They cover where a date may come from, which date counts, who the ruler is, how disputed land is handled, and how polities and names are written. The tests check some of the rules and a person has to check the rest. The last section says which is which.

## What a row is

One row says: polity X held these atoms from `start` to `end` (both days included), under `ruler` if there is one.

An atom is a fixed piece of land: a whole country as Natural Earth draws it, or one province of a country that is cut into provinces (`data/split-countries.json` lists those countries).

The columns are `polity,name,start,end,ruler,atoms,source,source_kind,note`. `loadPeriods` in `src/periods.ts` checks every row and names the line of any problem. Read the header comment of that file once.

The map for a year is the world on 31 December of that year. The first map is 31 December 1945. The last is 31 December of the last full year.

## Sources

- Every date comes from a page you opened while making the change. Never from memory. If you cannot open a page, do not write the row from memory. Leave the gap and say so.
- Preferred sources, in order: a treaty or UN document (`treaties.un.org`, `un.org`, `digitallibrary.un.org`); a government's own page; the US State Department's Office of the Historian (`history.state.gov`). These are `primary` (a treaty or a UN record) or `official` (a government or the State Department).
- The CIA World Factbook is no longer live. On 2026-12-01 every `cia.gov/the-world-factbook` address redirected to a farewell story. Do not cite `cia.gov`. A Factbook country page may be cited only as an Internet Archive snapshot (`web.archive.org/web/<timestamp>/https://www.cia.gov/the-world-factbook/...`) that you opened and that shows the date. It counts as `official`, and `note` says `archived Factbook`. The archive limits how fast it answers: prefer the UN and State Department pages, and use the archive only where they do not give the date.
- Any government page whose live `https://` address cannot be opened may be cited as an Internet Archive snapshot of that page (`https://web.archive.org/web/<timestamp>/<original address>`) that you opened and that shows the date. It keeps the kind the live page would have had, and `note` says `archived` and why the live page was not used.
- Britannica, a university page, or a national archive's explainer is `secondary`. It is allowed when nothing above gives the date. Say why in `note`.
- Never cite Wikipedia, Wikidata or Wikimedia (the loader refuses them). You may read them to find a primary page.
- The `source` is the exact page that shows the date, not a home page.
- CShapes may not be downloaded, opened or copied.
- If two sources give different dates, use the more primary one and put the other date and its source in `note`.

## The floor (things that already existed)

A polity that already held its land on 31 December 1945, and whose beginning is before the dataset, gets `start` `1945-01-01`, and its `note` begins with `floor;`. The floor is the edge of the dataset, not a founding date. Its `source` is a page showing that the polity existed and held that land in 1945 (a Factbook country page or a UN founding-member record is enough), `official`.

If something changed during 1945 with a known date (a transfer, or a surrender that moved a border), use the real date. Make sure the row is true on 1945-12-31.

A `note` on a floor row always begins `floor;`, before anything else (`floor; archived Factbook; ...`). Only a floor row says `floor` at all.

## Which date counts

- Use the date sovereignty was transferred or recognised by the former holder. If a declaration came earlier, put it in `note` (`declared 1945-08-17`).
- Where there was no transfer and no agreed recognition (a unilateral separation), use the declaration date and say so in `note`.
- When a separation was fought over and the former holder recognised it only years later, use the date the former holder lost control (a surrender or a withdrawal). Put the declaration and the later recognition in `note`, and say which rule you used.
- Recognised borders, not front lines. Wartime and post-war occupations are not drawn: an occupied state stays itself (Japan, Austria). The one exception is Germany from 1945 to 1949, which had no state. It is the polity `germany-occupied`, with no ruler.
- If two rows of one polity hold the same atom, they must not overlap in time. A border change on 1961-12-19 means the old row ends on 1961-12-18 and the new row starts on 1961-12-19.

## Ruled from elsewhere

`ruler` is set for colonies, protectorates, League of Nations mandates, UN trust territories and dependencies. It is the ruler's polity slug.

`ruler` is empty for independent states, self-governing dominions (Canada, Australia, New Zealand, South Africa), puppet states and satellite states.

A self-governing part of a state (home rule or autonomy inside the kingdom or republic: the Faroe Islands, Aland, Greenland once it stopped being a colony, Hong Kong and Macau after their handover, and the like) stays in that state's own row, with the autonomy named in `note`. It is not a separate polity and takes no `ruler`. Home rule is not a change of holder, so it starts no new row. A territory that moves from colony to an integral part of the state IS a change (the `ruler` goes away). Source its date.

A federation of colonies (French West Africa, French Equatorial Africa, the West Indies Federation, Rhodesia and Nyasaland) is not a polity. Each territory is its own polity with the European power as `ruler`. Mention the federation in `note`.

The loader refuses a `ruler` that is not some row's polity. If a land has a ruler, the ruler's own home row must exist (usually a floor row, sourced like any floor row).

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
- Every atom must be held by exactly one polity on every 31 December from 1945. The eleven ids in `data/unclaimed.json` (Antarctica and ten small or contested units) are never claimed.
- Tiny islands and dependencies get rows too, because they are atoms. A dependency that never changed hands is one floor row.
- To split a country into provinces, add its code to `data/split-countries.json` with a one-line reason that states no date and no holder. If a listed split turns out to be unnecessary, leave it.
- An atom that combines parts with different histories follows its LARGER part by area. The smaller part's different holder and dates go in `note` as an approximation. Check the areas on a page you open, or with the lister, before choosing.
- An inference is allowed only where no page gives the date. `note` must then say `inferred;` and what it is inferred from.
- An approximation (provinces that only roughly follow an old border) is allowed and must be named in `note` (`approximate: 17th parallel drawn along province borders`).

## Regions

`data/regions.json` sorts each Natural Earth country code (`ADM0_A3`) into one of four regions, so that the fact tests and the coverage check can look at one part of the world at a time. Every code is in exactly one region, except the codes whose atoms are unclaimed. A dependency belongs to the region where it lies, not to its ruler's.

- `europe-ussr`: Europe, all fifteen former Soviet republics (so the Caucasus and Central Asia are here), Cyprus and Northern Cyprus.
- `africa`: the African continent and its islands.
- `asia-middle-east`: the rest of Asia, including Turkey, the Middle East and East Timor.
- `americas-oceania`: North, Central and South America, the Caribbean, Greenland, Australia, New Zealand, Papua New Guinea and the Pacific islands.

## What the tests check

Run `npm run check` after every change. The real-data tests need the sources (`npm run fetch`). Without them they are skipped on your computer, and in CI they fail instead of skipping.

- **The loader** (`loadPeriods`, run by every test and build that reads the table). It refuses a wrong column count, a date that is not a real `YYYY-MM-DD` day, an end before its start, a polity or ruler that is not a lowercase slug, a malformed or repeated atom id, a `source` that is not an https page or is on Wikipedia, Wikidata or Wikimedia, a `source_kind` other than `primary`, `official` or `secondary`, and a `ruler` that is no row's polity. Each message starts `line N:`.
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
- the choice of slug for a new polity, and when a name is a dated rename.
