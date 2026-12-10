// The daily schedule: which map, year and starting view each day's puzzle shows. Day n is row n of the `daily` table.
// Server only: the schedule holds every coming day's map and answer year, which the browser must never see.
//
// The schedule is a run of cycles. A cycle is every distinct map of the catalogue once, in a random order, so a map
// comes back only after all the others have been shown, and a long quiet span of years counts once. A cycle never
// starts with the map that ended the one before it, so no map is shown two days running. The one exception is a
// catalogue with a single distinct map: then every day is that map, as there is nothing else to show.
//
// Cycles are made on the server ahead of time and stored, so the order cannot be worked out from the site's code.
// ensureSchedule appends whole cycles only, so every call starts a cycle where the previous one ended and the rule
// above holds across calls; the days past the one asked for are simply scheduled early. A stored day is never changed.
//
// One exception, once (Peter, 10 December 2026: "get rid of the future set dates, tomorrow should have the new years
// added to the modern potential years played"): migration 0008_redraw-modern-days deletes the modern days nobody has
// opened, here and in the five-map schedule (day_round), so they are drawn again with the maps data release v0.4.0
// added, 1880 to 1944. The rule: every modern day up to and including the last one with a puzzle row stays as it was;
// the days after it go. The cycle the cut falls in is left short, and ensureSchedule appends whole cycles after the
// last kept day as it always does, the first starting with a map other than that day's. The older eras' days stay.
// Migration 0009_redraw-modern-days-8-apart (Peter, the same day: "Do 8 apart and can you update today's so it has the
// 1880 ones as well") cut the modern days again, from day 8 on, mainly the five-map ones (src/server/five-map-schedule.ts).
// Here it deletes the days after day 7 and after the last one-map daily anyone opened, so a played one stays with every
// day before it (run from 12:00 UTC on 11 December 2026, the days after the last modern day anyone opened, as 0008).
//
// Each older era has a schedule of its own (the era_daily table, ensureEraSchedule), made the same way with one more
// rule, Peter's decision C (docs/older-eras-proposal.md, section 6): two days running are at least ERA_DAY_GAP maps
// apart in the era's list of spans in time order, across the joins of cycles too, since an older era's neighbouring
// maps differ by one or two changes and can look nearly the same. Its days are numbered as the modern ones (day 1 is
// DAILY_EPOCH), and it starts at the first day anyone asks for, less two (spacedCycle, eraStart).
import "server-only";
import { randomBytes } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import type { OlderEra } from "../game/eras";
import { yearsIn } from "../game/years";
import { distinctIds, loadCatalogue, spanFor } from "./catalogue";
import type { Catalogue, MapEntry } from "./catalogue";
import { db as defaultDb } from "./db/client";
import type { Db } from "./db/client";
import { daily, eraDaily } from "./db/schema";
import { eraCentre, viewNear } from "./era-view";

/**
 * Numbers in [0, 1) from node:crypto: 48 random bits over 2^48. A double holds 48 bits exactly, so the number is never
 * rounded up to 1, and picking one of n things from it is uneven by at most n / 2^48, nothing at any size the site
 * meets. (randomInt cannot give this directly: its range must be under 2^48.)
 */
export function secureRandom(): number {
  return randomBytes(6).readUIntBE(0, 6) / 2 ** 48;
}

/** A whole number from 0 to n - 1, drawn with `rng`. Throws if `rng` gives anything outside [0, 1). */
function below(n: number, rng: () => number): number {
  const r = rng();
  if (!(r >= 0 && r < 1)) throw new Error("the random number generator must give numbers in [0, 1)");
  return Math.floor(r * n);
}

/**
 * Every id once, in a random order (a Fisher-Yates shuffle of a copy; `ids` is left as it is). When there is more than
 * one id, the first is never `previousLast`, the map shown the day before. Every order that obeys that is equally
 * likely: if the shuffle puts `previousLast` first, it swaps places with an id picked evenly from the rest.
 * Throws if an id appears twice, since a cycle shows each map once.
 */
