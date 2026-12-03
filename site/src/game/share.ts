// The share texts. No spoilers (design section 7): never the year, the span or a clue. (An older era's first and last
// years are in its name, which is the same for every puzzle of the era.)
//
// After a round, Share sends the puzzle's number, how far off, the score as a row of ten squares and as a number with
// its score-band emoji (Task 10b), and the site's address:
//
//   Globeyear Modern #12
//   Off by 4 years
//   🟫🟫🟫🟫🟫🟫🟫🟫⬜⬜ 84/100 🎯
//   https://<site>
//
// From the Stats sheet, Share stats sends the streak, the best streak, games played and the average:
//
//   Globeyear Modern stats
//   Streak 5 🔥 (best 12)
//   Played 30 · average 78
//   https://<site>
//
// Every text names its era (Peter, 3 December 2026): "Modern" as above, an older era with its years as the page writes
// them ("Globeyear Medieval (500–1491) #12", "Globeyear Ancient (1000 BC–AD 499), random year", "Globeyear Medieval
// (500–1491) stats"), and the page gives an older era's own address. The modern era's years are left out: its last year
// moves on each January, and "Modern" says enough.
import { ERA_NAMES } from "./eras";
import type { Era } from "./eras";
import { squares } from "./score";
import { eraTitle } from "./years";
import type { Range } from "./years";

const FILLED = "🟫";
const EMPTY = "⬜";

/** "Exact" inside the span, else "Off by 1 year" or "Off by N years". The reveal says the same. */
export function offBy(distance: number): string {
  if (distance === 0) return "Exact";
  return distance === 1 ? "Off by 1 year" : `Off by ${distance} years`;
}

/**
 * The emoji after the score in the share text, by band (Peter, 2 December 2026): 100 is a crown, 90 to 99 a cup,
 * 75 to 89 a target, and below 75 nothing.
 */
export function scoreBand(score: number): string {
  if (score >= 100) return "👑";
  if (score >= 90) return "🏆";
  if (score >= 75) return "🎯";
  return "";
}

/** "Globeyear Modern", or "Globeyear Medieval (500–1491)" for an older era with its range. */
const titleOf = (era: Era = "modern", range?: Range) => `Globeyear ${era === "modern" ? ERA_NAMES.modern : eraTitle(era, range)}`;

/**
 * The text Share sends. `number` is the daily's number, or null for a random round; `era` is the modern one unless
 * named, and `range` its years, which an older era's name carries; `url` is the address to share (the site's, or an older era's page). The squares are `squares(score)` filled
 * out of ten.
 */
export function shareText(r: { number: number | null; distance: number; score: number; era?: Era; range?: Range }, url: string): string {
  const filled = Math.min(10, Math.max(0, squares(r.score)));
  const band = scoreBand(r.score);
  return [
    r.number === null ? `${titleOf(r.era, r.range)}, random year` : `${titleOf(r.era, r.range)} #${r.number}`,
    offBy(r.distance),
    `${FILLED.repeat(filled)}${EMPTY.repeat(10 - filled)} ${r.score}/100${band === "" ? "" : ` ${band}`}`,
    url,
  ].join("\n");
}

/**
 * The text Share stats sends: the era's name when it is an older one, the current streak (with a fire only while there
 * is one), the best streak, the dailies played and their average (left out while nothing is played), and the address.
 */
export function statsShareText(
  s: { current: number; best: number; played: number; average: number | null; era?: Era; range?: Range },
  url: string,
): string {
  return [
    `${titleOf(s.era, s.range)} stats`,
    `Streak ${s.current}${s.current > 0 ? " 🔥" : ""} (best ${s.best})`,
    `Played ${s.played}${s.average === null ? "" : ` · average ${s.average}`}`,
    url,
  ].join("\n");
}
