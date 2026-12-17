import { describe, expect, test } from "vitest";
import { ERA_NAMES, ERAS, OLDER_ERAS, dailyName, dailyPath, isEra, randomPath } from "../src/game/eras";
import { crossesYearZero, dailyTitle, eraTitle, fromSlider, rangeText, spanText, toSlider, yearText, yearsIn } from "../src/game/years";

// Years before AD 1 are negative and there is no year 0, as the older eras' data counts them (proposal section 3).

describe("eras", () => {
  test("the modern era and the three older ones, by the data's names", () => {
    expect(ERAS).toEqual(["modern", "classical-ancient", "medieval", "early-modern"]);
    expect(OLDER_ERAS).toEqual(["classical-ancient", "medieval", "early-modern"]);
    expect(ERAS.map((e) => ERA_NAMES[e])).toEqual(["Modern", "Ancient", "Medieval", "Early modern"]);
  });

  test("isEra takes only those names", () => {
    for (const e of ERAS) expect(isEra(e)).toBe(true);
    for (const e of ["", "Modern", "ancient", "renaissance", "__proto__", "toString", 1, null, undefined]) expect(isEra(e)).toBe(false);
  });
});

describe("yearText", () => {
  test("BC years say BC; AD years are plain unless BC years are about", () => {
    expect(yearText(-200)).toBe("200 BC");
    expect(yearText(-1)).toBe("1 BC");
    expect(yearText(1066)).toBe("1066");
    expect(yearText(14, true)).toBe("AD 14");
    expect(yearText(-14, true)).toBe("14 BC");
  });

  test("there is no year 0 to write", () => {
    expect(() => yearText(0)).toThrow("there is no year 0");
  });
});

describe("spanText", () => {
  test("one year, or from one year to another, BC on both ends when both are BC", () => {
    expect(spanText(1990, 1990)).toBe("1990");
    expect(spanText(1990, 1991)).toBe("1990 to 1991");
    expect(spanText(-202, -198)).toBe("202 BC to 198 BC");
    expect(spanText(-5, 3)).toBe("5 BC to AD 3");
    expect(spanText(-5, -5)).toBe("5 BC");
  });

  test("in an era that starts BC, an AD span says AD", () => {
    expect(spanText(23, 29, true)).toBe("AD 23 to AD 29");
    expect(spanText(23, 23, true)).toBe("AD 23");
    expect(spanText(-202, -198, true)).toBe("202 BC to 198 BC");
  });
});

describe("crossesYearZero", () => {
  test("only a range from BC to AD", () => {
    expect(crossesYearZero({ min: -1000, max: 499 })).toBe(true);
    expect(crossesYearZero({ min: 500, max: 1491 })).toBe(false);
    expect(crossesYearZero({ min: -1000, max: -1 })).toBe(false);
  });
});

describe("yearsIn", () => {
  test("counts the years of a span, both ends included, with no year 0", () => {
    expect(yearsIn(1990, 1990)).toBe(1);
    expect(yearsIn(1990, 1995)).toBe(6);
    expect(yearsIn(-5, -1)).toBe(5);
    expect(yearsIn(-1, 1)).toBe(2);
    expect(yearsIn(-5, 3)).toBe(8);
  });
});

describe("the slider", () => {
  const ancient = { min: -1000, max: 499 };
  const modern = { min: 1945, max: 2025 };

  test("in a range across year 0, AD years sit one place down, so no place is year 0", () => {
    expect([-1000, -1, 1, 2, 499].map((y) => toSlider(y, ancient))).toEqual([-1000, -1, 0, 1, 498]);
    expect([-1000, -1, 0, 1, 498].map((p) => fromSlider(p, ancient))).toEqual([-1000, -1, 1, 2, 499]);
  });

  test("every place gives a year that maps back to it", () => {
    for (let p = toSlider(ancient.min, ancient); p <= toSlider(ancient.max, ancient); p++) {
      const y = fromSlider(p, ancient);
      expect(y).not.toBe(0);
      expect(toSlider(y, ancient)).toBe(p);
    }
  });

  test("any other range is left as it is", () => {
    expect(toSlider(1945, modern)).toBe(1945);
    expect(fromSlider(2025, modern)).toBe(2025);
    expect(toSlider(500, { min: 500, max: 1491 })).toBe(500);
  });
});

describe("the eras' addresses", () => {
  test("every era is under /era/, the modern one too; the All eras daily is the home page, its random sets /random", () => {
    expect(dailyPath("all")).toBe("/");
    expect(randomPath("all")).toBe("/random");
    expect([dailyName("all"), dailyName("modern"), dailyName("early-modern")]).toEqual(["All eras", "Modern", "Early modern"]);
    expect([dailyPath("modern"), randomPath("modern")]).toEqual(["/era/modern", "/era/modern/random"]);
    expect([dailyPath("medieval"), randomPath("medieval")]).toEqual(["/era/medieval", "/era/medieval/random"]);
    expect(dailyPath("classical-ancient")).toBe("/era/classical-ancient");
  });
});

describe("an era's name with its years", () => {
  test("an older era's name has its years, with a dash and AD where BC years are about", () => {
    expect(rangeText({ min: -1000, max: 499 })).toBe("1000 BC–AD 499");
    expect(rangeText({ min: 500, max: 1491 })).toBe("500–1491");
    expect(eraTitle("classical-ancient", { min: -1000, max: 499 })).toBe("Ancient (1000 BC–AD 499)");
    expect(eraTitle("medieval", { min: 500, max: 1491 })).toBe("Medieval (500–1491)");
    // a daily's title: an era's as above, the All eras daily's never with years (its maps are of every era's)
    expect(dailyTitle("medieval", { min: 500, max: 1491 })).toBe("Medieval (500–1491)");
    expect(dailyTitle("all", { min: -1000, max: 2025 })).toBe("All eras");
    expect(eraTitle("early-modern", { min: 1492, max: 1879 })).toBe("Early modern (1492–1879)");
  });

  test("the modern era has its years too, and any era without its range is its name alone", () => {
    expect(eraTitle("modern", { min: 1945, max: 2025 })).toBe("Modern (1945–2025)");
    expect(eraTitle("medieval")).toBe("Medieval");
  });
});
