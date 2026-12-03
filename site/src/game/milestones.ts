// Streak milestones (Task 10b): badges for a best daily streak of 5, 14, 30 and 100 days. Pure, with no imports, so it
// is the same on the server and in the browser.
//
// A badge is earned for good once the best streak reaches it. The next badge is the first one above the best streak;
// what it still needs is counted from the current streak, since only the current streak can grow into it. A daily
// guess that makes the current streak equal a milestone exactly is the moment the reveal says so.

/** The streak lengths, in days, that earn a badge. */
export const MILESTONES: readonly number[] = [5, 14, 30, 100];

export type Badge = { days: number; earned: boolean };

/** Every badge, in order, each earned or not by a best streak of `best` days. */
export function badges(best: number): Badge[] {
  return MILESTONES.map((days) => ({ days, earned: best >= days }));
}

/**
 * The next badge to earn: the first milestone above the best streak, with the days the current streak still needs to
 * reach it. Null once every badge is earned.
 */
export function nextMilestone(best: number, current: number): { days: number; toGo: number } | null {
  const days = MILESTONES.find((m) => m > best);
  return days === undefined ? null : { days, toGo: Math.max(1, days - current) };
}

/** "1 day to go", "3 days to go". */
export function daysToGo(n: number): string {
  return `${n} ${n === 1 ? "day" : "days"} to go`;
}

/** The milestone a current streak of `current` days equals exactly, or null. */
export function reachedMilestone(current: number): number | null {
  return MILESTONES.includes(current) ? current : null;
}
