# Globeyear Site, Milestone 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A playable Globeyear on a test address: the daily puzzle and random rounds for 1945 to today, one guess scored by distance, a reveal, personal stats and a share text, with no accounts.

**Note, 10 December 2026:** the palette menu and Old atlas this plan describes were replaced by a light and a dark theme (Peter, 10 December 2026): Ink and wash is the light theme, the site follows the device's setting, and a sun and moon button picks the other (`site/README.md`, "Light and dark"). The plan below is kept as it was written.

**Amended 2 December 2026** for Peter's decisions after the data build (design section 17): one repository with the site in `site/`; country names drawn on the globe from the start; the "Ink and wash" palette with "Old atlas" as a second choice; code written by Opus 5.5 at extra-high effort and checked by the session's model; CodeRabbit reviews each pull request once.

**Architecture:** One Next.js app in the `site/` folder of the `globeyear` repository, beside the data build at the root. The server holds the compiled maps and their answers, hands the browser the map and its names under a random puzzle id, and scores the single guess; the year, the span, the clues and the map's id stay on the server until the guess is stored. Postgres keeps puzzles, the daily schedule and results under an anonymous player id from a signed cookie. The globe is D3's orthographic projection on a canvas, with names drawn on it like a printed globe.

**Tech Stack:** Node 24, Next.js 16.4.6, React 19.3.1, TypeScript 7.0.2, Postgres 17 (Docker locally), drizzle-orm 0.45.4, drizzle-kit 0.31.11, postgres 4.2.0, Zod 4.6.7, d3-geo 3.1.2, d3-drag 3.0.1, d3-zoom 3.0.1, versor 1.0.1, topojson-client 3.1.0, Vitest 5.1.2, @playwright/test 1.65.2, ESLint 10.16.0. Versions read from the npm registry on 2026-12-01. Before using a Next.js or Drizzle API, read its current documentation (Context7); do not write it from memory.

**Spec:** `docs/superpowers/specs/2026-12-01-globeyear-design.md` (sections 7, 9, 10 personal stats only, 11, 12, 14, and 17, which amends them).

**Depends on:** the data build at the repository root (done; release `v0.1.0` published 2 December 2026). The reference for how names are drawn is the tested prototype, `~/Globeyear/prototype/index.html`.

**How the work runs:** each task is its own branch and pull request into `main`. The coder is Opus 5.5 at extra-high effort; the session's model briefs it, checks the result itself (tests, a real browser, its own probes) and only then opens the pull request. CodeRabbit reviews once when it opens, and only once: its settings give no review on later pushes, and nobody asks it for another (Peter has five CodeRabbit reviews an hour, so at most five pull requests are opened in any hour). The session's model checks each of CodeRabbit's points against the code, has real ones fixed, and answers the rest with the reason. When CI passes again it merges the pull request itself, as on Playthroughd (Peter, 2 December 2026), and then tells Peter what CodeRabbit said and what was done.

## Global Constraints

- Repository: `gaborpw/globeyear`, **private**, checked out at `~/Globeyear/globeyear-data` (the folder keeps its old name). All site files live under `site/`, with their own `package.json`; the root stays the data build. Paths in this plan are relative to `site/` unless they start with `.github/` or `docs/`.
- The browser never receives a year, a span, a clue or a map id before the guess is stored. Names ARE sent before the guess (design section 17): the play file and its names go out together. The play file is sent as it is built.
- The globe's rotation always carries a tiny fixed offset (`[0.0137, 0.0071]` degrees), so no view is centred on a round number: d3 mis-paints a shape whose corner lies exactly on the horizon.
- One stored result per player per puzzle. A second guess never changes the first.
- Every `/api` input is parsed with Zod; bodies over 2 KB are refused; every query goes through Drizzle (parameterised).
- A POST whose `Origin` header is present and is not the site's own origin is refused (`bad_request`), and POST bodies must be `application/json`. With the SameSite cookie, that is the cross-site forgery protection.
- Every error answer is `{ error: string, code: string, requestId: string }`. People see a sentence; detail goes to the server log with the request id. Logs never hold a cookie value.
- Secrets (`DATABASE_URL`, `PLAYER_COOKIE_SECRET`) come from the environment and a git-ignored `.env`. `.env.example` lists names only.
- Scoring is out of 100 and scaled to the era's range (Peter, 2 December 2026, the "gentle curve"): with `range = lastYear - firstYear` and `scale = 0.5 * range`, 100 inside the span; otherwise `Math.round(100 * Math.exp(-distance / scale))`. For 1945 to 2025: 1 year off 98, 3 off 93, 5 off 88, 10 off 78, 21 off 59, 40 off 37.
- The day changes at the player's local midnight. The server accepts a local date within one day of its own UTC date.
- Antique look only. Country names are drawn on the globe from the start, as in the prototype. Palette: "Ink and wash" by default, "Old atlas" as a second choice remembered on the device. No borders-only hard mode in this milestone.
- UI copy: sentence case, no exclamation marks, verbs on buttons ("Guess", "Share", "Play a random year").
- The foot of every page says "Borders are approximate, drawn for world scale" and links to Credits.
- Conventional Commits. Every change through a pull request once the repository has a remote.

## Review Focus

