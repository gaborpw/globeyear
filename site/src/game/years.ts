// Years as the game counts and writes them. A year before AD 1 is negative (-200 is 200 BC) and there is no year 0:
// 1 BC (-1) is followed by AD 1 (1), as the older eras' data counts them (docs/older-eras-proposal.md, section 3,
// "Years"). The modern era never meets a BC year, so everything here leaves its years as they were.
// Written as the data's clues write them: "509 BC", "1066", and "AD 14" where BC years are about. Pure, with no Node
// imports, so the browser can use it too.
import { ERA_NAMES } from "./eras";
import type { Daily, Era } from "./eras";

/** A range of years, both ends included. */
export type Range = { min: number; max: number };

/**
 * A year as the page writes it: "200 BC" before AD 1; after it plain ("1066"), or "AD 14" when `bc` says BC years are
 * about (the other end of a span, or an era that starts BC). Throws on 0, which is no year.
 */
export function yearText(year: number, bc = false): string {
  if (year === 0) throw new Error("there is no year 0");
  if (year < 0) return `${-year} BC`;
  return bc ? `AD ${year}` : String(year);
}

/**
 * A span as the reveal writes it: "1990", "1990 to 1991", "202 BC to 198 BC" or "5 BC to AD 3"; with `bc` (an era
 * that starts BC) an AD span says so too: "AD 23 to AD 29".
 */
export function spanText(startYear: number, endYear: number, bc = false): string {
  if (startYear === endYear) return yearText(startYear, bc);
  bc ||= startYear < 0 || endYear < 0;
  return `${yearText(startYear, bc)} to ${yearText(endYear, bc)}`;
}

/** True when the range runs from a BC year to an AD one, so it skips year 0. */
export function crossesYearZero(range: Range): boolean {
  return range.min < 0 && range.max > 0;
}

/** How many years from `startYear` to `endYear`, both included, with no year 0 between them. */
export function yearsIn(startYear: number, endYear: number): number {
  return endYear - startYear + 1 - (startYear < 0 && endYear > 0 ? 1 : 0);
}

/**
 * The slider's place for a year. A slider counts every whole number, so in a range across year 0 each AD year sits one
 * place down (AD 1 at place 0) and no place is year 0. Any other range is left as it is, so the modern slider's value
 * is still the year.
 */
export function toSlider(year: number, range: Range): number {
  return crossesYearZero(range) && year > 0 ? year - 1 : year;
}

/** The year at a slider's place: toSlider undone. */
export function fromSlider(place: number, range: Range): number {
  return crossesYearZero(range) && place >= 0 ? place + 1 : place;
}

/** An era's years as its name gives them: "1000 BC–AD 499", "500–1491". */
export function rangeText(range: Range): string {
  const bc = range.min < 0;
  return `${yearText(range.min, bc)}–${yearText(range.max, bc)}`;
}

/** An era's name with its years, as the page writes it (Peter, 3 December 2026): "Medieval (500–1491)". Without a range, its name alone. */
export function eraTitle(era: Era, range?: Range): string {
  return range ? `${ERA_NAMES[era]} (${rangeText(range)})` : ERA_NAMES[era];
}

/** A daily's title: an era's as eraTitle gives it, or "All eras", never with years (its maps are of every era's). */
export function dailyTitle(daily: Daily, range?: Range): string {
  return daily === "all" ? "All eras" : eraTitle(daily, range);
}
