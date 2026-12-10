// The All eras daily's stored schedule (docs/all-eras-daily.md, sections 2 and 3): ensureAllErasDay draws a day of the
// All eras daily with allErasDay (src/server/all-eras-day.ts) and stores its five rounds in all_eras_round. Server
// only: the schedule holds the day's maps and answer years, which the browser must never see.
//
// Each day is drawn once, on its first request, with the server's secure random numbers, and stored; everyone then plays
// the stored rows. Only the day asked for is drawn, never days ahead: the draw's rules look both ways, so a day drawn
// out of order (a player at UTC+14 asks for tomorrow first) keeps them with the days stored on either side, and a day
// nobody asked for is simply absent. A stored round is never changed.
//
// In order:
// 1. A day whose five rounds are stored is done (most calls).
// 2. Each held era's own five-map day of the same number is made sure of (ensureDaySchedule, which writes it if it is
//    not stored yet), before this module's own lock is taken, so no lock is ever held while another is waited for. A
//    failure there is logged and passed over: it never stops the All eras day.
// 3. In one read-committed transaction, under an advisory lock of its own, it checks again, reads the stored All eras
//    days historyDays(eras) either side (the largest R of the eras held now, so an era that grows is read as far as its R
//    reaches) and each held era's own day n as stored now (its five maps are what rule 4 keeps away from, so a day
//    another request stored after this one's step 2 failed still counts), draws, and writes the five rows in one
//    insert. An era with no own day stored by then, or every era on a one-map day (FIVE_MAP_FROM `off`, or before its
//    day), has rule 4 passed over. Requests at once wait for the lock and find the day written.
//
// What was shown is read back through each era's catalogue (placesOf, which follows a release's aliases through
// spanFor), so a renamed map still counts as shown, and a round of a map the data no longer has, or of an era it no
// longer holds, is passed over. Each round takes a year from its place's spans (pickYear) and a starting view: near
// the largest polity of an older era's map (eraCentre, viewNear), anywhere on a modern one (pickView). A round's
// puzzle moves the view onto land when it is made (plannedOnLand, src/server/rounds.ts), as a five-map round's does.
import "server-only";
import { and, eq, gte, lte, ne, sql } from "drizzle-orm";
import type { Era, OlderEra } from "../game/eras";
import { allErasDay, historyDays } from "./all-eras-day";
import type { AroundDay, EraPlaces } from "./all-eras-day";
import type { Catalogue } from "./catalogue";
import { db as defaultDb } from "./db/client";
import type { Db } from "./db/client";
import { allErasRound, dayRound } from "./db/schema";
import { DAY_MAPS } from "./day-schedule";
import { eraCentre, viewNear } from "./era-view";
import { fiveMapDay } from "./env";
import { ensureDaySchedule, placesOf } from "./five-map-schedule";
import { pickView, pickYear, secureRandom } from "./schedule";

/**
 * What ensureAllErasDay works with: the catalogue of each era the data holds (loaded by the caller), the database, the
 * random numbers, the data folder (an older era's starting views, and its own daily's), and `from`, the first five-map
 * day's number for the eras' own dailies (ensureDaySchedule's; read from FIVE_MAP_FROM when left out).
 */
export type AllErasScheduleDeps = { catalogues: readonly Catalogue[]; db?: Db; rng?: () => number; dataDir?: string; from?: number | null };

type Reader = Pick<Db, "select">;

/** The key of the lock ensureAllErasDay holds while it draws and writes a day: Postgres's hash of this name. */
const LOCK = "all-eras-schedule";

/** The largest day number all_eras_round (and the day numbers of every schedule) can hold: Postgres's integer. */
export const MAX_DAY = 2_147_483_647;

/** Whether All eras day `n` is stored: its five rounds are written together, so its last round says so. */
async function isComplete(q: Reader, n: number): Promise<boolean> {
  const [row] = await q
    .select({ number: allErasRound.number })
    .from(allErasRound)
    .where(and(eq(allErasRound.number, n), eq(allErasRound.roundNo, DAY_MAPS)))
    .limit(1);
  return row !== undefined;
}

/**
 * Makes sure All eras day `n` is stored, drawing and writing it if it is not. Throws for a day that is not a whole
 * number from 1 to MAX_DAY (before any query), for two catalogues of one era, or when no catalogue has a map; never for
 * what is stored.
 */