1. A player at UTC+14 or UTC-12: their local date is a day ahead of or behind the server's. Both get that date's daily. A date two days off is refused. Test in Task 7.
2. Two tabs or a double tap submit a guess at once: one result is stored, both answers show the same score. Test in Task 7.
3. Year input that is not a whole number in range (`19.5`, `1e3`, `-5`, empty, pasted text): the Guess button explains and nothing is sent; the server refuses the same. Tests in Tasks 7 and 9.
4. A stored puzzle whose map is missing after a data update: the round says the puzzle was retired and offers a new one, never an error page. Test in Task 7.
5. Cookies blocked or cleared: the game still plays, random rounds included (with cookies blocked every request may be a new player, so nothing but stats and the already-played reveal may depend on the player staying the same); stats start again; the page says progress is kept on this browser. Tests in Tasks 6 and 7.
6. Dragging the globe on a phone must not scroll the page, and pinching must not zoom the page. Test in Task 8.
7. Names on a turning globe: a name must never sit outside its country, overlap another name, flip upside down or jump about while dragging, and drawing them must not make the drag stutter. Tests in Task 8.
8. A name that hints at the year is fine; the year itself is not. Nothing sent before the guess may hold a year, a span, a clue or a map id, in a body, a header or an address. Test in Task 7.

---

### Task 1: App, tooling and CI

**Files:**
- Create, under `site/`: the Next.js app (`src/app/layout.tsx`, `src/app/page.tsx`, config files), `vitest.config.ts`, `playwright.config.ts`, `docker-compose.yml`, `.env.example`, `.gitignore`, `.nvmrc`, `README.md`
- Create, at the repository root: `.github/workflows/site.yml`, `docs/` (copied from `~/Globeyear/docs`)
- Modify, at the root: `.github/workflows/ci.yml` (run only when a data path changes), `README.md` (one paragraph: what `site/` is), `.coderabbit.yaml` (path rules for `site/**`)

**Interfaces:**
- Produces, in `site/`: npm scripts `dev`, `build`, `lint`, `typecheck`, `test` (Vitest), `test:e2e` (Playwright), `check` (`lint`, `typecheck`, `test`); Postgres 17 on `localhost:5433` (database, user and password all `globeyear`, local only) from `docker compose up -d`.

- [ ] **Step 1: Read the current create-next-app documentation** (Context7) and scaffold into `site/` with TypeScript, App Router, `src/` directory, ESLint, no Tailwind. The root `package.json`, `tsconfig.json` and `vitest.config.ts` belong to the data build and are not touched; check that the root `npm run check` still passes and does not pick up files under `site/`.
- [ ] **Step 2: Pin the Tech Stack versions exactly** in `site/package.json`; `site/.nvmrc` holds `24`; `engines.node` is `>=24`.
- [ ] **Step 3: Add Vitest and Playwright** with one trivial passing test each (`test/smoke.test.ts`: `expect(1 + 1).toBe(2)`; `e2e/smoke.spec.ts`: the home page answers 200).
- [ ] **Step 4: Write `docker-compose.yml`** (Postgres 17, port 5433, a named volume) and `.env.example` (`DATABASE_URL=`, `PLAYER_COOKIE_SECRET=`, `DAILY_EPOCH=`, `DATA_RELEASE=`, `DATA_SHA256=`).
- [ ] **Step 5: Bring the docs into the repository:** copy `~/Globeyear/docs` to `docs/` at the root (design, plans, the rulings file). Read each file first: nothing with a secret or a private address may be committed. The folder outside the repository is left in place until Peter says to remove it.
- [ ] **Step 6: Write `site.yml`:** on pull request and push to `main`, only when `site/**` or the workflow itself changes; `permissions: contents: read`; every action pinned to a full commit as in `ci.yml`; a Postgres 17 service; working directory `site`; `npm ci --ignore-scripts` unless a dependency needs its install script (say which and why); `npm run check`, `npm audit --audit-level=high`, `npm run build`, `npx playwright install --with-deps chromium`, `npm run test:e2e`. Until Task 2 the tests use fixture data only, so this workflow does not build the map data. Comment: its cost in Actions minutes, measured on the first run. Give the root `ci.yml` a `paths` filter so a change under `site/` or `docs/` alone does not run the data build.
- [ ] **Step 7: Run `npm run check && npm run build`** in `site/`, and the root `npm run check`. Expected: PASS.
- [ ] **Step 8: Commit on a branch and open a pull request.** The repository already exists; nothing is created.

### Task 2: Bring in the compiled data

**Files:**
- Create: `scripts/sync-data.ts`, `src/server/catalogue.ts`, `test/catalogue.test.ts`, `test/fixtures/data/` (an `index.json` with three maps, their play and reveal files)

**Interfaces:**
- Produces:

```ts
type MapEntry = { id: string; startYear: number; endYear: number; clues: string[] };
type Catalogue = { era: "modern"; firstYear: number; lastYear: number; maps: MapEntry[] };
loadCatalogue(dir?: string): Catalogue                 // reads <dir>/index.json once, validates with Zod
distinctIds(c: Catalogue): string[]                    // unique map ids, index order
spanFor(c: Catalogue, mapId: string, year: number): MapEntry | undefined  // the entry of that id containing year
playFile(mapId: string, dir?: string): Promise<Buffer | null>   // null when missing
reveal(mapId: string, dir?: string): Promise<{ names: Array<{ name: string | null; ruler: string | null }> } | null>
```

