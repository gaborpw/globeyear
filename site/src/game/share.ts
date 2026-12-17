// The share texts. No spoilers (design section 7): never the year, the span or a clue. (An older era's first and last
// years are in its name on a round's text and the stats', which is the same for every puzzle of the era. A five-map
// day's text holds the day's date: a calendar date, never a puzzle's year.)
//
// After a round, Share sends the puzzle's number, how far off, the score as a row of ten squares and as a number with
// its score-band emoji (Task 10b), and the era's own page. A filled square is green, an empty one white (Peter,
// 4 December 2026: "not make the color brown"):
//
//   Globeyear Modern #12
//   Off by 4 years
//   🟩🟩🟩🟩🟩🟩🟩🟩⬜⬜ 84/100 🎯
//   https://<site>/era/modern
//
// From the Stats sheet, Share stats sends the streak, the best streak, games played and the average:
//
//   Globeyear Modern stats
//   Streak 5 🔥 (best 12)
//   Played 30 · average 78
//   https://<site>/era/modern
//
// and once dailies are five maps it counts days: "Played 30 days · average 74".
//
// On a five-map day (docs/five-map-daily.md, section 5) Share comes after the fifth map only. Its text is the one Peter
// picked on 10 December 2026: the day's date between two globes, the player's daily streak and average, a coloured
// square per map with the day's total, then a blank line, the address and #globeyear. Every daily names itself and
// links to its own page (docs/all-eras-daily.md, section 5: the modern daily too, since it took its own address, so
// its text never reads like the All eras daily's that will take the home page):
//
//   🌍 Modern · Dec 10, 2026 🌍
//   🔥 5 | Avg. Score: 78
//   🟩🟨🟧🟩🟥 = 372
//
//   https://globeyear.com/era/modern
//   #globeyear
//
// - The date is the daily's own, as the player's day: the local date the day was started on, which every guess of the
//   day carries, so a day finished after midnight still gives its own date. The month is its English short name. The
//   era's name goes before the date, with no years: "🌍 Medieval · Dec 10, 2026 🌍".
// - The streak and the average are the numbers the Stats sheet shows for the era (GET /api/stats, asked for again
//   after the fifth guess): the current daily streak, the day just finished included, and the average of every day
//   played, both whole numbers. Until those numbers are in, or when they could not be loaded, the line is left out
//   rather than guessed: the rest of the text is whole without it.
// - A square per map, in the day's common order, so the third square is the same map in every friend's text, coloured
//   by the map's score: 🟩 90 to 100, 🟨 75 to 89, 🟧 50 to 74, 🟥 under 50. Then " = " and the five's total (out of
//   500, which the text leaves unsaid).
// - No "off by" and no score per map: five of those would give too much away.
//
// The All eras daily's text (docs/all-eras-daily.md, section 6) has the same look, with "All eras" before the date, its
// era's mark before each map's square (🏺 Ancient, 🏰 Medieval, ⛵ Early modern, 🏢 Modern: each drawn as an emoji by
// default, Unicode's Emoji_Presentation), and the home page's address, the All eras daily's own:
//
//   🌍 All eras · Dec 10, 2026 🌍
//   🔥 5 | Avg. Score: 78
//   🏺🟩 🏰🟨 🏰🟧 ⛵🟩 🏢🟥 = 372
//
//   https://globeyear.com
//   #globeyear
//
// The marks go with their squares in the day's common order. An era is no spoiler: the page names it before the guess.
//
// A random set's text (the set card's Share) has the same look with "Random set" in place of the date ("🌍 Modern ·
// Random set 🌍", "🌍 Medieval · Random set 🌍") and no streak line, since the streak and the average belong to the
// daily. Its address is the era's random page. An All eras set's ("🌍 All eras · Random set 🌍") marks each square with
// its map's era, as the All eras daily's does, and links /random.
//
// A round's text and the stats' name their era (Peter, 3 December 2026): "Modern" as above, an older era with its years
// as the page writes them ("Globeyear Medieval (500–1491) #12", "Globeyear Ancient (1000 BC–AD 499), random year",
// "Globeyear Medieval (500–1491) stats"), and the page gives the era's own address (/era/<era>, /era/modern too). The
// modern era's years are left out: its last year moves on each January, and "Modern" says enough.
//
// The address is on a line of its own: the last line of a round's text and the stats', and the line before #globeyear
// in a five-map day's and a set's. Copy puts the whole text on the clipboard, the address and #globeyear in their
// places. A share sheet takes the address apart, as its own url, with every other line as its text, #globeyear
// included (forShareSheet): Peter's shares from Chrome on his Mac arrived without the link (4 December 2026) while it
// was only a line of the text. So where the app shared to puts the link after the text, #globeyear comes before the
// link there. An iPhone or iPad still gets the whole text alone, in its own order (shareDataFor in src/lib/share.ts
// says why).
import { isLocalDate } from "./dates";
import { dailyName } from "./eras";
import type { Daily, Era } from "./eras";
import { squares } from "./score";
import { eraTitle } from "./years";
import type { Range } from "./years";

