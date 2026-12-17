// The countdown to the next daily, shown in the reveal after a daily (Task 10b). The daily changes at the player's own
// midnight (design section 7), so unlike src/game/dates.ts this reads LOCAL time on purpose: the midnight after a
// moment is new Date(year, month, day + 1) in the browser's own zone, which also gets a day of 23 or 25 hours right.
// Pure apart from that: the clock is always passed in, so the tests fix it.

const MINUTE_MS = 60_000;

/** The local midnight that starts the day after `moment`. */
function midnightAfter(moment: Date): Date {
  return new Date(moment.getFullYear(), moment.getMonth(), moment.getDate() + 1);
}

/** Whole hours and minutes from `now` to the next local midnight; a part-minute left over is not counted. */
export function untilMidnight(now: Date): { hours: number; minutes: number } {
  const minutes = Math.floor((midnightAfter(now).getTime() - now.getTime()) / MINUTE_MS);
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

/** The local midnight that ends the local date `day` (YYYY-MM-DD). */
function midnightEnding(day: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date + 1);
}

/**
 * What the reveal says about the next daily, at `now`, for the daily of the local date `day` (the date the round asked
 * for it with): "Next puzzle in 5h 12m" up to the midnight that ends `day`, and once that has passed, that the next
 * puzzle is ready (the page still shows the old one until it is reloaded; `reload` false, in the iPhone app, which has
 * a button for it, leaves that out). Counting from the daily's own date, not
 * from when the reveal opened, keeps a daily picked before midnight and shown after it from counting to the wrong one.
 */
export function nextPuzzleText(now: Date, day: string, reload = true): string {
  if (now.getTime() >= midnightEnding(day).getTime()) return reload ? "The next puzzle is ready. Reload to play it." : "The next puzzle is ready.";
  const { hours, minutes } = untilMidnight(now);
  if (hours === 0 && minutes === 0) return "Next puzzle in less than a minute";
  return hours === 0 ? `Next puzzle in ${minutes}m` : `Next puzzle in ${hours}h ${minutes}m`;
}

/** Milliseconds from `now` to the start of the next minute, when the countdown next changes. */
export function untilNextMinute(now: Date): number {
  return MINUTE_MS - (now.getTime() % MINUTE_MS);
}