- A `null` name is unclaimed land (Antarctica): it gets no name on the globe, and tapping it shows nothing.

- `npm run data` fills `site/data/` (git-ignored) with `index.json` and `maps/`, one of two ways:
  - **local** (the default, for development and CI): copies them from the repository's own `dist/`; if `dist/index.json` is missing it stops with "run `npm run build` at the repository root first";
  - **release** (when `DATA_RELEASE` is set, for the deployed build): downloads `globeyear-data-<DATA_RELEASE>.tgz` from that GitHub release, checks it against `DATA_SHA256`, and unpacks it. A mismatch stops the build and prints both values.
  `predev` and `prebuild` run it. Only `index.json` and files under `maps/` are taken; anything else in the source is ignored.

- [ ] **Step 1: Write the failing tests** on the fixture: `loadCatalogue` returns 3 maps; `distinctIds` drops a repeated id; `playFile("nope")` resolves to `null`; a map id containing `/` or `..` is refused with `Error("bad map id")`; an `index.json` missing `endYear` throws naming the field.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement `catalogue.ts`.** Map ids must match `/^m[0-9a-f]{12}$/`.
- [ ] **Step 4: Implement `scripts/sync-data.ts`** (both ways; tests for the local way on a temp folder, and for the checksum mismatch with a fake archive; the download itself is not tested). From this task on, `site.yml` builds the map data before the site's tests (root `npm ci --ignore-scripts`, `npm run fetch`, `npm run build`, with the same sources cache as `ci.yml`), and the end-to-end tests run on the real maps.
- [ ] **Step 5: Run `npm run check`.** Expected: PASS.
- [ ] **Step 6: Commit** (`feat: load the compiled map catalogue`).

### Task 3: Scoring

**Files:**
- Create: `src/game/score.ts`, `test/score.test.ts`

**Interfaces:**
- Produces: `distance(guess: number, span: { startYear: number; endYear: number }): number`; `score(distance: number, range: { min: number; max: number }): number` (`SCORE_SHARE = 0.5`); `squares(score: number): number` (0 to 10, `Math.round(score / 10)`).

- [ ] **Step 1: Write the failing test**

```ts
test("distance is years outside the span", () => {
  const s = { startYear: 1949, endYear: 1953 };
  expect([1949, 1951, 1953, 1948, 1960].map(g => distance(g, s))).toEqual([0, 0, 0, 1, 7]);
});
test("score falls gently from 100, at a pace set by the era's range", () => {
  const modern = { min: 1945, max: 2025 };
  expect([0, 1, 3, 5, 10, 21, 40, 80].map(d => score(d, modern))).toEqual([100, 98, 93, 88, 78, 59, 37, 14]);
  const ancient = { min: -3000, max: 500 };
  expect([100, 500, 1000].map(d => score(d, ancient))).toEqual([94, 75, 56]);
  expect(() => score(1, { min: 2000, max: 2000 })).toThrow();   // a range with no width cannot set a pace
});
test("squares", () => { expect([100, 66, 4, 0].map(squares)).toEqual([10, 7, 0, 0]); });
```

- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it.** Expected: PASS.
- [ ] **Step 5: Commit** (`feat: scoring`).

### Task 4: Database schema

**Files:**
- Create: `src/server/db/schema.ts`, `src/server/db/client.ts`, `drizzle.config.ts`, `drizzle/` (generated migration), `test/db/helpers.ts`, `test/db/schema.db.test.ts`

**Interfaces:**
- Produces tables (all ids `uuid` with a database default, all times `timestamptz`):
  - `player(id, created_at)`
  - `daily(number integer primary key, map_id text, year integer, view_lon real, view_lat real)`
  - `puzzle(id, kind text check in ('daily','random'), map_id text, year integer, view_lon real, view_lat real, daily_number integer null references daily, player_id uuid null references player on delete cascade, created_at)`; unique on `daily_number` where kind is `daily`
  - `result(id, player_id references player on delete cascade, puzzle_id references puzzle on delete cascade, guess_year integer, distance integer, score integer, local_date date, took_ms integer, created_at)`; unique `(player_id, puzzle_id)`
- `db` (Drizzle client from `DATABASE_URL`); `test/db/helpers.ts` exports `withDb(fn)` that runs migrations on a fresh schema and drops it after.
- `year` on `puzzle` and `daily` is the hidden answer year; it never leaves the server before the guess.

- [ ] **Step 1: Read Drizzle's current documentation** for the Postgres schema, migrations and the `postgres` driver.
- [ ] **Step 2: Write the failing database tests:** inserting two results for one player and puzzle fails on the unique constraint; deleting a player deletes their results and their random puzzles; `kind = 'weekly'` is refused.
- [ ] **Step 3: Run them** (`docker compose up -d` first). Expected: FAIL, no tables.
- [ ] **Step 4: Write the schema, generate the migration, commit both.**
- [ ] **Step 5: Run `npm run check`.** Expected: PASS.
- [ ] **Step 6: Commit** (`feat: database schema`).

### Task 5: The daily schedule

**Files:**
- Create: `src/server/schedule.ts`, `src/game/dates.ts`, `test/schedule.test.ts`, `test/dates.test.ts`, `test/db/schedule.db.test.ts`

**Interfaces:**
- Consumes: `Catalogue`, `distinctIds`, `db`.
- Produces:

