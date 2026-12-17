// The referral count: how many visits came from links carrying each source tag (globeyear.com/?ref=hn), per day. Server
// only. The page sends the tag (RefCount, src/components/RefCount.tsx) and POST /api/ref (refPost in src/server/api.ts)
// hands it here; the tag's rules are in src/lib/referral.ts.
//
// What is kept: one row of referral_count per UTC day and tag, with its total (src/server/db/schema.ts). Nothing about
// the visit itself: no cookie is read or set, no player is made, and the address is used only by the in-memory rate
// limit (REF_ADDRESS_LIMIT, src/server/ratelimit.ts), as for every other route, and never stored. So the privacy page
// can say that only the daily totals are kept.
//
// It counts visits, not people: a visitor who opens the link twice counts twice. A reload, or going back to the page,
// does not count again, because the page has already taken `ref` out of its address.
//
// At most REF_TAGS_PER_DAY tags are kept a day, so a stream of made-up tags cannot fill the table: past that, a tag
// already seen that day still counts, and a new one is dropped. A tag already counted that day is added to by one
// UPDATE, with no lock. A new tag is added under a lock on the day (an advisory lock held to the end of its transaction),
// so two new tags at once cannot both pass the cap.
import "server-only";
import { and, count, eq, sql } from "drizzle-orm";
import { db as defaultDb } from "./db/client";
import type { Db } from "./db/client";
import { referralCount } from "./db/schema";

/** The most tags counted in one day: 200. A day of real links has a handful; past this only known tags count. */
export const REF_TAGS_PER_DAY = 200;

export type ReferralDeps = { db?: Db; now?: () => Date };

/** The UTC date of `now`, YYYY-MM-DD: the day a count goes to. */
export function referralDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Adds one visit to `tag`'s total for today (UTC). True when it was counted, false when the day already holds
 * REF_TAGS_PER_DAY other tags. `tag` must already be checked against REF_TAG (src/lib/referral.ts); the database
 * refuses anything else.
 */
export async function countReferral(tag: string, deps: ReferralDeps = {}): Promise<boolean> {
  const database = deps.db ?? defaultDb();
  const day = referralDay((deps.now ?? (() => new Date()))());
  /** Adds one to the tag's row for the day, if there is one; true when there was. */
  const addOne = async (d: Db) =>
    (
      await d
        .update(referralCount)
        .set({ visits: sql`${referralCount.visits} + 1` })
        .where(and(eq(referralCount.day, day), eq(referralCount.tag, tag)))
        .returning({ visits: referralCount.visits })
    ).length > 0;
  if (await addOne(database)) return true;
  return database.transaction(async (tx) => {
    // Held until this transaction ends: one lock per day, so new tags on one day wait for each other and no longer.
    // Rows are only ever added under it, so while it is held no other request adds one for this day.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`referral:${day}`}, 0))`);
    // The request that held the lock before may have added this very tag: then it is counted on, whatever the cap.
    if (await addOne(tx)) return true;
    const [{ tags }] = await tx.select({ tags: count() }).from(referralCount).where(eq(referralCount.day, day));
    if (tags >= REF_TAGS_PER_DAY) return false;
    await tx.insert(referralCount).values({ day, tag, visits: 1 });
    return true;
  });
}