export function buildCycle(ids: string[], rng: () => number, previousLast?: string): string[] {
  if (new Set(ids).size !== ids.length) throw new Error("a cycle needs distinct map ids");
  const cycle = [...ids];
  for (let i = cycle.length - 1; i > 0; i--) {
    const j = below(i + 1, rng);
    [cycle[i], cycle[j]] = [cycle[j], cycle[i]];
  }
  if (cycle.length > 1 && cycle[0] === previousLast) {
    const k = 1 + below(cycle.length - 1, rng);
    [cycle[0], cycle[k]] = [cycle[k], cycle[0]];
  }
  return cycle;
}

/**
 * A year inside one of the spans of `entries`, the catalogue entries of one map id. Every year of every span is
 * equally likely, so a map's long span is its answer more often than its short one, in proportion to their years.
 * (The spans of one id never share a year in the catalogue, since a year has one map.) A span from BC to AD skips
 * year 0, which does not exist. Throws on no entries.
 */
export function pickYear(entries: MapEntry[], rng: () => number): number {
  const total = entries.reduce((sum, e) => sum + yearsIn(e.startYear, e.endYear), 0);
  if (entries.length === 0 || total <= 0) throw new Error("pickYear needs at least one span");
  let index = below(total, rng);
  for (const e of entries) {
    const years = yearsIn(e.startYear, e.endYear);
    if (index < years) {
      const year = e.startYear + index;
      return e.startYear < 0 && year >= 0 ? year + 1 : year;
    }
    index -= years;
  }
  throw new Error("unreachable: the index is below the total of the spans");
}

/** Peter's decision C: two days running of an older era are at least this many maps apart in its list of spans. */
export const ERA_DAY_GAP = 5;

/**
 * The gap an era of `n` maps keeps: ERA_DAY_GAP once it has 2 * ERA_DAY_GAP + 2 maps (the real eras have 116 to 151),
 * else the largest gap its maps can keep day after day, so a small era (a test's, or a cut-down release) still runs.
 * n maps keep a gap g across the joins of cycles only from n = 2g + 2: with 2g, the two middle maps have one neighbour
 * each that is far enough, so every cycle would start and end on them and the joins put them side by side.
 * One map keeps no gap: it is shown every day.
 */
export function gapFor(n: number): number {
  if (n <= 1) return 0;
  return Math.max(1, Math.min(ERA_DAY_GAP, Math.floor((n - 2) / 2)));
}

/** How many shuffles spacedCycle tries at each step down before it asks for less. A real era needs one or two. */
const SPACED_TRIES = 2_000;

/**
 * One shuffle-and-mend try at a cycle whose neighbours are all `far` from each other, the first from `previousLast`
 * when there is one: a Fisher-Yates shuffle, then one pass from the front that, wherever a place is too close to the
 * one before it, swaps in the first later place that is far enough, looking from a random point. Places already passed
 * are never moved, so when the pass ends every neighbour is far enough. Null when the pass cannot mend the shuffle.
 */
function mendedShuffle(n: number, rng: () => number, far: (a: number, b: number) => boolean, previousLast?: number): number[] | null {
  const cycle = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = below(i + 1, rng);
    [cycle[i], cycle[j]] = [cycle[j], cycle[i]];
  }
  for (let k = 0; k < n; k++) {
    const before = k === 0 ? previousLast : cycle[k - 1];
    if (before === undefined || far(before, cycle[k])) continue;
    const later = n - 1 - k;
    const from = later > 0 ? below(later, rng) : 0;
    let mended = false;
    for (let step = 0; step < later; step++) {
      const m = k + 1 + ((from + step) % later);
      if (far(before, cycle[m])) {
        [cycle[k], cycle[m]] = [cycle[m], cycle[k]];
        mended = true;
        break;
      }
    }
    if (!mended) return null;
  }
  return cycle;
}

/**
 * Every place 0 to n - 1 of an era's list of spans once, in a random order in which two neighbours are at least `gap`
 * places apart and never `sameMap` (two places showing one world that came back); the first is the same distance from
 * `previousLast`, the place shown the day before, when there is one.
 *
 * It never throws, so a stored schedule can always go on, whatever the data build wrote (a world that comes back, an
 * era of few maps). When no order keeps `gap` it keeps the largest gap it can, down to none; when even that cannot keep
 * a different map from yesterday's (A, B, A must start and end on A), it lets that one join repeat. Each step down
 * gets SPACED_TRIES shuffles (mendedShuffle); a real era keeps its full gap at the first.
 */