```ts
dailyNumber(localDate: string, epoch: string): number        // epoch day is #1; throws before the epoch
acceptsLocalDate(localDate: string, nowUtc: Date): boolean   // within one calendar day of the UTC date
buildCycle(ids: string[], rng: () => number, previousLast?: string): string[]  // each id once; first differs from previousLast when ids.length > 1
pickYear(entries: MapEntry[], rng: () => number): number     // a year inside one of that id's spans
pickView(rng: () => number): { lon: number; lat: number }    // lon -180..180, lat -50..60
ensureSchedule(upTo: number): Promise<void>                  // fills daily rows 1..upTo, appending whole cycles; safe to call twice at once
```

- Randomness for the schedule comes from `node:crypto`; tests pass a seeded `rng`.

- [ ] **Step 1: Write the failing tests**

```ts
test("numbers count from the epoch", () => {
  expect(dailyNumber("2027-01-01", "2027-01-01")).toBe(1);
  expect(dailyNumber("2027-03-01", "2027-01-01")).toBe(60);
  expect(() => dailyNumber("2026-12-31", "2027-01-01")).toThrow();
});
test("local dates one day either side of UTC are accepted", () => {
  const now = new Date("2027-01-10T12:00:00Z");
  expect(["2027-01-09", "2027-01-10", "2027-01-11"].every(d => acceptsLocalDate(d, now))).toBe(true);
  expect(["2027-01-08", "2027-01-12", "not-a-date", "2027-02-30"].some(d => acceptsLocalDate(d, now))).toBe(false);
});
test("a cycle uses each id once and never repeats across the join", () => {
  const ids = ["a", "b", "c", "d"]; const rng = seeded(7);
  const one = buildCycle(ids, rng); const two = buildCycle(ids, rng, one.at(-1));
  expect([...one].sort()).toEqual(ids); expect(two[0]).not.toBe(one.at(-1));
});
```

Database test: `ensureSchedule(10)` on 4 ids writes rows 1 to 10 with no id twice in a row; calling it twice concurrently still leaves exactly 10 rows.

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** `ensureSchedule` takes a Postgres advisory lock for its transaction.
- [ ] **Step 4: Run `npm run check`.** Expected: PASS.
- [ ] **Step 5: Commit** (`feat: daily schedule`).

### Task 6: The anonymous player

**Files:**
- Create: `src/server/player.ts`, `test/player.test.ts`, `test/db/player.db.test.ts`

**Interfaces:**
- Produces: `signPlayer(id: string, secret: string): string` (`<uuid>.<base64url HMAC-SHA256>`); `readPlayer(cookie: string | undefined, secret: string): string | null` (constant-time compare); `getOrCreatePlayer(): Promise<{ id: string; isNew: boolean }>` reading and setting cookie `__Host-gy_player` (httpOnly, Secure, SameSite=Lax, Path=/, no Domain, Max-Age two years; set again on every visit, so the expiry slides (Chrome keeps a cookie at most 400 days)). It was `gy_player` until the pre-launch security audit added the `__Host-` prefix; a browser that still sends `gy_player` keeps its player (the value is set again under the new name and the old name is expired).
- When the browser blocks cookies, every request gets a new player. That is expected: the game must not need the player to stay the same between two requests to play a round (Task 7 makes the puzzle id the key to a round).

- [ ] **Step 1: Write the failing tests:** a signed value reads back to its id; a changed id, a changed signature, a missing dot, an empty string and `undefined` all read as `null`; a value signed with another secret reads as `null`. Database test: a valid cookie whose player row is gone gets a new player.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Starting the server with `PLAYER_COOKIE_SECRET` unset or under 32 characters is an error at boot.
- [ ] **Step 4: Run `npm run check`.** Expected: PASS.
- [ ] **Step 5: Commit** (`feat: anonymous player cookie`).

### Task 7: The game API

**Files:**
- Create: `src/server/errors.ts`, `src/server/ratelimit.ts`, `src/server/rounds.ts`, `src/app/api/daily/route.ts`, `src/app/api/random/route.ts`, `src/app/api/puzzle/[id]/map/route.ts`, `src/app/api/guess/route.ts`, `test/ratelimit.test.ts`, `test/db/rounds.db.test.ts`, `test/db/api.db.test.ts`

**Interfaces:**
- Consumes: Tasks 2 to 6.
- Produces:

```ts
// before the guess: nothing that hints at the year
type PuzzleView = { puzzleId: string; kind: "daily" | "random"; number: number | null;
  range: { min: number; max: number }; view: { lon: number; lat: number }; result: RoundResult | null };
type RoundResult = { guess: number; distance: number; score: number;
  span: { startYear: number; endYear: number }; clues: string[] };

GET  /api/daily?date=YYYY-MM-DD   -> 200 PuzzleView
POST /api/random                  -> 200 PuzzleView          (puzzle owned by this player)
GET  /api/puzzle/{id}/map         -> 200 the play file, Cache-Control: private, no-store
GET  /api/puzzle/{id}/names       -> 200 { names: Array<{ name: string | null; ruler: string | null }> }, in the play file's order, Cache-Control: private, no-store
POST /api/guess  { puzzleId: uuid, year: integer, tookMs: integer 0..86400000, localDate: "YYYY-MM-DD" } -> 200 RoundResult
```

