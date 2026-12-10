// The five-map daily on the page (docs/five-map-daily.md, sections 1 and 5): a day is five maps of one era, played in
// order, and its score is the mean of the five, rounded (dayScore, which the server uses for the stats and the
// spread). The day card also gives the five's total, out of 500 (Peter, 5 December 2026: "5 guesses that then shows
// your total score and average"), and the share text the total alone; it is only shown, never stored or counted.
// Pure, so the summary's numbers and the labels are tested on their own (test/day.test.ts).
import { dayScore } from "./score";

/** The maps in a five-map day: the server's DAY_MAPS (src/server/day-schedule.ts), which the tests keep equal. */
export const DAY_MAPS = 5;

/**
 * A finished day as the day card shows it: each map's score in order, their total out of `outOf` (100 a map, so 500
 * for a five-map day), and the day's score, their rounded mean. The share text takes the scores (a coloured square
 * each) and the total.
 */
export type DaySummary = { scores: number[]; total: number; outOf: number; average: number };

/** The day card's numbers for the scores of a day's maps, in order. Throws for no scores, as dayScore does. */
export function daySummary(scores: readonly number[]): DaySummary {
  const average = dayScore(scores);
  return { scores: [...scores], total: scores.reduce((a, b) => a + b, 0), outOf: 100 * scores.length, average };
}

/** "Map 3 of 5": where the player is in the day, on the era line beside the daily's number. */
export function mapOf(round: number): string {
  return `Map ${round} of ${DAY_MAPS}`;
}

/** "Next map (2 of 5)": the reveal's main button after map `round`, for rounds 1 to 4. */
export function nextMapLabel(round: number): string {
  return `Next map (${round + 1} of ${DAY_MAPS})`;
}

/**
 * True when the Stats sheet should speak of five-map dailies (their streak rule, "Played 30 days"): on a five-map day's
 * own page (`onFiveMapDay`), or anywhere once the player has finished a five-map day (a day of `days` with 5 maps), so
 * a random round played after the day gives the same rule as the daily. Before the switch every day is one map, and
 * the one-map rule stays.
 */
export function fiveMapDailies(onFiveMapDay: boolean, days: ReadonlyArray<{ maps: 1 | 5 }>): boolean {
  return onFiveMapDay || days.some((d) => d.maps === DAY_MAPS);
}