export function spacedCycle(
  n: number,
  rng: () => number,
  gap: number,
  previousLast?: number,
  sameMap: (a: number, b: number) => boolean = (a, b) => a === b,
): number[] {
  if (n <= 1) return n === 1 ? [0] : [];
  const tryAll = (g: number, last: number | undefined, same: (a: number, b: number) => boolean) => {
    const far = (a: number, b: number) => Math.abs(a - b) >= g && !same(a, b);
    for (let attempt = 0; attempt < SPACED_TRIES; attempt++) {
      const cycle = mendedShuffle(n, rng, far, last);
      if (cycle) return cycle;
    }
    return null;
  };
  for (const last of [previousLast, undefined]) {
    for (let g = gap; g >= 0; g--) {
      const cycle = tryAll(g, last, sameMap);
      if (cycle) return cycle;
    }
  }
  // only places, with no rule at all: a plain shuffle, which always succeeds
  return tryAll(0, undefined, () => false)!;
}

/** Hundredths of a degree in each range: lon -180.00 to 179.99, lat -50.00 to 60.00. */
const LON_STEPS = 360 * 100;
const LAT_STEPS = 110 * 100 + 1;

/**
 * A starting view: the longitude and latitude the globe turns to. Longitude is -180 up to but not including 180 (which
 * is the same meridian as -180); latitude is -50 to 60, both included, so the view is never deep in the polar seas.
 * Both are whole hundredths of a degree: a `real` column keeps about seven significant digits, so a value like
 * -179.99 reads back from the database exactly as it was picked.
 */
export function pickView(rng: () => number): { lon: number; lat: number } {
  return {
    lon: (-180 * 100 + below(LON_STEPS, rng)) / 100,
    lat: (-50 * 100 + below(LAT_STEPS, rng)) / 100,
  };
}

/** What ensureSchedule works with; each defaults to the real one. Tests pass their own database and catalogue. */
export type ScheduleDeps = { db?: Db; catalogue?: Catalogue; rng?: () => number };

/**
 * The key of the transaction-scoped advisory lock that ensureSchedule holds while it appends: 0x5c4ed01e, a fixed
 * number read as "schedule". No other code takes this key; a later lock must pick its own.
 */
export const SCHEDULE_LOCK = 0x5c4ed01e;

/**
 * The most days one call of ensureSchedule may add past the last stored day: a year. In normal running a request adds
 * at most one cycle, as the schedule is always within a day or two of today. A gap this wide means DAILY_EPOCH is set
 * years in the past (or the site has had no daily request for a year), and filling it in one request would write
 * thousands of rows, so ensureSchedule refuses instead. With whole cycles the rows written by one call stay under
 * MAX_SCHEDULE_GAP plus one cycle.
 */
export const MAX_SCHEDULE_GAP = 366;

/**
 * The key of the lock ensureEraSchedule holds while it appends to one era's schedule: Postgres's hash of
 * "schedule:<era>", taken with hashtextextended in the query, as the spread's lock is (src/server/rounds.ts).
 */
const eraLockName = (era: OlderEra) => `schedule:${era}`;

/** The last stored day, its map and year, or undefined when the schedule is empty. */
async function lastDay(database: Pick<Db, "select">) {
  const [last] = await database
    .select({ number: daily.number, mapId: daily.mapId, year: daily.year })
    .from(daily)
    .orderBy(desc(daily.number))
    .limit(1);
  return last;
}

/**
 * Makes sure the schedule has a row for every day from 1 to `upTo`, appending whole cycles after the last stored day
 * until it does. The first cycle appended starts with a map other than the last stored day's. Stored rows are never
 * changed (two exceptions: migrations 0008 and 0009, in the header above). Throws an error with code "schedule_too_far", writing nothing, when `upTo` is more than MAX_SCHEDULE_GAP
 * days past the last stored day. Each cycle is written in one statement, and all of them in one transaction, so a
 * failure writes nothing.
 *
 * Safe to call at once from many requests or servers: the appending runs under a Postgres advisory lock taken for
 * the transaction, so callers append one after another, and each reads the last day only once it holds the lock.
 */