- `localDate` on a guess is the browser's own calendar date (`localDate()` of Task 9). It is checked with `acceptsLocalDate` (`bad_date` when it is more than a day off the server's UTC date) and stored as the result's `local_date`, for daily and random rounds alike.
- A puzzle id is a random UUID and works as the key to its round: whoever holds it may fetch its map and names and guess on it, as for a daily. The server sends a random puzzle's id only to the request that created it, and the puzzle still records that player. This is what keeps random play working when cookies are blocked (Review Focus 5). A guess is always stored under the guessing request's own player.
- A daily date that the server accepts but that falls before `DAILY_EPOCH` is `bad_date`, never an error page.
- Error codes: `bad_request` 400, `bad_date` 400, `not_found` 404 (unknown puzzle), `already_guessed` is not an error: a repeat guess answers 200 with the stored `RoundResult`, `puzzle_retired` 410, `too_many` 429, `internal` 500.
- `fail(code, status, message)` and `internal(err, where)` in `errors.ts` write the one error shape and log with a request id.
- `limit(key: string, max: number, windowMs: number, now?: number): boolean` in `ratelimit.ts`, in memory, with at most 10,000 keys kept. Limits per player and per IP: guesses 30 a minute, new puzzles 60 a minute. (Since 10 December 2026 the limits per IP are five times these, 150 and 300, so a classroom on one network can play together, and the key cap is 50,000: `site/src/server/ratelimit.ts`.)

