// The month calendar of a player's dailies in the Stats sheet (Task 10b): a month as weeks from Monday to Sunday, moving
// from month to month, and what a screen reader hears for a day played. Pure: a month is a year and a month number,
// and days of the week come from UTC dates, so nothing depends on the zone of the machine this runs on.
import { offBy } from "./share";

/** A calendar month: `month` is 1 for January to 12 for December. */
export type Month = { year: number; month: number };

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** The month of a "YYYY-MM-DD" date. */
export function monthOf(date: string): Month {
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) };
}

/** "December 2026". */
export function monthTitle(m: Month): string {
  return `${MONTH_NAMES[m.month - 1]} ${m.year}`;
}

/** The month `n` months after `m` (before it when `n` is negative). */
export function addMonths(m: Month, n: number): Month {
  const index = m.year * 12 + (m.month - 1) + n;
  return { year: Math.floor(index / 12), month: (((index % 12) + 12) % 12) + 1 };
}

export function sameMonth(a: Month, b: Month): boolean {
  return a.year === b.year && a.month === b.month;
}

/** True when `a` is before `b`. */
export function monthBefore(a: Month, b: Month): boolean {
  return a.year * 12 + a.month < b.year * 12 + b.month;
}

/** The month as weeks of seven days, Monday first; a day outside the month is null. */
export function monthGrid(m: Month): Array<Array<number | null>> {
  const first = new Date(Date.UTC(m.year, m.month - 1, 1));
  const length = new Date(Date.UTC(m.year, m.month, 0)).getUTCDate();
  // getUTCDay counts from Sunday (0); Monday first means Monday is 0 and Sunday 6
  const lead = (first.getUTCDay() + 6) % 7;
  const cells: Array<number | null> = [...Array<null>(lead).fill(null), ...Array.from({ length }, (_, i) => i + 1)];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: Array<Array<number | null>> = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/**
 * "3 December: 86, off by 6 years", or "...: 100, exact": a played day as a screen reader reads it. A five-map day
 * (`maps` 5) reads its average instead: "4 December: average 74 of 5 maps".
 */
export function dayLabel(date: string, score: number, distance: number, maps: 1 | 5 = 1): string {
  const day = Number(date.slice(8, 10));
  const { month } = monthOf(date);
  if (maps === 5) return `${day} ${MONTH_NAMES[month - 1]}: average ${score} of 5 maps`;
  const off = offBy(distance);
  return `${day} ${MONTH_NAMES[month - 1]}: ${score}, ${off[0].toLowerCase()}${off.slice(1)}`;
}
