// The five-map daily's stored schedule (docs/five-map-daily.md, sections 2 and 3): ensureDaySchedule writes each era's
// five-map days, round by round, to the day_round table, from FIVE_MAP_FROM's day on. Server only: the schedule holds
// every coming day's maps and answer years, which the browser must never see.
//
// Each call appends whole cycles of the pure generator (dayCycle in src/server/day-schedule.ts), cut into days of five,
// after the last stored day, as ensureSchedule does for the one-map days; the last day of a cycle may be short, and is
// stored as it is: the next cycle starts by finishing it (the open day). A stored round is never changed.
//
// One exception, once (Peter, 10 December 2026, as in src/server/schedule.ts): migration 0008_redraw-modern-days deletes
// the modern days after the last one anyone opened (the last with a puzzle row), so they are drawn again with the maps
// data release v0.4.0 added, 1880 to 1944. It holds this module's lock for the modern era while it deletes. Every kept
// day is whole (a round's puzzle is made only once its day's fifth round is stored), so the schedule then ends on a
// whole day part way through a cycle, with no open day. The next call starts a whole new cycle the day after, reading
// the kept days (and the one-map days before the switch) as the days before, so rules 1 to 4 hold across the cut as
// at any join of cycles. The cycle the cut falls in is left short: its maps not shown yet wait for the new cycle, where
// every place has its slot, and its maps already shown may come back in the new cycle after R days.
//
// And once more, the same day (Peter, 10 December 2026: "Do 8 apart and can you update today's so it has the 1880 ones
// as well"; told it would delete today's plays, "Redraw today too"): the modern era's gap became 8 places
// (MODERN_DAY_GAP in src/server/day-schedule.ts), and migration 0009_redraw-modern-days-8-apart deletes the modern days
// from day 8 (10 December 2026, drawn before 1880 to 1944 were in) on, played or not, with their rounds' puzzles and
// results, so they are drawn again under the new gap from the whole 1880 to 2025 catalogue. It runs only while day 8
// can still be played somewhere (before 12:00 UTC on 11 December 2026, by the database's clock); run later, it deletes
// only the days after the last one anyone opened, as 0008 does. Either way days 1 to 7 stay, the last kept day is whole
// (day 7, or the last day opened), and the next call starts a new cycle the day after it, as after 0008.
//
// An era's places are the generator's: an older era's spans in time order, each with its id (a world that comes back is
// one map at two places), a year from that span, and a view near its largest polity (src/server/era-view.ts), as its
// one-map days have; the modern era's distinct map ids in time order, a year from any of the id's spans and a random
// view, as its one-map days have. Every era keeps its gap inside a day and against the day before (rules 3 and 4): the
// older eras DAY_GAP, 5 places, and the modern era MODERN_DAY_GAP, 8, since 10 December 2026 (dayGapOf). A stored view
// whose middle is on the sea is drawn again on land when the round's puzzle is made (plannedOnLand, src/server/rounds.ts);
// the stored round keeps its own.
//
// What was shown before is read back through the catalogue (spanFor), so a map a later release renamed, and aliased,
// still counts as shown, and a map the data no longer has is passed over: the last R days (five-map days, or, before
// the switch, the one-map days of `daily` or `era_daily`) and the open day's stored rounds. Nothing stored can stop it.
import "server-only";
import { and, asc, eq, gte, lte, max, min, sql } from "drizzle-orm";
import type { Era } from "../game/eras";
import { spanFor } from "./catalogue";
import type { Catalogue, MapEntry } from "./catalogue";
import { db as defaultDb } from "./db/client";
import type { Db } from "./db/client";
import { daily, dayRound, eraDaily } from "./db/schema";
import { cutIntoDays, DAY_MAPS, dayCycle, dayGapOf, repeatWindow } from "./day-schedule";
import { fiveMapDay } from "./env";
import { eraCentre, viewNear } from "./era-view";
import { eraStart, MAX_SCHEDULE_GAP, pickView, pickYear, secureRandom } from "./schedule";

/**
 * What ensureDaySchedule works with: the era's catalogue (loaded by the caller), the database, the random numbers, the
 * data folder its play files are in (an older era's starting views), and `from`, the first five-map day's number: null
 * when FIVE_MAP_FROM is unset, read from the environment (fiveMapDay) when left out.
 */
export type DayScheduleDeps = { db?: Db; catalogue: Catalogue; rng?: () => number; dataDir?: string; from?: number | null };

type Reader = Pick<Db, "select">;

/** A place the generator shuffles: the map id it shows, and the spans its year is picked from. */
export type Place = { id: string; entries: MapEntry[] };

/**
 * The era's places in time order, and the place of a stored map id and year (-1 when the data no longer has it). A
 * random set (src/server/random-set.ts) draws its five from the same places.
 */
