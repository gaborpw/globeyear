import { expect, test } from "vitest";
import { parseYear } from "../src/game/yearInput";

// The plan's cases (Task 9) and Review Focus item 3: a year that is not a whole number in range is explained, never sent.

const modern = { min: 1945, max: 2025 };
const EMPTY = "Enter a year";
const WHOLE = "Enter a whole year, like 1975";
const RANGE = "Pick a year from 1945 to 2025";

test("a whole year in range is taken", () => {
  expect(parseYear("1975", modern)).toEqual({ ok: true, year: 1975 });
});

test("spaces around it are fine", () => {
  expect(parseYear(" 1975 ", modern)).toEqual({ ok: true, year: 1975 });
});

test("each kind of bad input gets its own message", () => {
  const cases: Array<[string, string]> = [
    ["", EMPTY],
    ["19.5", WHOLE],
    ["1e3", WHOLE],
    ["abc", WHOLE],
    ["-5", RANGE],
    ["1944", RANGE],
    ["3000", RANGE],
  ];
  for (const [text, message] of cases) expect(parseYear(text, modern), JSON.stringify(text)).toEqual({ ok: false, message });
});

test("the ends of the range are in it", () => {
  expect(parseYear("1945", modern)).toEqual({ ok: true, year: 1945 });
  expect(parseYear("2025", modern)).toEqual({ ok: true, year: 2025 });
});

test("only plain digits count as a whole year", () => {
  // blanks only, a sign, a decimal point with nothing after it, digits from another script, hex and pasted words
  expect(parseYear("   ", modern)).toEqual({ ok: false, message: EMPTY });
  for (const text of ["+1975", "1975.", "1975.0", "١٩٧٥", "0x7b7", "1975 AD", "19 75", "Infinity", "NaN"]) {
    expect(parseYear(text, modern), JSON.stringify(text)).toEqual({ ok: false, message: WHOLE });
  }
});

test("the range message names the range it was given", () => {
  expect(parseYear("1500", { min: 1880, max: 2025 })).toEqual({ ok: false, message: "Pick a year from 1880 to 2025" });
  // a number far too big for a year is out of range, not a crash
  expect(parseYear("99999999999999999999", modern)).toEqual({ ok: false, message: RANGE });
});
