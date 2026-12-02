# Globeyear Data (1945 to today) Implementation Plan

> **Status: done, kept as a record.** This plan was carried out and merged on 2 December 2026 (pull request 1), and release `v0.1.0` was published from a commit that holds `release.yml`. Its steps describe how the data build was set up then and are not to be run again: the repository already exists, was renamed `globeyear`, and now also holds the website in `site/`. The calls made during the build, including where its instructions turned out wrong, are in `docs/data-build-rulings.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A repository that compiles, for every year from 1945 to the last full year, a names-free globe map, its answer span, its reveal names and its clue facts, from a cited table of who held what and when.

**Architecture:** Natural Earth countries and provinces are cut into "atoms" that never change. A hand-researched CSV says which polity held which atoms between which dates. Because atoms partition the land, coverage checks are set logic, not geometry. A build step joins atoms per polity, simplifies, and writes one map per distinct world.

**Tech Stack:** Node 24, TypeScript 7.0.2, tsx 4.23.15, Vitest 5.1.2, Zod 4.6.7, mapshaper 0.8.17, topojson-server 3.0.1, topojson-client 3.1.0, topojson-simplify 3.0.3, d3-geo 3.1.2. Versions read from the npm registry on 2026-12-01.

**Spec:** `docs/superpowers/specs/2026-12-01-globeyear-design.md` (sections 5, 7, 8, 14).

## Global Constraints

- Repository: `~/Globeyear/globeyear-data`, GitHub `globeyear-data`. Created **private**. Making it public is Peter's step, taken before any GPL-derived file is served to players.
- Licence file: GPL-3.0. Sources: Natural Earth v5.1.2 (public domain) for everything from 1945; historical-basemaps (GPL-3.0) only in Task 11.
- CShapes is never downloaded, copied or committed. Minnesota's shapes are never copied.
- Every row of `data/periods.csv` has a source URL. Wikipedia is never the cited source.
- A year's map is the world on 31 December of that year.
- First year 1945. Last year: the last full calendar year at build time (`lastFullYear()`).
- Recognised borders, not front lines. No wartime occupations.
- "Ruled from elsewhere" (colony, protectorate, mandate, dependency) sets `ruler`. Dominions, puppet states and satellites have no ruler.
- A play file holds geometry, a colour index and a dependent flag. Nothing else: no name, date, year or source id.
- Conventional Commits. Every change through a pull request once the repository has a remote.
- Never invent a date. A row whose date could only be found in a secondary source sets `source_kind` to `secondary`.

## Review Focus

1. A change dated 31 December or 1 January: the map for that year must show the state at the end of 31 December. Test in Task 5.
2. A polity that stops and starts again (Syria inside the United Arab Republic, 1958 to 1961): two rows, same `polity`, no overlap. Test in Task 5.
3. Land no period claims on purpose (Antarctica, Natural Earth's "indeterminate" units): listed in `data/unclaimed.json`, never reported as a gap, drawn in a neutral colour. Test in Task 5.
4. Names with commas, quotes or accents (`Côte d'Ivoire`, `Korea, North`): the CSV loader keeps them intact. Test in Task 4.
5. Shapes that cross the 180° line (Russia, Fiji) after joining and simplifying: no ring spans more than 180° of longitude in the output. Test in Task 9.
6. A source download that changed or broke: the build stops with the file name and both checksums. Test in Task 2.

---

### Task 1: Repository, tooling and CI

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `.nvmrc`, `LICENSE`, `README.md`, `.github/workflows/ci.yml`, `src/years.ts`, `test/years.test.ts`

**Interfaces:**
- Produces: `lastFullYear(now?: Date): number`; `FIRST_YEAR = 1945`; npm scripts `test`, `typecheck`, `fetch`, `build`, `check`.

- [ ] **Step 1: Create the folder and git repository**

```bash
mkdir -p ~/Globeyear/globeyear-data && cd ~/Globeyear/globeyear-data && git init -b main
```

