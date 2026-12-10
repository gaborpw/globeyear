-- A one-off redraw of the modern era's days from day 8 on, under the modern gap of 8 places. Peter, 10 December 2026:
-- "Do 8 apart and can you update today's so it has the 1880 ones as well"; told that redrawing today deletes today's
-- plays, his included, he answered "Redraw today too". Day 8 is 10 December 2026 ("Daily #8"): it was drawn before data
-- release v0.4.0 added 1880 to 1944, so its five maps are all from 1945 to 2025, and the days after it were drawn at
-- the old gap of 5 places. This deletes the modern days from day 8 on, played or not, from the five-map schedule
-- (day_round) with their rounds' puzzles (kind day_round) and those puzzles' results (result.puzzle_id is ON DELETE
-- CASCADE; nothing else refers to a puzzle or a day, and stats, streaks and today's spread are counted from the results
-- each time they are asked for). The next request that needs a day draws it again from the whole 1880 to 2025
-- catalogue with the gap of 8 (ensureDaySchedule in src/server/five-map-schedule.ts, MODERN_DAY_GAP in
-- src/server/day-schedule.ts). The modern one-map days (daily) from day 8 on that nobody has played go too, as 0008's
-- did; a one-map day with a puzzle, and every day before it, stays (puzzle.daily_number refuses its deletion).
--
-- The guard, by the database's clock (now(): when this transaction started), so it does not depend on the clock of the
-- machine that runs the deploy. Days are numbered by each player's own date, so day 8 can be played somewhere until
-- 12:00 UTC on 11 December 2026, when 10 December ends at UTC-12. Before then, every modern day from day 8 on goes,
-- played or not: today's plays and any of day 9 (already 11 December east of UTC) are wiped, as Peter chose. From then
-- on, redrawing day 8 helps nobody and would only wipe plays, so no played day is deleted: only the days after the last
-- one anyone opened go (the last modern day with a puzzle row, a five-map round or a one-map daily; a result always has
-- one), exactly 0008's rule. Either way days 1 to 7 are never touched, and the older eras' days (era_daily, and their
-- rows of day_round) are not touched.
--
-- What is left: the modern schedule ends on day 7 (before the guard's time) or on the last day opened (after it). That
-- day is whole, since a round's puzzle is only made once its day's five rounds are stored, and every day before it is
-- stored, so there is no open day and no hole. The next call of ensureDaySchedule starts a whole new cycle the day after
-- it, reading the kept days (and the one-map days before the switch) as the days before, as after 0008.
--
-- Drizzle's migrator runs this once per database (it records it in drizzle.__drizzle_migrations), in one transaction
-- with any other pending migration, so the locks below are held until it commits. The previous version of the site
-- keeps serving meanwhile, and these locks keep it from getting in the way:
-- - the modern five-map schedule's lock (ensureDaySchedule's: Postgres's hash of 'day-schedule:modern') and the one-map
--   schedule's (SCHEDULE_LOCK, 0x5c4ed01e, which is 1548668958), so no day is appended at the old end of a schedule at
--   the same time, which would leave a hole after the kept days. A request that waits for them draws its days after
--   the commit;
-- - puzzle and result in SHARE ROW EXCLUSIVE mode: reads go on, but no puzzle (a round opened) and no result (a guess)
--   can be written until this commits, so the last day opened is read once and stays true, and nothing is written on a
--   day while it is deleted. A guess or a round that waits for them, on a deleted day, then fails once (its puzzle or
--   its day_round row is gone); the page's retry asks for the day again, which draws it again. A request that read a
--   deleted day's row just before this started fails the same way. Taken in that order, puzzle then result; no request
--   of the site holds a lock on result while it asks for one on puzzle.
-- lock_timeout: while this waits for a lock, new requests wait behind it, so it gives up after 5 seconds rather than
-- hold them; the pre-deploy command then fails, the running version stays, and the deploy can be tried again.
--
-- One thing no lock here covers: from this commit until the new version takes the traffic (docs/deploy.md: the old
-- version serves while the new one starts), the previous version still serves, and its ensureDaySchedule draws a
-- deleted day again if a modern day is asked for in that time. So this ships in a pull request of its own, merged once
-- the gap of 8 (MODERN_DAY_GAP, the pull request before it) is live: the previous version then already draws at 8
-- places from the whole 1880 to 2025 catalogue, and a day it draws in that time is as good as one drawn after.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
SELECT pg_advisory_xact_lock(hashtextextended('day-schedule:modern', 0));
--> statement-breakpoint
SELECT pg_advisory_xact_lock(1548668958::bigint);
--> statement-breakpoint
LOCK TABLE "puzzle", "result" IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
-- The last modern day kept, worked out once, before anything is deleted, and kept for the statements below in a setting
-- local to this transaction: 7 while day 8 can still be played somewhere; after that, the last modern day anyone
-- opened, and never under 7.
SELECT set_config(
  'globeyear.redraw_kept',
  (
    CASE
      WHEN now() < timestamptz '2026-12-11 12:00:00+00' THEN 7
      ELSE greatest(
        7,
        (
          SELECT coalesce(max(coalesce("round_day", "daily_number")), 0)
          FROM "puzzle"
          WHERE "era" = 'modern' AND "kind" IN ('day_round', 'daily')
        )
      )
    END
  )::text,
  true
);
--> statement-breakpoint
-- The rounds' puzzles of the deleted days, and with them their results. After the guard's time there are none: no
-- modern round is on a day after the last one opened.
DELETE FROM "puzzle"
WHERE "kind" = 'day_round'
  AND "era" = 'modern'
  AND "round_day" > current_setting('globeyear.redraw_kept')::integer;
--> statement-breakpoint
DELETE FROM "day_round"
WHERE "era" = 'modern'
  AND "number" > current_setting('globeyear.redraw_kept')::integer;
--> statement-breakpoint
-- The one-map days after the kept ones, and after the last one-map daily anyone opened (none from day 8 on while the
-- five-map daily is on), so a played one stays with every day before it.
DELETE FROM "daily"
WHERE "number" > greatest(
  current_setting('globeyear.redraw_kept')::integer,
  (SELECT coalesce(max("daily_number"), 0) FROM "puzzle" WHERE "era" = 'modern' AND "kind" = 'daily')
);
