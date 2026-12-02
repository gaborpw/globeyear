// Scoring a guess. The score is out of 100 and falls on a "gentle curve": 100 for a guess inside the answer span,
// otherwise 100 times e to the power of minus (years outside the span) over (0.5 times the era's width in years),
// rounded. So every era falls at the same pace relative to its own width.
// Peter's decision, design section 17, items 7 and 10 (2 December 2026). For 1945 to 2025: 1 year off scores 98,
// 3 off 93, 5 off 88, 10 off 78, 21 off 59, 40 off 37.
// Peter changed the pace from 0.3 to 0.5 on 2 December 2026, after playing the prototype: under 0.3, 3 years off
// scored 88, which felt too low.
//
// The server only passes whole numbers from validated input, so nonsense here means a bug upstream: these functions
// throw rather than repair it. The messages never repeat the values, since a span is secret until the guess is stored.

/**
 * The share of the era's width at which the score falls to about 37 (1 over e). At 0.5 that is half the width:
 * 40 years off for 1945 to 2025.
 */
export const SCORE_SHARE = 0.5;

/** Years from the guess to the nearest end of the span; 0 when the guess is inside it. */
export function distance(guess: number, span: { startYear: number; endYear: number }): number {
  if (span.endYear < span.startYear) throw new Error("a span cannot end before it starts");
  // Math.max passes a guess that is not a number through as NaN (never 0), so score refuses it.
  return Math.max(0, span.startYear - guess, guess - span.endYear);
}

/** The score out of 100 for a guess that many years outside the span, in an era running from min to max. */
export function score(distance: number, range: { min: number; max: number }): number {
  if (!Number.isInteger(distance) || distance < 0) {
    throw new Error("distance must be a whole number of years, zero or more");
  }
  const width = range.max - range.min;
  // Written as "not more than zero" so a width that is not a number is refused too.
  if (!(width > 0)) throw new Error("the era's range must be more than zero years wide");
  if (distance === 0) return 100;
  return Math.round(100 * Math.exp(-distance / (SCORE_SHARE * width)));
}

/** How many of the ten squares in the share text are filled: 0 to 10. */
export function squares(score: number): number {
  return Math.round(score / 10);
}