- [ ] **Step 2: Write `package.json`** with `"type": "module"`, `"engines": {"node": ">=24"}`, the Tech Stack versions pinned exactly, and scripts: `test` = `vitest run`, `typecheck` = `tsc --noEmit`, `fetch` = `tsx scripts/fetch-sources.ts`, `build` = `tsx scripts/build.ts`, `check` = `npm run typecheck && npm test`. `.nvmrc` holds `24`. `.gitignore` holds `node_modules`, `sources/`, `build/`, `dist/`, `.env`.

- [ ] **Step 3: Write the failing test**

```ts
import { lastFullYear, FIRST_YEAR } from "../src/years";
test("last full year is the year before now", () => {
  expect(lastFullYear(new Date("2026-12-01T00:00:00Z"))).toBe(2025);
  expect(lastFullYear(new Date("2027-01-01T00:00:00Z"))).toBe(2026);
  expect(FIRST_YEAR).toBe(1945);
});
```

- [ ] **Step 4: Run `npm install && npm test`.** Expected: FAIL, cannot find `../src/years`.
- [ ] **Step 5: Implement `src/years.ts`** (UTC year minus one).
- [ ] **Step 6: Run `npm run check`.** Expected: PASS.
- [ ] **Step 7: Write `.github/workflows/ci.yml`:** on pull request and on push to `main`; Node 24; `npm ci`; `npm run check`. A comment says it costs about one Actions minute per run.
- [ ] **Step 8: Write `README.md`:** what the repository is, the sources and their licences, how to run `fetch`, `build` and `check`, and the sentence "Borders are approximate and drawn for world scale."
- [ ] **Step 9: Commit** (`chore: scaffold data repository`).
- [ ] **Step 10: Create the private GitHub repository and push.** Needs Peter's yes in that session.

```bash
gh repo create globeyear-data --private --source . --push
```

### Task 2: Fetch and pin the sources

**Files:**
- Create: `scripts/fetch-sources.ts`, `src/checksum.ts`, `sources.manifest.json`, `test/checksum.test.ts`

**Interfaces:**
- Produces: `sha256(file: string): Promise<string>`; `verify(file: string, expected: string): Promise<void>` throwing `Error("checksum mismatch: <file> expected <a> got <b>")`; files `sources/natural-earth/ne_10m_admin_0_countries.geojson` and `sources/natural-earth/ne_10m_admin_1_states_provinces.geojson`.

- [ ] **Step 1: Write the failing test**

```ts
test("verify names the file and both checksums", async () => {
  const f = join(tmpdir(), "x.txt"); writeFileSync(f, "hello");
  await expect(verify(f, "00")).rejects.toThrow(/checksum mismatch: .*x\.txt expected 00 got 2cf24dba/);
  await expect(verify(f, "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824")).resolves.toBeUndefined();
});
```

- [ ] **Step 2: Run it.** Expected: FAIL, `verify` not defined.
- [ ] **Step 3: Implement `src/checksum.ts`** with `node:crypto`.
- [ ] **Step 4: Write `sources.manifest.json`:** one entry per file with `url` and `sha256`. URLs are `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/<file>`. Download each once, record its real checksum, commit the manifest.
- [ ] **Step 5: Implement `scripts/fetch-sources.ts`:** for each entry, skip if present and verified, else download and `verify`.
- [ ] **Step 6: Run `npm run fetch` twice.** Expected: first run downloads two files; second prints `2 sources up to date`.
- [ ] **Step 7: Add to CI:** cache `sources/` keyed on the manifest's hash, then `npm run fetch`.
- [ ] **Step 8: Commit** (`feat: fetch and verify Natural Earth sources`).

### Task 3: Atoms

**Files:**
- Create: `src/atoms.ts`, `data/split-countries.json`, `data/unclaimed.json`, `test/atoms.test.ts`, `test/fixtures/mini-admin0.geojson`, `test/fixtures/mini-admin1.geojson`

