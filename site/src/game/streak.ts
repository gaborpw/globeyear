// Daily streaks: runs of daily puzzles played on consecutive days, counted by the puzzles' day numbers (the epoch day
// is 1, src/game/dates.ts). Pure, with no imports, so it is the same on the server and in the browser.
//
// The current streak counts back from today when today's daily is played, and from yesterday when it is not yet:
// a player keeps their streak all through a day until they play it, and loses it only when a whole day passes
// unplayed. The best streak is the longest run anywhere. A day after today (possible when a device's clock or zone
// changes) counts towards the best streak but never the current one, which only looks back from today.

/**
 * The current and the best run of consecutive days in `dailyNumbers`, which may be in any order and hold repeats.
 * Only whole numbers are days: anything else in the list is left out, and a `today` that is not one throws (a NaN or
 * an infinity would never end the count).
 */
export function streaks(dailyNumbers: readonly number[], today: number): { current: number; best: number } {
  if (!Number.isSafeInteger(today)) throw new Error("today must be a whole day number");
  const days = new Set(dailyNumbers.filter((n) => Number.isSafeInteger(n)));

  let best = 0;
  for (const day of days) {
    // count each run once, from its first day
    if (days.has(day - 1)) continue;
    let length = 1;
    while (days.has(day + length)) length++;
    best = Math.max(best, length);
  }

  let current = 0;
  for (let day = days.has(today) ? today : today - 1; days.has(day); day--) current++;

  return { current, best };
}