export async function ensureSchedule(upTo: number, deps: ScheduleDeps = {}): Promise<void> {
  if (!Number.isSafeInteger(upTo) || upTo < 1) throw new Error("upTo must be a whole number from 1");
  const catalogue = deps.catalogue ?? loadCatalogue();
  const ids = distinctIds(catalogue);
  if (ids.length === 0) throw new Error("the catalogue has no maps");
  const database = deps.db ?? defaultDb();
  const rng = deps.rng ?? secureRandom;

  // Most calls find the day already scheduled. Stored days are never removed, so a day seen here stays scheduled,
  // and the lock is only taken when something has to be written. (Migrations 0008 and 0009 removed days, once each,
  // under this lock: a day seen here just before is read back as missing, which fails that one request; its retry
  // appends the day.)
  const seen = await lastDay(database);
  if (seen && seen.number >= upTo) return;
  // Checked once, before the lock: days are never removed, so the gap can only be smaller once the lock is held.
  if (upTo - (seen?.number ?? 0) > MAX_SCHEDULE_GAP) {
    throw Object.assign(new Error(`the schedule is more than ${MAX_SCHEDULE_GAP} days short of the day asked for: check DAILY_EPOCH`), {
      code: "schedule_too_far",
    });
  }

  const entries = new Map<string, MapEntry[]>(ids.map((id) => [id, []]));
  for (const m of catalogue.maps) entries.get(m.id)?.push(m);

  await database.transaction(
    async (tx) => {
      // Held until this transaction ends, by commit or rollback, so it is never left behind.
      await tx.execute(sql`select pg_advisory_xact_lock(${SCHEDULE_LOCK}::bigint)`);
      const last = await lastDay(tx);
      let number = last?.number ?? 0;
      // The map the last day shows in this catalogue: a release that renamed it gives it its new id here (spanFor).
      let previous = last ? (spanFor(catalogue, last.mapId, last.year)?.id ?? last.mapId) : undefined;
      while (number < upTo) {
        const rows = buildCycle(ids, rng, previous).map((mapId) => {
          const view = pickView(rng);
          number += 1;
          return { number, mapId, year: pickYear(entries.get(mapId) ?? [], rng), viewLon: view.lon, viewLat: view.lat };
        });
        // Five parameters a row; Postgres takes up to 65,535 in a statement, so a cycle may hold 13,107 maps.
        await tx.insert(daily).values(rows);
        previous = rows[rows.length - 1].mapId;
      }
    },
    // Read committed (Postgres's default, set here so a changed database default cannot undo it): each statement sees
    // what was committed before it began, so the read after the lock sees the days the previous holder of the lock
    // appended. Under repeatable read the transaction's snapshot would be taken before the wait and would miss them.
    { isolationLevel: "read committed" },
  );
}

/**
 * What ensureEraSchedule works with: the era's catalogue (loaded by the caller), the database, the random numbers and
 * the data folder its play files are in (for the starting views).
 */
export type EraScheduleDeps = { db?: Db; catalogue: Catalogue; rng?: () => number; dataDir?: string };

/** The era's last stored day, its map and year, or undefined when its schedule is empty. */
async function lastEraDay(database: Pick<Db, "select">, era: OlderEra) {
  const [last] = await database
    .select({ number: eraDaily.number, mapId: eraDaily.mapId, year: eraDaily.year })
    .from(eraDaily)
    .where(eq(eraDaily.era, era))
    .orderBy(desc(eraDaily.number))
    .limit(1);
  return last;
}

/**
 * The first day of an older era's schedule, when the first request for it asks for `upTo`: two days before, or day 1.
 * A request asks for the server's UTC date or a day either side (src/game/dates.ts), so no later request asks for a day
 * before this one, and nothing is written for the days before anyone could play the era.
 */
export const eraStart = (upTo: number): number => Math.max(1, upTo - 2);

/** The era's first stored day, its map and year, or undefined when its schedule is empty. */
async function firstEraDay(database: Pick<Db, "select">, era: OlderEra) {
  const [first] = await database
    .select({ number: eraDaily.number, mapId: eraDaily.mapId, year: eraDaily.year })
    .from(eraDaily)
    .where(eq(eraDaily.era, era))
    .orderBy(eraDaily.number)
    .limit(1);
  return first;
}

/** Whether the era's schedule has a row for day `number`. */
async function hasEraDay(database: Pick<Db, "select">, era: OlderEra, number: number): Promise<boolean> {
  const [row] = await database
    .select({ number: eraDaily.number })
    .from(eraDaily)
    .where(and(eq(eraDaily.era, era), eq(eraDaily.number, number)))
    .limit(1);
  return row !== undefined;
}