**Interfaces:**
- Consumes: the two source files from Task 2.
- Produces: `type Atom = { id: string; name: string; parent: string; areaKm2: number }`; `buildAtoms(admin0: FeatureCollection, admin1: FeatureCollection, split: string[]): { atoms: Atom[]; geo: FeatureCollection }`; atom ids `A0:<ADM0_A3>` for a whole country and `A1:<ADM0_A3>:<province code>` for a province of a split country; `geo` features carry `properties.id`.

- [ ] **Step 1: Print the real property names.** The province file's field names (`adm0_a3`, `iso_3166_2`, `name`) are from memory. Run a one-off script that prints the keys of the first feature of each source file, and use what it prints.
- [ ] **Step 2: Write `data/split-countries.json`:** the countries whose provinces are needed as atoms: `DEU, YEM, VNM, MYS, IDN, IND, CAN, PAK, SOM, TZA, CMR, ISR, CHN, MAR, ITA, PNG`. Each has a one-line reason in an adjacent `"why"` map (for example `DEU`: East and West Germany).
- [ ] **Step 3: Write `data/unclaimed.json`:** atom ids that no period claims on purpose: Antarctica and every Natural Earth unit whose `TYPE` is `Indeterminate`.
- [ ] **Step 4: Write the failing tests** against the two fixtures (three countries, one of them split into two provinces):

```ts
test("a split country becomes its provinces, others stay whole", () => {
  const { atoms } = buildAtoms(admin0, admin1, ["BBB"]);
  expect(atoms.map(a => a.id).sort()).toEqual(["A0:AAA", "A0:CCC", "A1:BBB:BB-1", "A1:BBB:BB-2"]);
});
test("ids are unique and areas are positive", () => {
  const { atoms } = buildAtoms(admin0, admin1, ["BBB"]);
  expect(new Set(atoms.map(a => a.id)).size).toBe(atoms.length);
  expect(atoms.every(a => a.areaKm2 > 0)).toBe(true);
});
test("a split country with no provinces in the file is an error", () => {
  expect(() => buildAtoms(admin0, admin1, ["CCC"])).toThrow(/no provinces for CCC/);
});
```

- [ ] **Step 5: Run them.** Expected: FAIL, `buildAtoms` not defined.
- [ ] **Step 6: Implement `buildAtoms`.** Area with `d3-geo`'s `geoArea` times Earth's radius squared (6371.0088 km).
- [ ] **Step 7: Add a real-data test** (skipped when `sources/` is absent): the summed area of a split country's provinces is within 2% of that country's area in the country file, for every entry of `split-countries.json`.
- [ ] **Step 8: Run `npm run check`.** Expected: PASS.
- [ ] **Step 9: Commit** (`feat: build atoms from Natural Earth`).

### Task 4: The periods table and its loader

**Files:**
- Create: `src/periods.ts`, `data/periods.csv` (header only), `test/periods.test.ts`

**Interfaces:**
- Produces:

```ts
type Period = {
  polity: string;        // stable slug: "ussr", "germany-west"
  name: string;          // name shown at the reveal for this period
  start: string;         // YYYY-MM-DD, first day held
  end: string | null;    // YYYY-MM-DD, last day held; null = still held
  ruler: string | null;  // polity slug of the ruler, or null
  atoms: string[];       // atom ids
  source: string;        // https URL
  sourceKind: "primary" | "official" | "secondary";
  note: string;
};
loadPeriods(csv: string): Period[]   // throws Error listing every bad row by line number
```

- CSV columns, in order: `polity,name,start,end,ruler,atoms,source,source_kind,note`. `atoms` is `;`-separated. RFC 4180 quoting.

- [ ] **Step 1: Write the failing tests**