export async function ensureAllErasDay(n: number, deps: AllErasScheduleDeps): Promise<void> {
  if (!Number.isSafeInteger(n) || n < 1 || n > MAX_DAY) throw new Error(`the day must be a whole number from 1 to ${MAX_DAY}`);
  const eras = deps.catalogues.map((c) => c.era);
  if (new Set(eras).size !== eras.length) throw new Error("each era's catalogue may be given once");
  const database = deps.db ?? defaultDb();
  const rng = deps.rng ?? secureRandom;
  if (await isComplete(database, n)) return;

  const held = deps.catalogues.map((c) => ({ c, ...placesOf(c) })).filter((h) => h.places.length > 0);
  if (held.length === 0) throw new Error("the catalogues have no maps");
  const options: EraPlaces[] = held.map(({ c, places }) => ({ era: c.era, ids: places.map((p) => p.id) }));

  // Rule 4: each era's own five-map day n, made sure of before this module's lock is taken; read under the lock below.
  const from = deps.from === undefined ? fiveMapDay() : deps.from;
  const fiveMapDays = from !== null && n >= from;
  for (const { c } of held) {
    if (!fiveMapDays) break;
    try {
      await ensureDaySchedule(c.era, n, { db: database, catalogue: c, rng, dataDir: deps.dataDir, from });
    } catch (e) {
      // The era's own schedule refused (schedule_too_far) or failed: rule 4 is passed over for that era unless another
      // request stores its day before the lock below. Logged as the server's other lines are (src/server/errors.ts):
      // one JSON line of fixed words and codes.
      const code = typeof e === "object" && e !== null && "code" in e ? String(e.code) : e instanceof Error ? e.name : typeof e;
      console.warn(JSON.stringify({ level: "warn", event: "all_eras_without_era_daily", era: c.era, day: n, code }));
    }
  }

  await database.transaction(
    async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${LOCK}, 0))`);
      if (await isComplete(tx, n)) return;

      // Rule 4: each held era's own day n as stored now, whoever stored it; an era with none has the rule passed over.
      const eraDailies: Partial<Record<Era, number[]>> = {};
      if (fiveMapDays) {
        const own = await tx
          .select({ era: dayRound.era, mapId: dayRound.mapId, year: dayRound.year })
          .from(dayRound)
          .where(eq(dayRound.number, n));
        for (const { c, placeOf } of held) {
          const places = own.filter((r) => r.era === c.era).map((r) => placeOf(r.mapId, r.year)).filter((p) => p >= 0);
          if (places.length > 0) eraDailies[c.era] = places;
        }
      }

      // The stored days around it, either side, as far as the largest R of the eras held now reaches, kept to the
      // day numbers the column holds.
      const reach = historyDays(options);
      const stored = await tx
        .select({ number: allErasRound.number, era: allErasRound.era, mapId: allErasRound.mapId, year: allErasRound.year })
        .from(allErasRound)
        .where(
          and(gte(allErasRound.number, Math.max(1, n - reach)), lte(allErasRound.number, Math.min(MAX_DAY, n + reach)), ne(allErasRound.number, n)),
        );
      const byOffset = new Map<number, AroundDay["rounds"][number][]>();
      for (const r of stored) {
        const era = held.find((h) => h.c.era === r.era);
        // an era the data no longer holds is passed over; a map it no longer has comes back as -1, passed over by the draw
        if (!era) continue;
        const rounds = byOffset.get(r.number - n) ?? [];
        rounds.push({ era: r.era, place: era.placeOf(r.mapId, r.year) });
        byOffset.set(r.number - n, rounds);
      }
      const around: AroundDay[] = [...byOffset].map(([offset, rounds]) => ({ offset, rounds }));

      const day = allErasDay(rng, { eras: options, around, eraDailies });
      const rows: (typeof allErasRound.$inferInsert)[] = [];
      for (const [k, { era, place }] of day.entries()) {
        const { c, places } = held.find((h) => h.c.era === era)!;
        const { id, entries } = places[place];
        // near the largest polity of an older era's map; a modern map, or one with no held land, opens anywhere
        const centre = era === "modern" ? null : await eraCentre(id, era as OlderEra, deps.dataDir);
        const view = centre ? viewNear(centre, rng) : pickView(rng);
        rows.push({ number: n, roundNo: k + 1, era: c.era, mapId: id, year: pickYear(entries, rng), viewLon: view.lon, viewLat: view.lat });
      }
      await tx.insert(allErasRound).values(rows);
    },
    // Read committed, as the other schedules': the read after the lock sees what the previous holder of the lock committed.
    { isolationLevel: "read committed" },
  );
}