export function placesOf(c: Catalogue): { places: Place[]; placeOf: (mapId: string, year: number) => number } {
  const spans = [...c.maps].sort((a, b) => a.startYear - b.startYear);
  if (c.era === "modern") {
    const ids = [...new Set(spans.map((s) => s.id))];
    return {
      places: ids.map((id) => ({ id, entries: spans.filter((s) => s.id === id) })),
      placeOf: (mapId, year) => ids.indexOf(spanFor(c, mapId, year)?.id ?? ""),
    };
  }
  return {
    places: spans.map((s) => ({ id: s.id, entries: [s] })),
    placeOf: (mapId, year) => {
      const at = spanFor(c, mapId, year);
      return at ? spans.indexOf(at) : -1;
    },
  };
}

/** The key of the lock ensureDaySchedule holds while it writes one era's days: Postgres's hash of "day-schedule:<era>". */
const lockName = (era: Era) => `day-schedule:${era}`;

/** Whether day `number` of the era is complete: its last round is stored. */
async function isComplete(q: Reader, era: Era, number: number): Promise<boolean> {
  const [row] = await q
    .select({ number: dayRound.number })
    .from(dayRound)
    .where(and(eq(dayRound.era, era), eq(dayRound.number, number), eq(dayRound.roundNo, DAY_MAPS)))
    .limit(1);
  return row !== undefined;
}

/** The era's first and last stored days, or undefined when it has none. */
async function boundsOf(q: Reader, era: Era): Promise<{ first: number; last: number } | undefined> {
  const [row] = await q
    .select({ first: min(dayRound.number), last: max(dayRound.number) })
    .from(dayRound)
    .where(eq(dayRound.era, era));
  return row && row.first !== null && row.last !== null ? { first: row.first, last: row.last } : undefined;
}

/** The era's stored rounds of days `lo` to `hi`, in day and round order. */
async function roundsOf(q: Reader, era: Era, lo: number, hi: number) {
  return q
    .select({ number: dayRound.number, roundNo: dayRound.roundNo, mapId: dayRound.mapId, year: dayRound.year })
    .from(dayRound)
    .where(and(eq(dayRound.era, era), gte(dayRound.number, lo), lte(dayRound.number, hi)))
    .orderBy(asc(dayRound.number), asc(dayRound.roundNo));
}

/** The era's one-map days `lo` to `hi`, from before the switch: the modern `daily` table, an older era's `era_daily`. */
async function oneMapDaysOf(q: Reader, era: Era, lo: number, hi: number) {
  if (era === "modern") {
    return q
      .select({ number: daily.number, mapId: daily.mapId, year: daily.year })
      .from(daily)
      .where(and(gte(daily.number, lo), lte(daily.number, hi)));
  }
  return q
    .select({ number: eraDaily.number, mapId: eraDaily.mapId, year: eraDaily.year })
    .from(eraDaily)
    .where(and(eq(eraDaily.era, era), gte(eraDaily.number, lo), lte(eraDaily.number, hi)));
}

/**
 * The places of each day's stored rounds, by day: round k at index k - 1. A round missing below the last stored one
 * (which no code of ours leaves) is -1, so the open day's slots stay where its rounds are.
 */
function placesByDay(rows: { number: number; roundNo: number; mapId: string; year: number }[], placeOf: (mapId: string, year: number) => number) {
  const days = new Map<number, number[]>();
  for (const r of rows) {
    const day = days.get(r.number) ?? [];
    while (day.length < r.roundNo - 1) day.push(-1);
    day[r.roundNo - 1] = placeOf(r.mapId, r.year);
    days.set(r.number, day);
  }
  return days;
}

/**
 * Makes sure day `upTo` of `era`'s five-map schedule is complete, and says whether it is a five-map day at all: false,
 * writing nothing, when FIVE_MAP_FROM is unset or `upTo` is before its day (a one-map day, as every day before the
 * switch stays), true once its five rounds are stored.
 *
 * Days after the last stored one are appended as whole cycles, the first finishing the open day. An empty schedule
 * starts at the day asked for less two (eraStart), or at the switch day when that is later, and its first cycle keeps
 * away from the one-map days before it. A day before the first stored one (a request admitted for an earlier date that
 * reached the lock after a later date had started the schedule) is filled in backwards, from the first stored day down
 * to it and never past the switch day, keeping the rules against the days after it. Stored rounds are never changed
 * (two exceptions, both on 10 December 2026: migrations 0008 and 0009, in the header above).
 *
 * The same refusals and the same safety as ensureEraSchedule (src/server/schedule.ts): schedule_too_far more than
 * MAX_SCHEDULE_GAP days from the stored days, writing nothing; one transaction, so a failure writes nothing; and an
 * advisory lock per era, so requests at once write one after the other, each reading the stored days once it holds it.
 */
