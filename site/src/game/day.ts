// The five-map daily on the page (docs/five-map-daily.md, sections 1 and 5): a day is five maps of one era, played in
// order, and its score is the mean of the five, rounded (dayScore, which the server uses for the stats and the
// spread). Pure, so the summary's numbers and the labels are tested on their own (test/day.test.ts).
import { dayScore } from "./score";

/** The maps in a five-map day: the server's DAY_MAPS (src/server/day-schedule.ts), which the tests keep equal. */
export const DAY_MAPS = 5;

/** A finished day as the day card shows it: each map's score in order, and the day's score, their rounded mean. */
export type DaySummary = { scores: number[]; average: number };

/** The day card's numbers for the scores of a day's maps, in order. Throws for no scores, as dayScore does. */
export function daySummary(scores: readonly number[]): DaySummary {
  return { scores: [...scores], average: dayScore(scores) };
}

/** "Map 3 of 5": where the player is in the day, on the era line beside the daily's number. */
export function mapOf(round: number): string {
  return `Map ${round} of ${DAY_MAPS}`;
}

/** "Next map (2 of 5)": the reveal's main button after map `round`, for rounds 1 to 4. */
export function nextMapLabel(round: number): string {
  return `Next map (${round + 1} of ${DAY_MAPS})`;
}