```ts
const head = "polity,name,start,end,ruler,atoms,source,source_kind,note\n";
test("loads a row, splitting atoms", () => {
  const [p] = loadPeriods(head + 'ussr,Soviet Union,1945-01-01,1991-12-25,,A0:RUS;A0:UKR,https://treaties.un.org/x,primary,\n');
  expect(p).toMatchObject({ polity: "ussr", end: "1991-12-25", ruler: null, atoms: ["A0:RUS", "A0:UKR"] });
});
test("keeps commas, quotes and accents in names", () => {
  const [a, b] = loadPeriods(head +
    'civ,"Côte d\'Ivoire",1960-08-07,,,A0:CIV,https://un.org/a,official,\n' +
    'prk,"Korea, North",1948-09-09,,,A0:PRK,https://un.org/b,official,\n');
  expect(a.name).toBe("Côte d'Ivoire"); expect(b.name).toBe("Korea, North");
});
test.each([
  ["no source", 'x,X,1950-01-01,,,A0:AAA,,official,', /line 2: source/],
  ["wikipedia", 'x,X,1950-01-01,,,A0:AAA,https://en.wikipedia.org/wiki/X,official,', /line 2: source/],
  ["end before start", 'x,X,1950-01-01,1949-01-01,,A0:AAA,https://a.org,official,', /line 2: end/],
  ["bad date", 'x,X,1950-13-01,,,A0:AAA,https://a.org,official,', /line 2: start/],
  ["no atoms", 'x,X,1950-01-01,,,,https://a.org,official,', /line 2: atoms/],
  ["unknown ruler", 'x,X,1950-01-01,,nobody,A0:AAA,https://a.org,official,', /line 2: ruler/],
])("rejects %s", (_n, row, msg) => { expect(() => loadPeriods(head + row + "\n")).toThrow(msg); });
```

- [ ] **Step 2: Run them.** Expected: FAIL, `loadPeriods` not defined.
- [ ] **Step 3: Implement `loadPeriods`** with a small RFC 4180 parser of our own (no CSV dependency) and a Zod schema per row. Collect every row's problems before throwing.
- [ ] **Step 4: Run `npm run check`.** Expected: PASS.
- [ ] **Step 5: Commit** (`feat: periods table loader`).

### Task 5: The world on a date, and coverage

**Files:**
- Create: `src/world.ts`, `test/world.test.ts`

**Interfaces:**
- Consumes: `Period`, `Atom`.
- Produces: `type Holder = { polity: string; name: string; ruler: string | null }`; `worldAt(periods: Period[], date: string): Map<string, Holder>` (atom id to holder); `type Problem = { year: number; atom: string; kind: "unclaimed" | "claimed-twice"; polities: string[] }`; `checkCoverage(periods: Period[], atoms: Atom[], unclaimed: string[], from: number, to: number): Problem[]`.

- [ ] **Step 1: Write the failing tests**

