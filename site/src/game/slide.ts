// The reveal's line (Peter, 5 December 2026: "is there also a way to indicate better visually to show how far apart we
// guessed it", and of three sketches he picked "Animated slide"). A line runs across the era's years, its two ends
// labelled; the answer span is a band on it; a dot starts at the guess and slides to the nearest edge of the band
// while a label counts the years off. A guess inside the span sits on the band, "Spot on", and does not move.
//
// Each year is a point on the line, the era's first year at its left end and its last at its right, so the dot moves
// the same length for each year off. Years run across 1 BC and AD 1 with no year 0 (years.ts), so the points are
// counted from the slider's places (toSlider), which skip it. Positions are shares of the line's width, from 0 at its
// left end to 1 at its right; anything past an end is held at that end. A one-year span is a band of no width here:
// the page draws every band a little wider than its years (SlideLine.tsx), so it always shows.
//
// Only ever drawn from a stored result (the reveal exists only after the guess), so the span is never on the page
// before. Pure, with no DOM, so the unit tests can import it.
import { toSlider, yearText, spanText } from "./years";
import type { Range } from "./years";

/** How long the slide takes, in milliseconds: short, so the score is not kept waiting. */
export const SLIDE_MS = 800;

/** Where things sit on the line, as shares of its width. */
export type SlideGeometry = {
  /** The band's left and right edges: the span's first year and its last. */
  start: number;
  end: number;
  /** The dot's start: the guess. */
  from: number;
  /** The dot's end: the band's edge nearest the guess, or `from` for a guess inside the span. */
  to: number;
  /** The way the dot goes: 1 to the right (a guess before the span), -1 to the left (after it), 0 for none (inside). */
  dir: 1 | -1 | 0;
  /** True for a guess inside the span: the dot sits on the band, and nothing moves. */
  inside: boolean;
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function slideGeometry(range: Range, span: { startYear: number; endYear: number }, guess: number): SlideGeometry {
  const first = toSlider(range.min, range);
  const width = toSlider(range.max, range) - first;
  const at = (year: number) => clamp01((toSlider(year, range) - first) / width);
  const start = at(span.startYear);
  const end = at(span.endYear);
  const from = at(guess);
  if (guess < span.startYear) return { start, end, from, to: start, dir: 1, inside: false };
  if (guess > span.endYear) return { start, end, from, to: end, dir: -1, inside: false };
  return { start, end, from, to: from, dir: 0, inside: true };
}

/** The slide's easing: a cubic ease-out, quick at first and settling gently. `t` is held to 0 to 1. */
export function easeOut(t: number): number {
  const s = clamp01(t);
  return 1 - (1 - s) ** 3;
}

/** The dot's place at `t` of the way through the slide (0 to 1, before easing). */
export function slideAt(g: SlideGeometry, t: number): number {
  return g.from + (g.to - g.from) * easeOut(t);
}

/** The years the label shows at `t` of the way through the slide: whole years, 0 at the start, `distance` at the end. */
export function countAt(distance: number, t: number): number {
  return Math.round(distance * easeOut(t));
}

/** The label over a guess inside the span. */
export const SPOT_ON = "Spot on";

/**
 * The label over the slide, counting: "0 years" as it starts, "1 year", "7 years". A guess inside the span never
 * counts: its label is SPOT_ON.
 */
export function yearsLabel(years: number): string {
  return years === 1 ? "1 year" : `${years} years`;
}

/** The line's two end labels, the era's first and last years as the page writes them: "1945", "1000 BC", "AD 499". */
export function endLabels(range: Range): [string, string] {
  const bc = range.min < 0;
  return [yearText(range.min, bc), yearText(range.max, bc)];
}

/**
 * The line in words, for a screen reader (the line itself is hidden from one): "Your guess 1961, answer 1968 to 1969,
 * 7 years off", or "..., spot on". `bc` is true in an era with BC years, where an AD year is written "AD 14".
 */
export function slideText(guess: number, span: { startYear: number; endYear: number }, distance: number, bc: boolean): string {
  const off = distance === 0 ? "spot on" : `${yearsLabel(distance)} off`;
  return `Your guess ${yearText(guess, bc)}, answer ${spanText(span.startYear, span.endYear, bc)}, ${off}`;
}