/**
 * ensureSchedule for an older era: makes sure its schedule (era_daily) has a row for `upTo`. Days after the last
 * stored one are appended as whole cycles; each cycle is spacedCycle over the era's spans in time order, with gapFor's
 * gap, its first day far enough from the last stored one. An empty schedule starts at eraStart(upTo). A day before
 * the first stored one (a request admitted for an earlier date that reached the lock after a later date had started
 * the schedule) is filled in backwards, from the first stored day down, under the same rules. Each day opens facing
 * the largest polity of its map, give or take a small offset (src/server/era-view.ts). Stored rows are never changed.
 * The same refusals and the same safety as ensureSchedule: schedule_too_far more than MAX_SCHEDULE_GAP days from the
 * stored days, one transaction, and an advisory lock per era, so two requests at once write one after the other.
 */
export async function ensureEraSchedule(era: OlderEra, upTo: number, deps: EraScheduleDeps): Promise<void> {
  if (!Number.isSafeInteger(upTo) || upTo < 1) throw new Error("upTo must be a whole number from 1");
  if (deps.catalogue.era !== era) throw new Error("the catalogue is not this era's");
  const spans = [...deps.catalogue.maps].sort((a, b) => a.startYear - b.startYear);
  if (spans.length === 0) throw new Error("the catalogue has no maps");
  const database = deps.db ?? defaultDb();
  const rng = deps.rng ?? secureRandom;

  // Most calls find the day already there; stored days are never removed.
  if (await hasEraDay(database, era, upTo)) return;
  const seenFirst = await firstEraDay(database, era);
  const seenLast = await lastEraDay(database, era);
  const short = seenLast && seenFirst ? Math.max(upTo - seenLast.number, seenFirst.number - upTo) : 0;
  if (short > MAX_SCHEDULE_GAP) {
    throw Object.assign(new Error(`the ${era} schedule is more than ${MAX_SCHEDULE_GAP} days from the day asked for`), {
      code: "schedule_too_far",
    });
  }

  // Each map's centre for its starting view, read before the lock is taken (each play file once per process).
  const centres = new Map<string, { lon: number; lat: number } | null>();
  for (const span of spans) if (!centres.has(span.id)) centres.set(span.id, await eraCentre(span.id, era, deps.dataDir));

  const gap = gapFor(spans.length);
  const sameMap = (a: number, b: number) => spans[a].id === spans[b].id;
  /** The place of a stored day's span; undefined when the data changed and its span is gone. */
  const placeOf = (day: { mapId: string; year: number }) => {
    const at = spanFor(deps.catalogue, day.mapId, day.year);
    const place = at ? spans.indexOf(at) : -1;
    return place === -1 ? undefined : place;
  };
  const rowFor = (number: number, place: number) => {
    const span = spans[place];
    const centre = centres.get(span.id);
    // a map with no held land (none in the real eras) opens anywhere, as a modern one does
    const view = centre ? viewNear(centre, rng) : pickView(rng);
    return { era, number, mapId: span.id, year: pickYear([span], rng), viewLon: view.lon, viewLat: view.lat };
  };

  await database.transaction(
    async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${eraLockName(era)}, 0))`);
      if (await hasEraDay(tx, era, upTo)) return;
      const first = await firstEraDay(tx, era);
      const last = await lastEraDay(tx, era);

      if (first && upTo < first.number) {
        // Backwards from the day before the first stored one: each cycle's first place is far from the day after it.
        let number = first.number;
        let after = placeOf(first);
        while (number > upTo) {
          const places = spacedCycle(spans.length, rng, gap, after, sameMap);
          const rows = [];
          for (const place of places) {
            if (number <= upTo) break;
            number -= 1;
            rows.push(rowFor(number, place));
            after = place;
          }
          await tx.insert(eraDaily).values(rows);
        }
        return;
      }

      let number = last?.number ?? eraStart(upTo) - 1;
      let previous = last ? placeOf(last) : undefined;
      while (number < upTo) {
        const places = spacedCycle(spans.length, rng, gap, previous, sameMap);
        await tx.insert(eraDaily).values(places.map((place) => rowFor((number += 1), place)));
        previous = places[places.length - 1];
      }
    },
    { isolationLevel: "read committed" },
  );
}
