// Scoring a guess. The score is out of 100 and falls on a "gentle curve": 100 for a guess inside the answer span,
// otherwise 100 times e to the power of minus (years outside the span) over the era's pace in years, rounded.
// Peter's decision, design section 17, items 7 and 10 (2 December 2026). For the modern era: 1 year off scores 98,
// 3 off 93, 5 off 88, 10 off 78, 21 off 59, 40 off 37.
// Peter changed the pace from 0.3 to 0.5 of the era's width on 2 December 2026, after playing the prototype: under
// 0.3, 3 years off scored 88, which felt too low. Half of 1945 to 2025 is 40 years.
// When the modern era grows back to 1880 (docs/1880-1944-plan.md, section 7, Peter's decision B1) the pace stays 40
// years: half of 1880 to 2025 would be 72.5 and score every guess higher. So the modern pace is a number of years now,
// not a share of the width, and scores stay as they were. Stored results keep the score they were given.
//
// The three older eras fall at a pace of their own instead, from the density of their maps (Peter's decision B1,
// docs/older-eras-proposal.md section 5): 37 points at about 23 maps away, as in the modern era. Only that one constant
// per era changes; the curve's shape is the same. Years there run across 1 BC and AD 1 with no year 0 (src/game/years.ts).
//
// The server only passes whole numbers from validated input, so nonsense here means a bug upstream: these functions
// throw rather than repair it. The messages never repeat the values, since a span is secret until the guess is stored.

import type { Era, OlderEra } from "./eras";

/**
 * The years at which the modern era's score falls to about 37 (1 over e): 40, half of 1945 to 2025, whatever year the
 * era's data starts in (Peter's decision B1, docs/1880-1944-plan.md).
 */
export const MODERN_PACE = 40;

/** The years at which an older era's score falls to about 37: its width times 23 over its count of maps, rounded. */
export const ERA_PACE: Record<OlderEra, number> = { "classical-ancient": 228, medieval: 151, "early-modern": 77 };

/** `b - a`, one less when the two lie either side of year 0, which does not exist. */
const yearsBetween = (a: number, b: number) => b - a - (a < 0 && b > 0 ? 1 : 0);

/**
 * Years from the guess to the nearest end of the span; 0 when the guess is inside it. Counted across 1 BC and AD 1
 * without a year 0, so 1 BC is one year from AD 1.
 */
export function distance(guess: number, span: { startYear: number; endYear: number }): number {
  if (span.endYear < span.startYear) throw new Error("a span cannot end before it starts");
  // Math.max passes a guess that is not a number through as NaN (never 0), so score refuses it.
  return Math.max(0, yearsBetween(guess, span.startYear), yearsBetween(span.endYear, guess));
}

/** The years at which the score falls to about 37: the modern era's 40, or an older era's own pace. */
export function paceOf(era: Era): number {
  return era === "modern" ? MODERN_PACE : ERA_PACE[era];
}

/**
 * The score out of 100 for a guess that many years outside the span, in `era` (the modern one unless named), which
 * runs from min to max. The range sets no pace; it is checked, so a bad one from upstream is never scored.
 */
export function score(distance: number, range: { min: number; max: number }, era: Era = "modern"): number {
  if (!Number.isInteger(distance) || distance < 0) {
    throw new Error("distance must be a whole number of years, zero or more");
  }
  const width = range.max - range.min;
  // Written as "not more than zero" so a width that is not a number is refused too.
  if (!(width > 0)) throw new Error("the era's range must be more than zero years wide");
  if (distance === 0) return 100;
  return Math.round(100 * Math.exp(-distance / paceOf(era)));
}

/** How many of the ten squares in the share text are filled: 0 to 10. */
export function squares(score: number): number {
  return Math.round(score / 10);
}

/**
 * A day's score (docs/five-map-daily.md, section 1): the mean of its rounds' scores, rounded to a whole number. A
 * five-map day's is the mean of its five; a one-map day's (before the switch) its one score. It is what the stats, the
 * streak, the spread and the share text use. Throws for no scores, or a score that is not a whole number from 0 to 100.
 */
export function dayScore(scores: readonly number[]): number {
  if (scores.length === 0) throw new Error("a day's score needs at least one round's score");
  if (!scores.every((s) => Number.isInteger(s) && s >= 0 && s <= 100)) throw new Error("a score must be a whole number from 0 to 100");
  return Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
}