```ts
const P = (polity: string, start: string, end: string | null, atoms: string[], ruler: string | null = null): Period =>
  ({ polity, name: polity, start, end, ruler, atoms, source: "https://a.org", sourceKind: "official", note: "" });
test("a change on 31 December counts for that year; on 1 January for the next", () => {
  const ps = [P("old", "1945-01-01", "1960-12-30", ["A0:X"]), P("new", "1960-12-31", null, ["A0:X"])];
  expect(worldAt(ps, "1960-12-31").get("A0:X")!.polity).toBe("new");
  const qs = [P("old", "1945-01-01", "1960-12-31", ["A0:X"]), P("new", "1961-01-01", null, ["A0:X"])];
  expect(worldAt(qs, "1960-12-31").get("A0:X")!.polity).toBe("old");
});
test("a polity may stop and start again", () => {
  const ps = [P("syria", "1946-04-17", "1958-02-21", ["A0:SYR"]), P("uar", "1958-02-22", "1961-09-27", ["A0:SYR"]), P("syria", "1961-09-28", null, ["A0:SYR"])];
  expect(checkCoverage(ps, [{ id: "A0:SYR", name: "", parent: "SYR", areaKm2: 1 }], [], 1946, 1970)).toEqual([]);
  expect(worldAt(ps, "1959-12-31").get("A0:SYR")!.polity).toBe("uar");
});
test("reports gaps and double claims, but not listed unclaimed land", () => {
  const atoms = ["A0:X", "A0:Y", "A0:ATA"].map(id => ({ id, name: "", parent: "", areaKm2: 1 }));
  const ps = [P("a", "1945-01-01", null, ["A0:X"]), P("b", "1950-01-01", null, ["A0:X"])];
  const got = checkCoverage(ps, atoms, ["A0:ATA"], 1949, 1950);
  expect(got).toContainEqual({ year: 1950, atom: "A0:X", kind: "claimed-twice", polities: ["a", "b"] });
  expect(got.filter(p => p.atom === "A0:Y").map(p => p.kind)).toEqual(["unclaimed", "unclaimed"]);
  expect(got.some(p => p.atom === "A0:ATA")).toBe(false);
});
test("a period naming an atom that does not exist is a problem", () => {
  expect(() => checkCoverage([P("a", "1945-01-01", null, ["A0:NOPE"])], [], [], 1945, 1945)).toThrow(/unknown atom A0:NOPE/);
});
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement `worldAt` and `checkCoverage`.** Dates compare as strings; the date tested for year `y` is `` `${y}-12-31` ``.
- [ ] **Step 4: Run `npm run check`.** Expected: PASS.
- [ ] **Step 5: Commit** (`feat: world at a date and coverage check`).

### Tasks 6a to 6d: The rows, 1945 to today

The research. Four tasks, one per region, each reviewed on its own. Same shape for each.

**Files:**
- Modify: `data/periods.csv`
- Create: `test/facts/<region>.test.ts`, `test/facts/helpers.ts` (6a only)

**Interfaces:**
- Consumes: `loadPeriods`, `worldAt`, `checkCoverage`, the real atoms.
- Produces (6a, in `helpers.ts`): `holder(year: number, atom: string): Holder | undefined`; `exists(year: number, polity: string): boolean`, both reading the real `data/periods.csv`.

**Rules for every row:** find the date in a treaty, a UN record (`un.org` member states list, `treaties.un.org`), a government page, or the CIA World Factbook. Cite that page. If only a secondary source could be found, mark it `secondary`. Never write a date from memory. The checklists below are from general knowledge and say what to look for; they are not sources, and a checklist item that research shows to be wrong is corrected, with a line in the pull request.

**Steps for each region task:**

- [ ] **Step 1: Write the region's fact tests** (listed below), each as `expect(exists(year, polity)).toBe(...)` or `expect(holder(year, atom)?.polity).toBe(...)`.
- [ ] **Step 2: Run them.** Expected: FAIL (no rows yet).
- [ ] **Step 3: Research and write the rows.**
- [ ] **Step 4: Add a region coverage test:** `checkCoverage` over the region's atoms, 1945 to `lastFullYear()`, returns `[]`.
- [ ] **Step 5: Run `npm run check`.** Expected: PASS.
- [ ] **Step 6: Commit** (`feat: <region> periods, 1945 to today`).

**6a Europe and the USSR.** Look for: the USSR to 1991 and its fifteen successors; East and West Germany 1949 to 1990, the occupation zones before, the Saar 1947 to 1956; Berlin is one atom and goes with East Germany (note the approximation in the row); Yugoslavia to 1991/1992, then its republics, Serbia and Montenegro to 2006, Kosovo 2008; Czechoslovakia to 1992; Trieste 1947 to 1954; Cyprus 1960, Malta 1964; Iceland; the Baltic states inside the USSR. Facts: 1985 `ussr` exists, `germany-east` and `germany-west` exist, `germany` does not; 1991 `ussr` does not exist, `russia` does; 1990 `germany` exists; 1992 `czechoslovakia` exists, 1993 it does not; 2005 `montenegro` does not exist, 2006 it does; 2007 `kosovo` does not exist, 2008 it does.

**6b Africa.** Look for: each colony's independence date and ruler before it; French West Africa and French Equatorial Africa as rulers' groupings (each territory its own polity, ruled by France); Egypt and Syria as the United Arab Republic 1958 to 1961; Tanganyika and Zanzibar joining 1964; Eritrea federated with Ethiopia 1952, independent 1993; South West Africa to Namibia 1990; Western Sahara (Spanish to 1976; after that follow Natural Earth's unit and say so in the row); South Sudan 2011; Somalia's union of the British and Italian territories 1960; Cameroon's union 1961; Rhodesia and Nyasaland 1953 to 1963. Facts: 1959 `nigeria` has ruler `united-kingdom`, 1960 it has none; 1992 `eritrea` does not exist, 1993 it does; 2010 `south-sudan` does not exist, 2011 it does; 1959 `uar` exists, 1962 it does not; 1989 `namibia` has a ruler, 1990 none.

**6c Asia and the Middle East.** Look for: British India to 1947, India and Pakistan, Bangladesh 1971, Goa 1961, Sikkim 1975; Burma 1948, Ceylon 1948; Korea 1948; China and Taiwan (follow Natural Earth's units; say so), Tibet 1951, Hong Kong 1997, Macau 1999; French Indochina, North and South Vietnam 1954 to 1976 (provinces split near the 17th parallel; note the approximation); Malaya 1957, Malaysia 1963, Singapore 1965, Brunei 1984; Indonesia 1949, West New Guinea 1963, East Timor 1975 and 2002; Israel 1948 (follow Natural Earth's units for Palestine; say so); North and South Yemen to 1990; the Gulf states 1961 to 1971; the Philippines 1946; Mongolia; Japan's occupation ending 1952 is not drawn. Facts: 1946 `india-british` exists, 1947 `india` and `pakistan` exist; 1970 `bangladesh` does not exist, 1971 it does; 1975 `vietnam-south` exists, 1976 `vietnam` exists and `vietnam-south` does not; 1989 `yemen-north` exists, 1990 `yemen` does; 2001 `timor-leste` does not exist, 2002 it does.

**6d The Americas and Oceania.** Look for: Newfoundland joining Canada 1949; Caribbean independences (Jamaica, Trinidad 1962 and after), the West Indies Federation 1958 to 1962; Guyana 1966, Suriname 1975, Belize 1981; Greenland and other dependencies with their rulers; Papua New Guinea 1975; Pacific island independences; Hawaii and Alaska are United States throughout. Facts: 1948 the Newfoundland atom's polity is `newfoundland`, 1949 it is `canada`; 1974 `papua-new-guinea` has a ruler, 1975 none; 1980 `belize` has ruler `united-kingdom`, 1981 none.

### Task 7: World coverage gate

**Files:**
- Create: `test/coverage.test.ts`
- Modify: `.github/workflows/ci.yml`

- [ ] **Step 1: Write the test:** `checkCoverage` over all real atoms, 1945 to `lastFullYear()`, with `data/unclaimed.json`, equals `[]`; on failure print the first 20 problems as `year atom kind polities`.
- [ ] **Step 2: Run it.** Expected: PASS if 6a to 6d are complete; any failure names the atom and year to fix in `periods.csv`.
- [ ] **Step 3: Commit** (`test: whole-world coverage gate`).

### Task 8: Distinct maps and spans

**Files:**
- Create: `src/spans.ts`, `test/spans.test.ts`

**Interfaces:**
- Consumes: `worldAt`, `Atom`.
- Produces: `MIN_VISIBLE_KM2 = 3000`; `fingerprint(world: Map<string, Holder>, atoms: Atom[]): string`; `type MapSpan = { id: string; startYear: number; endYear: number }`; `distinctMaps(periods: Period[], atoms: Atom[], from: number, to: number): MapSpan[]`. `id` is `m` plus the first 12 hex characters of the SHA-256 of the fingerprint.

The fingerprint is built from polity and ruler, never from names. A polity whose atoms sum to less than `MIN_VISIBLE_KM2` in that year is left out of it.

- [ ] **Step 1: Write the failing tests**

```ts
test("a rename does not start a new map", ...);              // same polity, new name, 1971: one span
test("independence of a large colony starts a new map", ...); // ruler set then null, area 900000: two spans, split at the year of change
test("independence of a tiny island does not", ...);          // area 400: one span
test("spans are contiguous and cover from..to", () => {
  const spans = distinctMaps(ps, atoms, 1945, 1960);
  expect(spans[0].startYear).toBe(1945); expect(spans.at(-1)!.endYear).toBe(1960);
  spans.slice(1).forEach((s, i) => expect(s.startYear).toBe(spans[i].endYear + 1));
});
test("a map that returns after a change gets its own span", ...); // A, B, A: three spans, first and third share an id
```

Write each elided body with the `P(...)` helper from Task 5 and exact expected arrays.

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm run check`.** Expected: PASS.
- [ ] **Step 5: Commit** (`feat: distinct maps and answer spans`).

