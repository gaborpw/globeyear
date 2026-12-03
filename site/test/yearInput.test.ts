import { describe, expect, test } from "vitest";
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

// The ancient era runs from 1000 BC to AD 499: a year BC may be typed as "200 BC" or "-200", and there is no year 0.
describe("an era with BC years", () => {
  const ancient = { min: -1000, max: 499 };
  const LIKE = "Enter a year, like 200 BC or AD 14";
  const ANCIENT_RANGE = "Pick a year from 1000 BC to AD 499";
  const ZERO = "There is no year 0: 1 BC is followed by AD 1";

  test("BC and AD, before or after the number, in any case, with or without a space", () => {
    const cases: Array<[string, number]> = [
      ["200 BC", -200], ["200BC", -200], ["200 bc", -200], ["200 BCE", -200], ["-200", -200], [" 1000 BC ", -1000],
      ["AD 14", 14], ["ad14", 14], ["14 AD", 14], ["14 CE", 14], ["14", 14], ["499", 499], ["1 BC", -1], ["AD 1", 1],
    ];
    for (const [text, year] of cases) expect(parseYear(text, ancient), JSON.stringify(text)).toEqual({ ok: true, year });
  });

  test("there is no year 0, however it is written", () => {
    for (const text of ["0", "-0", "0 BC", "AD 0", "000"]) expect(parseYear(text, ancient), JSON.stringify(text)).toEqual({ ok: false, message: ZERO });
  });

  test("out of range names the range in BC and AD", () => {
    for (const text of ["1001 BC", "-1001", "500", "AD 500"]) expect(parseYear(text, ancient), JSON.stringify(text)).toEqual({ ok: false, message: ANCIENT_RANGE });
  });

  test("anything else is not a year", () => {
    for (const text of ["BC 200", "200 B.C.", "-200 BC", "AD -5", "AD", "19.5", "abc", "200 AD BC"]) {
      expect(parseYear(text, ancient), JSON.stringify(text)).toEqual({ ok: false, message: LIKE });
    }
  });

  test("an era after AD 1 still takes plain digits only, and its message is unchanged", () => {
    const medieval = { min: 500, max: 1491 };
    expect(parseYear("1066", medieval)).toEqual({ ok: true, year: 1066 });
    expect(parseYear("AD 1066", medieval)).toEqual({ ok: false, message: WHOLE });
    expect(parseYear("200", medieval)).toEqual({ ok: false, message: "Pick a year from 500 to 1491" });
  });
});