const FILLED = "🟩";
const EMPTY = "⬜";

/** The last line of a five-map day's text and a random set's, after the address (Peter, 10 December 2026). */
const HASHTAG = "#globeyear";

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

/** "Globeyear Modern", "Globeyear All eras", or "Globeyear Medieval (500–1491)" for an older era with its range. */
const titleOf = (era: Daily = "modern", range?: Range) =>
  `Globeyear ${era === "modern" || era === "all" ? dailyName(era) : eraTitle(era, range)}`;

/** Each era's mark before its map's square in the All eras daily's text (docs/all-eras-daily.md, section 6). */
export const ERA_MARKS: Record<Era, string> = { "classical-ancient": "🏺", medieval: "🏰", "early-modern": "⛵", modern: "🏢" };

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

/** The months' English short names, as a five-map day's text writes its date. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * "Dec 10, 2026" for "2026-12-10": a day's date as its share text writes it. Throws for anything but a real
 * YYYY-MM-DD.
 */
export function shareDate(date: string): string {
  if (!isLocalDate(date)) throw new Error("the date is not a YYYY-MM-DD date");
  const [year, month, day] = date.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

/**
 * A map's square in a five-map day's text and a random set's, by its score (Peter, 10 December 2026): 🟩 90 to 100,
 * 🟨 75 to 89, 🟧 50 to 74, 🟥 under 50.
 */
export function scoreSquare(score: number): string {
  if (score >= 90) return "🟩";
  if (score >= 75) return "🟨";
  if (score >= 50) return "🟧";
  return "🟥";
}

/** The numbers of five maps played, as daySummary (src/game/day.ts) gives them: each map's score, and their total. */
type Played = { scores: readonly number[]; total: number };

/** A five-map text's first line: `label` (the date, or "Random set") between two globes, the daily's name first. */
const headLine = (label: string, era: Daily = "modern") => `🌍 ${dailyName(era)} · ${label} 🌍`;

/**
 * A square per map, in the order given, then " = " and their total; with `marks` (the All eras daily's), each square
 * after its map's era mark, the pairs apart.
 */
const squaresLine = (scores: readonly number[], total: number, marks?: readonly string[]) =>
  `${marks ? scores.map((s, i) => `${marks[i]}${scoreSquare(s)}`).join(" ") : scores.map(scoreSquare).join("")} = ${total}`;

/** The player's daily numbers in the era as the Stats sheet shows them: the current streak and the average. */
export type DailyNumbers = { streak: number; average: number };

/**
 * The text Share sends after a five-map day: the day's date (`date`, the player's YYYY-MM-DD the day was started on)
 * between two globes, with the daily's name before it; the streak and the average of `daily` when they are known;
 * a square per map and the five's total; a blank line, the address and #globeyear. `daily` is null (or left out)
 * until the stats after the day are in, or when they could not be loaded: its line is then left out, never guessed.
 *
 * Each player plays the day's five maps in an order of their own (docs/five-map-daily.md, "Order per player"), so the
 * squares go in the day's common order, the same for everyone, so that the third square is the same map in every
 * friend's text. `common` (DayView's) gives the player's map numbers in that order: [2, 5, 1, 4, 3] puts their map 2
 * first. Without it, or with anything that is not an order of the maps, the squares stay in the player's order.
 *
 * On the All eras daily (`era` "all"), `eras` gives each map's era in the player's order, as `scores` does: each square
 * then follows its era's mark (ERA_MARKS), the pair in the day's common order. Without `eras`, one for each score, the
 * squares go alone.
 */
export function dayShareText(
  d: Played & { date: string; era?: Daily; common?: readonly number[] | null; daily?: DailyNumbers | null; eras?: readonly Era[] | null },
  url: string,
): string {
  const marks = d.eras && d.eras.length === d.scores.length ? inCommonOrder(d.eras.map((e) => ERA_MARKS[e]), d.common) : undefined;
  return [
    headLine(shareDate(d.date), d.era),
    ...(d.daily ? [`🔥 ${Math.round(d.daily.streak)} | Avg. Score: ${Math.round(d.daily.average)}`] : []),
    squaresLine(inCommonOrder(d.scores, d.common), d.total, marks),
    "",
    url,
    HASHTAG,
  ].join("\n");
}

/** The maps' items (in the player's order) in the day's common order, when `common` is an order of them; else as they are. */
function inCommonOrder<T>(items: readonly T[], common: readonly number[] | null | undefined): readonly T[] {
  if (!common || common.length !== items.length) return items;
  const sorted = [...common].sort((a, b) => a - b);
  if (!sorted.every((k, i) => k === i + 1)) return items;
  return common.map((k) => items[k - 1]);
}

/**
 * The text Share stats sends: the era's name when it is an older one, the current streak (with a fire only while there
 * is one), the best streak, the dailies played and their average (left out while nothing is played), and the address.
 * `days` names the count as days, as it reads once dailies are five maps (a day is all five).
 */
export function statsShareText(
  s: { current: number; best: number; played: number; average: number | null; era?: Daily; range?: Range; days?: boolean },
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
 * A share text as the share sheet takes it (navigator.share's data): the web address on a line of its own as `url`,
 * and every other line, in order, as `text`, so the address arrives as a link of its own, and once. The address is the
 * last line of a round's text and the stats', and the line before #globeyear in a five-map day's and a set's, which
 * stays in the text; should a text hold two, the last is taken. A text with no line that is an http or https address,
 * or nothing but one, is left whole, with no url.
 */
export function forShareSheet(text: string): { text: string; url?: string } {
  const lines = text.split("\n");
  const at = lines.findLastIndex(isWebAddress);
  if (at === -1 || lines.length < 2) return { text };
  return { text: lines.filter((_, i) => i !== at).join("\n"), url: lines[at] };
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
 * (dayShareText), with "Random set" in place of the date, no streak line (the streak and the average are the daily's)
 * and the era's random address. The squares go in the set's order, the only one there is. Never a year, a span, a clue
 * or "off by".
 *
 *   🌍 Modern · Random set 🌍
 *   🟩🟨🟧🟩🟥 = 372
 *
 *   https://<site>/era/modern/random
 *   #globeyear
 *
 * An All eras set (`era` "all") gives each map's era in `eras`, in the set's order: each square then follows its era's
 * mark (ERA_MARKS), as on the All eras daily. Without `eras`, one for each score, the squares go alone.
 */
export function setShareText(d: Played & { era?: Daily; eras?: readonly Era[] | null }, url: string): string {
  const marks = d.eras && d.eras.length === d.scores.length ? d.eras.map((e) => ERA_MARKS[e]) : undefined;
  return [headLine("Random set", d.era), squaresLine(d.scores, d.total, marks), "", url, HASHTAG].join("\n");
}
