// The share texts. No spoilers (design section 7): never the year, the span or a clue. (An older era's first and last
// years are in its name, which is the same for every puzzle of the era.)
//
// After a round, Share sends the puzzle's number, how far off, the score as a row of ten squares and as a number with
// its score-band emoji (Task 10b), and the site's address. A filled square is green, an empty one white (Peter,
// 4 December 2026: "not make the color brown"):
//
//   Globeyear Modern #12
//   Off by 4 years
//   🟩🟩🟩🟩🟩🟩🟩🟩⬜⬜ 84/100 🎯
//   https://<site>
//
// From the Stats sheet, Share stats sends the streak, the best streak, games played and the average:
//
//   Globeyear Modern stats
//   Streak 5 🔥 (best 12)
//   Played 30 · average 78
//   https://<site>
//
// On a five-map day (docs/five-map-daily.md, section 5) Share comes after the fifth map only, and sends a row per map
// (its squares, score and band), then the five's total out of 500 and the day's average, with no "off by": five of
// those would give too much away.
//
//   Globeyear Modern #12
//   🟩🟩🟩🟩🟩🟩🟩🟩⬜⬜ 84 🎯
//   (four more rows)
//   Total 370/500 · Average 74/100
//   https://<site>
//
// and Share stats then counts days: "Played 30 days · average 74".
//
// Every text names its era (Peter, 3 December 2026): "Modern" as above, an older era with its years as the page writes
// them ("Globeyear Medieval (500–1491) #12", "Globeyear Ancient (1000 BC–AD 499), random year", "Globeyear Medieval
// (500–1491) stats"), and the page gives an older era's own address. The modern era's years are left out: its last year
// moves on each January, and "Modern" says enough.
//
// Each text ends with its address, which is what Copy puts on the clipboard. A share sheet takes the address apart, as
// its own url, with the rest as its text (forShareSheet): Peter's shares from Chrome on his Mac arrived without the link
// (4 December 2026) while it was only the text's last line. An iPhone or iPad still gets the whole text alone
// (shareDataFor in src/lib/share.ts says why).
import { ERA_NAMES } from "./eras";
import type { Era } from "./eras";
import { squares } from "./score";
import { eraTitle } from "./years";
import type { Range } from "./years";

const FILLED = "🟩";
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

/** A row of ten squares, `squares(score)` of them filled. */
function squaresOf(score: number): string {
  const filled = Math.min(10, Math.max(0, squares(score)));
  return `${FILLED.repeat(filled)}${EMPTY.repeat(10 - filled)}`;
}

/** The numbers of five maps played, as daySummary (src/game/day.ts) gives them. */
type Summary = { scores: readonly number[]; total: number; outOf: number; average: number };

/** A row per map in order (squares, score and its band), then the total out of `outOf` and the average out of 100. */
function summaryLines(d: Summary): string[] {
  return [
    ...d.scores.map((score) => {
      const band = scoreBand(score);
      return `${squaresOf(score)} ${score}${band === "" ? "" : ` ${band}`}`;
    }),
    `Total ${d.total}/${d.outOf} · Average ${d.average}/100`,
  ];
}

/**
 * The text Share sends after a five-map day: the era's name and the day's number, a row per map (squares, score and
 * its band), the total out of `outOf` and the day's average out of 100 on one line, and the address. The numbers are
 * daySummary's, over the scores in the player's own order: `average` is the day's score (dayScore).
 *
 * Each player plays the day's five maps in an order of their own (docs/five-map-daily.md, "Order per player"), so the
 * rows go in the day's common order, the same for everyone, so that row 3 is the same map in every friend's text.
 * `common` (DayView's) gives the player's map numbers in that order: [2, 5, 1, 4, 3] puts their map 2 first. Without
 * it, or with anything that is not an order of the maps, the rows stay in the player's order.
 */
export function dayShareText(d: Summary & { number: number; era?: Era; range?: Range; common?: readonly number[] | null }, url: string): string {
  return [`${titleOf(d.era, d.range)} #${d.number}`, ...summaryLines({ ...d, scores: inCommonOrder(d.scores, d.common) }), url].join("\n");
}

/** The scores (in the player's order) in the day's common order, when `common` is an order of them; else as they are. */
function inCommonOrder(scores: readonly number[], common: readonly number[] | null | undefined): readonly number[] {
  if (!common || common.length !== scores.length) return scores;
  const sorted = [...common].sort((a, b) => a - b);
  if (!sorted.every((k, i) => k === i + 1)) return scores;
  return common.map((k) => scores[k - 1]);
}

/**
 * The text Share stats sends: the era's name when it is an older one, the current streak (with a fire only while there
 * is one), the best streak, the dailies played and their average (left out while nothing is played), and the address.
 * `days` names the count as days, as it reads once dailies are five maps (a day is all five).
 */
export function statsShareText(
  s: { current: number; best: number; played: number; average: number | null; era?: Era; range?: Range; days?: boolean },
  url: string,
): string {
  return [
    `${titleOf(s.era, s.range)} stats`,
    `Streak ${s.current}${s.current > 0 ? " 🔥" : ""} (best ${s.best})`,
    `Played ${s.played}${s.days ? (s.played === 1 ? " day" : " days") : ""}${s.average === null ? "" : ` · average ${s.average}`}`,
    url,
  ].join("\n");
}

/**
 * A share text as the share sheet takes it (navigator.share's data): the web address on its last line as `url`, and
 * the lines before it as `text`, so the address arrives as a link of its own, and once. A text whose last line is no
 * http or https address is left whole, with no url.
 */
export function forShareSheet(text: string): { text: string; url?: string } {
  const lines = text.split("\n");
  const last = lines.at(-1) ?? "";
  if (lines.length < 2 || !isWebAddress(last)) return { text };
  return { text: lines.slice(0, -1).join("\n"), url: last };
}

/** True for an absolute http or https address. */
function isWebAddress(line: string): boolean {
  try {
    const { protocol } = new URL(line);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * The text Share sends after a random set (docs/five-map-daily.md, section 5, "Random sets"): as a five-map day's
 * (dayShareText), with no number and the era's random address. The numbers are daySummary's. Never a year, a span, a
 * clue or "off by".
 *
 *   Globeyear Modern, random set
 *   🟩🟩🟩🟩🟩🟩🟩🟩⬜⬜ 84 🎯
 *   (four more rows)
 *   Total 412/500 · Average 82/100
 *   https://<site>/random
 */
export function setShareText(d: Summary & { era?: Era; range?: Range }, url: string): string {
  return [`${titleOf(d.era, d.range)}, random set`, ...summaryLines(d), url].join("\n");
}
