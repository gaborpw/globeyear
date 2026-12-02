// The share text: what Share copies after a round. No spoilers (design section 7): the puzzle's number, how far off,
// the score as a row of ten squares and as a number, and the site's address. Never the year, the span or a clue.
//
//   Globeyear #12
//   Off by 4 years
//   🟫🟫🟫🟫🟫🟫🟫🟫⬜⬜ 84/100
//   https://<site>
import { squares } from "./score";

const FILLED = "🟫";
const EMPTY = "⬜";

/** "Exact" inside the span, else "Off by 1 year" or "Off by N years". The reveal says the same. */
export function offBy(distance: number): string {
  if (distance === 0) return "Exact";
  return distance === 1 ? "Off by 1 year" : `Off by ${distance} years`;
}

/**
 * The text Share copies. `number` is the daily's number, or null for a random round; `url` is the site's own address
 * (the page's origin). The squares are `squares(score)` filled out of ten.
 */
export function shareText(r: { number: number | null; distance: number; score: number }, url: string): string {
  const filled = Math.min(10, Math.max(0, squares(r.score)));
  return [
    r.number === null ? "Globeyear, random year" : `Globeyear #${r.number}`,
    offBy(r.distance),
    `${FILLED.repeat(filled)}${EMPTY.repeat(10 - filled)} ${r.score}/100`,
    url,
  ].join("\n");
}