### Task 9: Colours, clues and compiled maps

**Files:**
- Create: `src/colours.ts`, `src/clues.ts`, `src/compile.ts`, `scripts/build.ts`, `test/colours.test.ts`, `test/clues.test.ts`, `test/compile.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `PALETTE_SIZE = 8`; `assignColours(periods: Period[], neighbours: Array<[string, string]>): Map<string, number>` (polity to 0..7). A polity with a ruler takes its ruler's index.
  - `cluesFor(span: MapSpan, periods: Period[], atoms: Atom[]): string[]`, at most 3, each `"<name> exists (<start year> to <end year>)"` or `"<name> exists (since <start year>)"`, picked from visible polities whose own lifetime brackets the span most tightly.
  - `npm run build` writes:
    - `dist/maps/<id>.play.json`: TopoJSON, one geometry per polity, `properties: { c: number, d: 0 | 1 }` and nothing else. Geometry order is shuffled with a seed derived from `id`.
    - `dist/maps/<id>.reveal.json`: `{ names: Array<{ name: string | null; ruler: string | null }> }`, index-aligned with the play file's geometries. `ruler` is the ruler's name for that year, not its slug.
    - Unclaimed atoms (`data/unclaimed.json`) are joined into one geometry with `c: PALETTE_SIZE` (the neutral colour), `d: 0` and a `null` name.
    - `dist/index.json`: `{ era: "modern", firstYear, lastYear, maps: Array<{ id, startYear, endYear, clues: string[] }> }`. One entry per span, so an id can appear more than once.

- [ ] **Step 1: Write the failing tests**

```ts
test("independent neighbours never share a colour; a colony takes its ruler's", () => { /* 6 polities in a ring plus one colony */ });
test("colours do not depend on the year", () => { /* same polity, two periods: one index */ });
test("clues pick the tightest brackets and format the years", () => {
  expect(cluesFor({ id: "m1", startYear: 1975, endYear: 1975 }, ps, atoms)[0]).toBe("East Germany exists (1949 to 1990)");
});
test("a play file carries only c and d", async () => {
  const topo = JSON.parse(await readFile("dist/maps/" + anyId + ".play.json", "utf8"));
  const text = JSON.stringify(topo);
  for (const g of Object.values(topo.objects)[0].geometries) expect(Object.keys(g.properties).sort()).toEqual(["c", "d"]);
  expect(text).not.toMatch(/name|year|start|end|polity|A0:|A1:/i);
});
test("a play file is under 350 KB", ...);
test("no ring spans more than 180 degrees of longitude", ...); // decode with topojson-client, check every ring's lon range
test("reveal names line up with play geometries", ...);
```

The three `dist` tests run after `npm run build` and are skipped when `sources/` is absent.

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement `assignColours`** (greedy, most-neighbours first, over every pair that is ever adjacent in any year).
- [ ] **Step 4: Implement `cluesFor`.**
- [ ] **Step 5: Implement `compile` and `scripts/build.ts`:** for each distinct id, join atoms per polity with mapshaper's dissolve, cut at the 180° line, simplify with shared borders kept, quantize, write the three outputs. Neighbour pairs come from `topojson-client`'s `neighbors`. Tune simplification until the size test passes and borders still read at 4× zoom; record the chosen values as named constants.
- [ ] **Step 6: Run `npm run build && npm run check`.** Expected: PASS; the build prints the number of distinct maps and the largest file's size.
- [ ] **Step 7: Commit** (`feat: compile play maps, reveals and index`).

### Task 10: Release the compiled files

**Files:**
- Create: `.github/workflows/release.yml`
- Modify: `README.md`

**Interfaces:**
- Produces: on a tag `v*`, a GitHub Release with `globeyear-data-<tag>.tgz` (the `dist/` folder) and its SHA-256 in the release notes. The site pins a tag and a checksum.

- [ ] **Step 1: Write `release.yml`:** on tag `v*`: fetch, build, check, tar `dist/`, create the release with `gh release create`. Comment: about three Actions minutes per release.
- [ ] **Step 2: Tag `v0.1.0` and push the tag.** Needs Peter's yes (it publishes a release, private while the repository is private).
- [ ] **Step 3: Verify:** `gh release view v0.1.0` lists the asset.
- [ ] **Step 4: Commit README notes** (`docs: how releases work`).

### Task 11: Load the older eras' snapshots

Peter's ask: start the older eras' work now. This adds the data; no game mode uses it yet. It is the task that brings GPL-3.0 data into the repository.

**Files:**
- Modify: `sources.manifest.json`, `scripts/fetch-sources.ts`, `scripts/build.ts`, `README.md`
- Create: `src/snapshots.ts`, `data/eras.json`, `test/snapshots.test.ts`

**Interfaces:**
- Produces: `type Snapshot = { year: number; features: Array<{ name: string | null; ruler: string | null; precision: 1 | 2 | 3; geometry: MultiPolygon }> }`; `loadSnapshot(geojson: unknown, year: number): Snapshot`; `yearFromFilename(name: string): number` (`world_bc1500.geojson` gives `-1500`, `world_1492.geojson` gives `1492`); `data/eras.json` mapping `early-modern` (1492 to 1880), `medieval` (500 to 1492) and `classical-ancient` (-3000 to 500) to snapshot years; build output `dist/snapshots/<year>.play.json` and `.reveal.json` in the same formats as Task 9, plus `dist/snapshots/index.json`.

- [ ] **Step 1: Pin the source:** add each `world_*.geojson` before 1880 to the manifest, with URLs on one commit SHA of `aourednik/historical-basemaps` (never `master`) and real checksums.
- [ ] **Step 2: Write the failing tests**

```ts
test("years parse from file names", () => {
  expect(yearFromFilename("world_bc1500.geojson")).toBe(-1500);
  expect(yearFromFilename("world_1492.geojson")).toBe(1492);
  expect(() => yearFromFilename("places.geojson")).toThrow();
});
test("an unnamed feature is kept as unclaimed land", () => {
  expect(loadSnapshot(fc([{ NAME: null, SUBJECTO: null, BORDERPRECISION: 1 }]), 800).features[0]).toMatchObject({ name: null, ruler: null, precision: 1 });
});
test("ruler is set only when SUBJECTO differs from NAME", ...);
test("a feature with a missing or odd precision is graded 1", ...);
```

- [ ] **Step 3: Run them.** Expected: FAIL.
- [ ] **Step 4: Implement `src/snapshots.ts`** and extend the build. Unnamed features get colour index `PALETTE_SIZE` (neutral) and no reveal name.
- [ ] **Step 5: Run `npm run build && npm run check`.** Expected: PASS; one play file per snapshot year.
- [ ] **Step 6: Update `README.md`:** credit historical-basemaps, its licence and the pinned commit; say this data is GPL-3.0 and that pre-1880 borders are historians' estimates.
- [ ] **Step 7: Commit** (`feat: load pre-1880 snapshots`).

---

## Not in this plan

- 1880 to 1944 rows. Their own plan, after this one; they need shapes Natural Earth cannot give.
- Any website code. See `2026-12-01-globeyear-site-m1.md`.
