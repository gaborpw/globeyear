/**
 * The player's own calendar date, YYYY-MM-DD. Unlike everything in src/game/dates.ts, this reads LOCAL time on purpose
 * (getFullYear, getMonth, getDate): the daily changes at the player's own midnight, as Wordle's does (design section
 * 7), and the server takes any date within a day of its own UTC date.
 */
export function localDate(now: Date = new Date()): string {
  const year = String(now.getFullYear()).padStart(4, "0");
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