export async function ensureDaySchedule(era: Era, upTo: number, deps: DayScheduleDeps): Promise<boolean> {
  if (!Number.isSafeInteger(upTo) || upTo < 1) throw new Error("upTo must be a whole number from 1");
  if (deps.catalogue.era !== era) throw new Error("the catalogue is not this era's");
  const from = deps.from === undefined ? fiveMapDay() : deps.from;
  if (from === null || upTo < from) return false;
  const { places, placeOf } = placesOf(deps.catalogue);
  const n = places.length;
  if (n === 0) throw new Error("the catalogue has no maps");
  const database = deps.db ?? defaultDb();
  const rng = deps.rng ?? secureRandom;

  // Most calls find the day already complete; stored days are never removed. (Migrations 0008 and 0009 removed modern
  // days, once each, under this module's lock: a day seen complete here just before has no row when its round is read,
  // which fails that one request; its retry draws the day again.)
  if (await isComplete(database, era, upTo)) return true;
  // Checked once, before the lock: days are never removed, so the gap can only be smaller once the lock is held.
  const seen = await boundsOf(database, era);
  if (seen && Math.max(upTo - seen.last, seen.first - upTo) > MAX_SCHEDULE_GAP) {
    throw Object.assign(new Error(`the ${era} five-map schedule is more than ${MAX_SCHEDULE_GAP} days from the day asked for`), {
      code: "schedule_too_far",
    });
  }

  // An older era's map centres for its starting views, read before the lock is taken (each play file once per process).
  const centres = new Map<string, { lon: number; lat: number } | null>();
  if (era !== "modern") for (const p of places) if (!centres.has(p.id)) centres.set(p.id, await eraCentre(p.id, era, deps.dataDir));

  // Every era keeps the gap against the day before too (rule 3; for modern since 9 December 2026, Peter: "yes add the gap"),
  // each its own gap: 5 places for the older eras, 8 for the modern one since 10 December 2026 (Peter: "Do 8 apart").
  const options = { ids: places.map((p) => p.id), acrossDays: true, gap: dayGapOf(era) };
  /** The days of history the generator reads: R, the most any map keeps back. */
  const window = repeatWindow(n);
  const rowFor = (number: number, roundNo: number, place: number) => {
    const { id, entries } = places[place];
    const centre = centres.get(id);
    // a modern map, or an older one with no held land (none in the real eras), opens anywhere
    const view = centre ? viewNear(centre, rng) : pickView(rng);
    return { era, number, roundNo, mapId: id, year: pickYear(entries, rng), viewLon: view.lon, viewLat: view.lat };
  };

  await database.transaction(
    async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lockName(era)}, 0))`);
      if (await isComplete(tx, era, upTo)) return;
      const bounds = await boundsOf(tx, era);

      if (bounds && upTo < bounds.first) {
        // Backwards: the generator runs in reversed time, the days after as its days before (the rules read the same
        // either way), nearest last. Only whole days are written, numbered down from the day before the first stored.
        const after = placesByDay(await roundsOf(tx, era, bounds.first, bounds.first + window - 1), placeOf);
        const history = [...after.entries()].sort(([a], [b]) => b - a).map(([, day]) => day);
        let day = bounds.first - 1;
        let open: number[] = [];
        while (day >= upTo) {
          const rows: (typeof dayRound.$inferInsert)[] = [];
          for (const placed of cutIntoDays(open, dayCycle(n, rng, { ...options, previous: history.slice(-window), open }))) {
            if (placed.length < DAY_MAPS) {
              open = placed;
              break;
            }
            if (day < upTo) break;
            placed.forEach((place, k) => rows.push(rowFor(day, k + 1, place)));
            history.push(placed);
            day -= 1;
            open = [];
          }
          if (rows.length > 0) await tx.insert(dayRound).values(rows);
        }
        return;
      }

      // Forwards, from the open day (the last stored one, short of five rounds) or the day after the last stored one.
      let day: number;
      let open: number[] = [];
      if (bounds) {
        const last = placesByDay(await roundsOf(tx, era, bounds.last, bounds.last), placeOf).get(bounds.last) ?? [];
        if (last.length < DAY_MAPS) {
          day = bounds.last;
          open = last;
        } else day = bounds.last + 1;
      } else day = Math.max(from, eraStart(upTo));

      // The last R days before it, oldest first: its five-map days, or a one-map day where there is none (before the switch).
      const lo = Math.max(1, day - window);
      const five = placesByDay(await roundsOf(tx, era, lo, day - 1), placeOf);
      const one = new Map((await oneMapDaysOf(tx, era, lo, day - 1)).map((r) => [r.number, [placeOf(r.mapId, r.year)]]));
      const history: number[][] = [];
      for (let d = lo; d < day; d++) history.push(five.get(d) ?? one.get(d) ?? []);

      while (day <= upTo) {
        const rows: (typeof dayRound.$inferInsert)[] = [];
        const days = cutIntoDays(open, dayCycle(n, rng, { ...options, previous: history.slice(-window), open }));
        days.forEach((placed, i) => {
          // the open day's stored rounds are written already
          for (let k = i === 0 ? open.length : 0; k < placed.length; k++) rows.push(rowFor(day, k + 1, placed[k]));
          if (placed.length === DAY_MAPS) {
            history.push(placed);
            day += 1;
          }
        });
        const tail = days.at(-1)!;
        open = tail.length < DAY_MAPS ? tail : [];
        // Seven parameters a row; Postgres takes up to 65,535 in a statement, so a cycle may hold 9,362 places.
        await tx.insert(dayRound).values(rows);
      }
    },
    // Read committed, as ensureSchedule's: the read after the lock sees what the previous holder of the lock committed.
    { isolationLevel: "read committed" },
  );
  return true;
}
