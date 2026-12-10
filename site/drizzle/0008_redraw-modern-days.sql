-- A one-off redraw of the modern era's days stored ahead. Peter, 10 December 2026: "get rid of the future set dates,
-- tomorrow should have the new years added to the modern potential years played". Those days were drawn while the
-- catalogue held 1945 to 2025; data release v0.4.0 added 1880 to 1944, which the stored days would leave out until they
-- ran out. This deletes the modern days nobody has opened, from the five-map schedule (day_round) and the one-map one
-- (daily); the next request that needs a day draws it again from the catalogue the server reads (ensureDaySchedule in
-- src/server/five-map-schedule.ts, ensureSchedule in src/server/schedule.ts), from the day after the last one kept.
--
-- The rule goes by what players opened, not by the clock, since a player a day ahead of UTC (UTC+14) may already have
-- opened what is tomorrow in UTC. D is the last modern day that has a puzzle row: a round of a five-map day (kind
-- day_round) or a one-map daily (kind daily). A result always belongs to a puzzle row (result.puzzle_id), so a day with
-- a result is among them. Every modern day up to and including D stays exactly as it is, so the kept schedule has no
-- hole; every modern day after D is deleted. With no modern puzzle at all, every stored modern day goes (on a fresh
-- database, none). The older eras' days (era_daily, and their rows of day_round) are not touched.
--
-- Drizzle's migrator runs this once per database (it records it in drizzle.__drizzle_migrations), in one transaction
-- with any other pending migration, so the locks below are held until it commits. The previous version of the site
-- keeps serving meanwhile, from the same data release, and these locks keep it from getting in the way:
-- - the modern five-map schedule's lock (ensureDaySchedule's: Postgres's hash of 'day-schedule:modern') and the one-map
--   schedule's (SCHEDULE_LOCK, 0x5c4ed01e, which is 1548668958), so no day is appended at the old end of a schedule at
--   the same time, which would leave a hole after D. A request that waits for them draws its days after the commit;
-- - puzzle in SHARE mode, so D counts every round opened before this started, and no round is opened until it commits.
--   A request that read a deleted day's row just before then fails once (the row is gone) and its retry draws the day
--   again; nothing of a deleted day had left the server. A day with a puzzle could not be deleted anyway: puzzle's
--   foreign keys to day_round and daily refuse it.
-- lock_timeout: while this waits for puzzle, new puzzles wait behind it, so it gives up after 5 seconds rather than
-- hold them; the pre-deploy command then fails, the running version stays, and the deploy can be tried again.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
SELECT pg_advisory_xact_lock(hashtextextended('day-schedule:modern', 0));
--> statement-breakpoint
SELECT pg_advisory_xact_lock(1548668958::bigint);
--> statement-breakpoint
LOCK TABLE "puzzle" IN SHARE MODE;
--> statement-breakpoint
DELETE FROM "day_round"
WHERE "era" = 'modern'
  AND "number" > (
    SELECT coalesce(max(coalesce("round_day", "daily_number")), 0)
    FROM "puzzle"
    WHERE "era" = 'modern' AND "kind" IN ('day_round', 'daily')
  );
--> statement-breakpoint
DELETE FROM "daily"
WHERE "number" > (
  SELECT coalesce(max(coalesce("round_day", "daily_number")), 0)
  FROM "puzzle"
  WHERE "era" = 'modern' AND "kind" IN ('day_round', 'daily')
);
