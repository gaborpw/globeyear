// Year bounds for the game: the first year the build covers, the earliest year the table may reach, and the newest full year.
import type { Region } from "./regions.ts";

/**
 * The first year the build writes maps for, and the first 31 December the whole-world coverage gate checks. The table reaches back to 1880 in
 * all four regions (docs/1880-1944-plan.md, item 15), so the build draws 1880 to the last full year. The maps from SEAM_YEAR on are drawn as
 * before the earlier years came in (src/compile.ts, prepare; src/clues.ts, clueEra).
 */
export const FIRST_YEAR = 1880;

/** The earliest year the table may reach: no row starts before 1 January of it. */
export const EARLIEST_YEAR = 1880;

/**
 * The first year of the 1945 table. Before it the table draws who actually held the land, occupations included; from it, recognised
 * borders (docs/conventions.md). Land with no recorded state may be listed only before it.
 */
export const SEAM_YEAR = 1945;

/** The regions whose rows already reach back to EARLIEST_YEAR, so their coverage gate starts there. Add a region in the change that completes it. */
export const REGIONS_FROM_EARLIEST: readonly Region[] = ["europe-ussr", "asia-middle-east", "americas-oceania", "africa"];

/** The first 31 December the coverage gate checks for `region`: EARLIEST_YEAR once the region is listed, FIRST_YEAR until then. */
export function coverageFrom(region: Region, listed: readonly Region[] = REGIONS_FROM_EARLIEST): number {
  return listed.includes(region) ? EARLIEST_YEAR : FIRST_YEAR;
}

/** Newest complete calendar year: the UTC year of `now` minus one. */
export function lastFullYear(now: Date = new Date()): number {
  return now.getUTCFullYear() - 1;
}