- [ ] **Step 1: Write the failing tests**
  - `limit`: the 31st call in a window is refused; the next window allows again; key count never exceeds the cap.
  - Rounds, against Postgres with the fixture data:
    - the `PuzzleView` for a fresh daily, serialised, matches none of `/year|span|map_?id|clue/i` except the key `range`; the same holds for every response header of the daily, map and names answers, and no address the page requests before the guess contains a map id (`/m[0-9a-f]{12}/`);
    - the names answer lines up with the play file (same length; `name` is null exactly where the shape's `c` is 8) and is served under the same rules as the map (anyone holding the puzzle id, `puzzle_retired` when the file is missing);
    - `range` is the era's `{ min: firstYear, max: lastYear }`, the same for every puzzle;
    - a guess stores a row and returns the span and clues; `distance` and `score` match `score.ts`;
    - a second guess with another year returns the first result unchanged, and one row exists;
    - twenty guesses fired at once leave one row and twenty identical answers;
    - `year` of `19.5`, `"1960"`, `1e9`, `1944` (below range) and a missing `year` are each `bad_request`; a body over 2 KB is `bad_request`;
    - `date=2027-01-12` when the server's UTC date is `2027-01-10` is `bad_date`; `2027-01-11` and `2027-01-09` are served and have different puzzle numbers; a date the server accepts but that falls before `DAILY_EPOCH` is `bad_date`;
    - a guess whose `localDate` is two days off the server's UTC date, or not a real date, is `bad_date` and stores nothing; an accepted one is stored as the result's `local_date`;
    - player B, holding the id of player A's random puzzle, is served its map and names, and B's guess is stored as B's own result and leaves A's untouched; an unknown puzzle id is `not_found`; a daily's map is served to anyone;
    - with no cookie on any request (cookies blocked), creating a random puzzle, fetching its map and names, and guessing on it all succeed;
    - a puzzle whose play file is missing answers `puzzle_retired` on map and on guess;
    - a POST to `/api/guess` or `/api/random` with `Origin: https://evil.example` is `bad_request` and stores nothing; one with a form content type is `bad_request`;
    - the map answer is byte-identical to the fixture play file.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement `rounds.ts`** (`getDaily(playerId, localDate)`, `newRandom(playerId)`, `getMap(playerId, puzzleId)`, `getNames(playerId, puzzleId)`, `guess(playerId, puzzleId, year, tookMs, localDate)`), then the five thin route handlers (add `src/app/api/puzzle/[id]/names/route.ts`). The guess is an insert with `on conflict do nothing` followed by a read, so the race needs no lock.
- [ ] **Step 4: Run `npm run check`.** Expected: PASS.
- [ ] **Step 5: Commit** (`feat: game API`).

### Task 8: The globe

**Files:**
- Create: `src/game/palette.ts`, `src/components/Globe.tsx`, `src/components/globe/draw.ts`, `src/components/globe/pick.ts`, `src/components/globe/labels.ts`, `test/palette.test.ts`, `test/pick.test.ts`, `test/labels.test.ts`, `e2e/globe.spec.ts`

**Interfaces:**
- Produces: `PALETTES: Record<"ink-and-wash" | "old-atlas", { sea, ink, paper, neutral, land: string[8] }>` with the exact colour values of the prototype's two palettes; `colourFor(palette, c: number, d: 0 | 1): string` (the land colour, mixed 55% towards `paper` when `d` is 1, `neutral` when `c` is 8 or more); `draw(ctx, map, view, palette, labels | null): void`; `pick(map, view, x: number, y: number): number | null` (index of the geometry under a point, `null` on sea or off the globe); `labelsFor(features, names): Label[]` (worked out once per map) and `drawLabels(ctx, labels, view, palette)` (each frame); `<Globe map names view palette onPick? />`.
- The palette choice is kept in `localStorage` (`gy_palette`); "ink-and-wash" when unset or unreadable.

**The reference is the prototype** (`~/Globeyear/prototype/index.html`, read it first): its drawing, its palettes, its rotation offset and all of its label code were built and checked in a browser. Port that behaviour into typed modules; do not redesign it. The label rules, from design section 17: independent countries in spaced serif capitals, dependent territories in lighter italic with the ruler in brackets when it fits ((Br.), (Fr.), (Port.) and the rest of the prototype's table); size follows the country, between about 9 and 22 px, and a name too small to fit is not drawn until the player zooms in; the roomiest inside point is the anchor, up to three for a big country, the one in best view used and kept steady while dragging; a thin country's name may lie along it, never upside down; a long name is shortened only when the full one cannot fit; no two names overlap, larger countries first; only the near side, fading at the rim. Everything costly is worked out once per map.

- [ ] **Step 1: Read the prototype** and list, in the task report, each behaviour ported and where it now lives. The palette is decided (design section 17): no mockup.
- [ ] **Step 2: Write the failing tests:** `colourFor` on "ink-and-wash": `(2, 0)` is `land[2]`; `(2, 1)` is a different, lighter colour; `(8, 0)` is `neutral`; all 8 land colours are distinct in both palettes; every land colour has contrast of at least 3 to 1 against `ink`. `pick` on a two-square fixture returns 0, 1 and `null` for a point in each square and in the sea, and `null` for a point on the far side of the globe. `labelsFor` on a small fixture (a big square, a long thin strip, a tiny square, a dependent square, an unnamed square): the unnamed one gets no label; every anchor lies inside its own shape; the big square's name is upright and the strip's is turned along it and not upside down at any view; the dependent's text is its name and its tag is the bracketed short form of its ruler; a name of four long words has a shorter printed form that changes only the listed words. `drawLabels` into a recording context: at 1x the tiny square's name is not drawn and at 4x it is; no two drawn boxes overlap; a label whose anchor is on the far side is not drawn; sweeping the view in half-degree steps, a big shape's name is drawn in every frame in which its anchor region is in view and changes place at most a few times (pin the number).
- [ ] **Step 3: Run them.** Expected: FAIL.
- [ ] **Step 4: Implement `palette.ts`** with the prototype's two palettes, then `draw` (orthographic, clip angle 90, the rotation offset from Global Constraints, sea disc, land fill by `colourFor`, ink borders from `topojson.mesh`, the soft shading that makes the disc read as a ball, device-pixel-ratio aware), `pick` (`projection.invert` then `geoContains`) and `labels.ts`.
- [ ] **Step 5: Implement `<Globe>`:** drag with `d3-drag` and `versor`; wheel and pinch zoom with `d3-zoom`, scale clamped 1 to 4 (the map files are drawn for that); redraw in `requestAnimationFrame`; CSS `touch-action: none` on the canvas; all listeners removed on unmount; redraw on resize and when the bar under the globe changes height.
- [ ] **Step 6: Write the browser test** (phone viewport, real map data): the canvas is not blank (some pixel differs from the page background); dragging 100px across it changes the picture and leaves `window.scrollY` at 0; with the view centred exactly on longitude 0, latitude 0 the sea is still the sea colour at the disc's centre when that point is ocean (the round-view guard); a drag of 300px across the newest map keeps every frame under 50 ms in the test browser (say the measured figure); switching the palette changes the land colours and survives a reload.
- [ ] **Step 7: Run `npm run check && npm run test:e2e`.** Expected: PASS.
- [ ] **Step 8: Commit** (`feat: antique globe`).

### Task 9: The round

**Files:**
- Create: `src/game/share.ts`, `src/game/yearInput.ts`, `src/components/YearPicker.tsx`, `src/components/Reveal.tsx`, `src/components/Round.tsx`, `src/components/HowToPlay.tsx`, `src/lib/api.ts`, `src/app/random/page.tsx`, `test/share.test.ts`, `test/yearInput.test.ts`, `e2e/round.spec.ts`
- Modify: `src/app/page.tsx`, `src/app/layout.tsx`

**Interfaces:**
- Consumes: the API of Task 7, `<Globe>`, `squares`.
- Produces: `parseYear(text: string, range: { min: number; max: number }): { ok: true; year: number } | { ok: false; message: string }`; `shareText(r: { number: number | null; distance: number; score: number }, url: string): string`; `localDate(now?: Date): string` (the browser's own calendar date, `YYYY-MM-DD`).

- Share text, exactly (a call: the row of squares; the emoji after the score is Task 10b's score band):

```
Globeyear #12
Off by 4 years
🟫🟫🟫🟫🟫🟫🟫🟫⬜⬜ 84/100 🎯
https://<site>
```

  Distance 0 reads `Exact`; distance 1 reads `Off by 1 year`; a random round's first line is `Globeyear, random year`. The third line ends with 👑 for 100, 🏆 for 90 to 99, 🎯 for 75 to 89, and nothing below 75.

- Messages from `parseYear`: empty is `Enter a year`; not a whole number is `Enter a whole year, like 1975`; out of range is `Pick a year from <min> to <max>`.

- [ ] **Step 1: Write the failing tests** for `shareText` (the four cases above, exact strings) and `parseYear` (`"1975"` ok; `""`, `"19.5"`, `"1e3"`, `"abc"`, `"-5"`, `"1944"`, `"3000"` each with its message; `" 1975 "` ok).
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement `share.ts` and `yearInput.ts`.**
- [ ] **Step 4: Build the round screen.** `/` loads the daily for `localDate()`; `/random` posts for a new puzzle. The globe fills the screen above a bottom bar holding the slider, the number box and Guess. Guess shows `parseYear`'s message inline and sends nothing when it fails. The map and its names load together and the names are on the globe from the first paint. Tapping a country shows its full name, and "ruled by" when it has a ruler, before and after the guess. A small control switches the palette between "Ink and wash" and "Old atlas". After the guess: score in large numerals, "Off by N years" or "Exact", the span, the clues, Share (copies `shareText`; says "Copied"), "Play a random year". A daily already played opens straight on its reveal. `puzzle_retired` shows "This puzzle was retired." with "Play a random year". Any other failure shows "Can't reach Globeyear. Check your connection and try again." How to play opens as a sheet on first visit, remembered in `localStorage`.
- [ ] **Step 5: Write the browser test** with the fixture data and a fixed daily: open `/`, close How to play, type a year, press Guess, see a score between 0 and 100 and the span; reload and see the same reveal with Guess gone; type `19.5` on `/random` and see `Enter a whole year, like 1975` with no request to `/api/guess`.
- [ ] **Step 6: Run `npm run check && npm run test:e2e`.** Expected: PASS.
- [ ] **Step 7: Commit** (`feat: play a round`).

### Task 10: Personal stats

**Files:**
- Create: `src/game/streak.ts`, `src/server/stats.ts`, `src/app/api/stats/route.ts`, `src/components/Stats.tsx`, `test/streak.test.ts`, `test/db/stats.db.test.ts`
- Modify: `src/components/Round.tsx`

**Interfaces:**
- Produces: `streaks(dailyNumbers: number[], today: number): { current: number; best: number }` (current counts back from `today`, or from `today - 1` when today is unplayed); `GET /api/stats` giving `{ daily: { played, current, best, average, buckets: number[11] }, random: { played, average } }` for the cookie's player only; `buckets[i]` counts daily scores with `squares(score) === i`.

- [ ] **Step 1: Write the failing tests:** `streaks([1,2,3,5,6], 6)` is `{ current: 2, best: 3 }`; `streaks([1,2,3], 4)` is `{ current: 3, best: 3 }`; `streaks([1,2,3], 5)` is `{ current: 0, best: 3 }`; `streaks([], 9)` is zeros. Database test: player B's stats do not count player A's results; a player with no results gets zeros, not an error.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement,** and add a Stats sheet (streak, best, played, average, a bar per bucket) with the line "Your progress is kept on this browser."
- [ ] **Step 4: Run `npm run check`.** Expected: PASS.
- [ ] **Step 5: Commit** (`feat: personal stats and streak`).

### Task 10b: Stats extras and sharing

Peter chose this on 2 December 2026, after research into how MapTap, Worldle, Krillion, WhenTaken and Wordle show scores and streaks.

**Files:**
- Create: `src/game/milestones.ts`, `src/game/countdown.ts`, `src/game/calendar.ts`, `src/server/spread.ts`, `src/app/api/puzzle/[id]/spread/route.ts`, `src/lib/share.ts`, `src/components/RevealDaily.tsx`, `src/components/ShareButton.tsx`, `src/components/Calendar.tsx`, `src/components/Calendar.module.css`, `test/milestones.test.ts`, `test/countdown.test.ts`, `test/calendar.test.ts`, `test/db/spread.db.test.ts`, `e2e/extras.spec.ts`
- Modify: `src/game/share.ts`, `src/server/stats.ts`, `src/server/api.ts`, `src/lib/api.ts`, `src/components/Reveal.tsx`, `src/components/Stats.tsx`, `src/components/Round.tsx`, their CSS, `src/server/security-headers.ts` (a comment only), and the tests that pin the old shapes

**What it built:**
- **Countdown and the streak rule.** After a daily the reveal says "Next puzzle in 5h 12m", counted to the player's own midnight and updated each minute (`nextPuzzleText` in `countdown.ts`), and on a streak "Come back tomorrow to keep your 5-day streak". The Stats sheet says "Play the daily before your midnight to keep your streak. Random rounds don't count."
- **Today's spread.** `GET /api/puzzle/{id}/spread` answers `{ players, average, buckets: number[11], beaten }`, only to a player with a stored result for that daily (anything else, a random puzzle included, is `not_found`), from one aggregate query grouped by squares, `private, no-store`, counted in the "puzzle" rate limit with stats. `beaten` is the share of the other results with a strictly lower score, rounded down. Under five results only `players` is given: `beaten` and `average` are null and the buckets zero. (Changed after the audit: only results whose browser sent its cookie back count, at most three per address per daily, so one address alone cannot supply the other four results; several addresses together, or comparing two reads over time, still can.) The reveal shows "You scored higher than 64% of today's players" (or "Not enough players yet today"), with "Today's average" and eleven small bars behind a "How everyone did" toggle, so the panel keeps its height on a phone.
- **Best score and a calendar.** `GET /api/stats` adds `daily.bestScore` (the best daily score; `daily.best` was already the best streak) and `daily.days: [{ date, score, distance }]` by the result's stored local date. The Stats sheet shows "Best score" with the other numbers, and a month calendar: each day played shows its score on a shade by squares and is labelled for screen readers ("3 December: 86, off by 6 years"); arrow buttons move between months, back to the first month played.
- **Streak milestones.** Badges at 5, 14, 30 and 100 days of best streak in the Stats sheet, earned ones in ink, the rest faded, the next with "N days to go" (counted from the current streak); the reveal says "New streak: 14 days" when a daily guess makes the current streak equal one.
- **Score-band emoji** at the end of the share text's third line (Task 9's example above).
- **Sharing.** Share and a new Share stats (`statsShareText`: "Globeyear stats", "Streak 5 🔥 (best 12)", "Played 30 · average 78", the address) use `navigator.share({ text })` where there is one, and copy, saying "Copied", where it is missing or fails for anything but the player closing the sheet. `web-share` was never turned off in `Permissions-Policy`; a test now pins that.

### Task 11: Hardening and the fixed pages

**Files:**
- Create: `src/proxy.ts` or the file Next.js 16 documents for response headers, `src/app/credits/page.tsx`, `src/app/not-found.tsx`, `src/app/error.tsx`, `e2e/headers.spec.ts`
- Modify: `src/app/layout.tsx`, `next.config.ts`

- [ ] **Step 1: Read Next.js 16's documentation** on security headers and Content Security Policy.
- [ ] **Step 2: Write the failing browser test:** every page answers with `Content-Security-Policy` (default-src 'self'; no remote scripts; frame-ancestors 'none'), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Strict-Transport-Security` in production; `/credits` names Natural Earth and says "Borders are approximate, drawn for world scale"; an unknown address shows the not-found page with a link home.
- [ ] **Step 3: Run it.** Expected: FAIL.
- [ ] **Step 4: Implement** the headers, the Credits page (sources, licences, the rules for disputed borders and for "ruled from elsewhere" from design section 8), the footer line on every page, and plain not-found and error pages.
- [ ] **Step 5: Run `npm run check && npm run test:e2e`.** Expected: PASS.
- [ ] **Step 6: Commit** (`feat: security headers and credits`).

### Task 11b: Security audit before the test address

Peter's choice (2 December 2026): the full audit runs once, when the site is built and before it goes on any public address.

**Stopped, 3 December 2026 (Peter: too expensive to finish).** The run stopped in its hunting phase; no finding was independently validated. Its partial report stays at `~/security-audit-skill/globeyear/run-1/REPORT.md`, marked incomplete. This gate on Task 12 is lifted (design section 17, item 11). The three leads and the main hardening notes were fixed in PRs 18, 19 and 20; what was never reviewed is listed as an accepted gap in Peter's private security-gaps note (kept outside the repository).

- [ ] **Step 1: Run Peter's `security-audit` skill in full audit mode** on the repository (standard profile). It reads the code, launches its own checking agents and writes its report under `~/security-audit-skill/globeyear/`, outside the repository. It changes no code and touches nothing live.
- [ ] **Step 2: Every `confirmed` finding is fixed before Task 12,** each fix with a test that fails without it, through the same pull-request flow. Every `needs_validation` item goes to Peter with what would settle it.
- [ ] **Step 3: Give Peter the report's summary** in plain words: what was found, what was fixed, what is left and why.

### Task 12: The test address

Changes a live service. Every step here needs Peter's yes in that session, and the Railway connector is read-only until he gives it.

**Files:**
- Create: `Dockerfile` or `railway.json` (whichever Railway's current documentation recommends for Next.js), `scripts/migrate.ts`, `docs/deploy.md`

- [ ] **Step 1: Read Railway's current documentation** for deploying Next.js with Postgres and for a pre-deploy command.
- [ ] **Step 2: Write `scripts/migrate.ts`** (runs Drizzle migrations; the pre-deploy command) and `docs/deploy.md` (the variables by name, never by value; how a release of the data is pinned; that the service's root directory is `site/`).
- [ ] **Step 3: With Peter's yes:** create the Railway project and its Postgres; set the service's root directory to `site`; set `DATABASE_URL` (reference), `PLAYER_COOKIE_SECRET` (generated on Railway, never shown), `DAILY_EPOCH` (the UTC day before the first deploy, so a player whose local date is still the day before gets puzzle number 1 rather than `bad_date`), `DATA_RELEASE` and `DATA_SHA256` (the deployed build takes the map files from that release, so it does not rebuild them); connect the `globeyear` repository; deploy `main`. The release is private while the repository is: say in `docs/deploy.md` how the build reads it, and never put a token in the repository.
- [ ] **Step 4: Verify on the generated address:** play the daily on a phone and a laptop; `curl -sI` shows the security headers; log the `X-Forwarded-For`, `X-Real-IP` and `X-Forwarded-Host` headers one request carries on Railway and set the rate limiter's client address to match (`TRUSTED_PROXY_HOPS` in `src/server/http.ts`, or `X-Real-IP`), since Railway's own forum disagrees on what its edge sends: with the wrong hop every player shares one limit; `/api/daily?date=<today>` holds no year; a second device gets the same puzzle number.
- [ ] **Step 5: Commit** (`chore: deploy to the test address`), and give Peter the link.

---

## Not in this plan

- Accounts, leaderboards, friends, legal pages, the domain: milestones 2 to 4.
- A borders-only hard mode (names off). Peter may want it later.
- 1880 to 1944, and the older eras as game modes.
