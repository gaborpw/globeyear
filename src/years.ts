// Year bounds for the game: the first year the data covers and the newest full year.

export const FIRST_YEAR = 1945;

/** Newest complete calendar year: the UTC year of `now` minus one. */
export function lastFullYear(now: Date = new Date()): number {
  return now.getUTCFullYear() - 1;
}
