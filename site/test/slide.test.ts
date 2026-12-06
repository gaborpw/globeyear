import { describe, expect, test } from "vitest";
import { distance } from "../src/game/score";
import { SLIDE_MS, SPOT_ON, countAt, easeOut, endLabels, slideAt, slideGeometry, slideText, yearsLabel } from "../src/game/slide";

// The reveal's line (Peter, 5 December 2026, "Animated slide"): the era's years from end to end, the answer span as a
// band on it, and a dot that slides from the guess to the band's nearest edge. Each year is a point on the line, so the
// dot moves the same length for each year off.

const MODERN = { min: 1945, max: 2025 };
const ANCIENT = { min: -1000, max: 499 };
const span = (startYear: number, endYear: number) => ({ startYear, endYear });

describe("slideGeometry", () => {
  test("a guess before the span slides right to the band's left edge, the span's first year", () => {
    const g = slideGeometry(MODERN, span(1968, 1969), 1961);
    // 1945 to 2025 is 80 years from end to end
    expect(g.start).toBeCloseTo(23 / 80);
    expect(g.end).toBeCloseTo(24 / 80);
    expect(g.from).toBeCloseTo(16 / 80);
    expect(g.to).toBe(g.start);
    expect(g.dir).toBe(1);
    expect(g.inside).toBe(false);
    // one year's length for each year off
    expect((g.to - g.from) * 80).toBeCloseTo(distance(1961, span(1968, 1969)));
  });

  test("a guess after the span slides left to the band's right edge, the span's last year", () => {
    const g = slideGeometry(MODERN, span(1968, 1969), 1980);
    expect(g.from).toBeCloseTo(35 / 80);
    expect(g.to).toBe(g.end);
    expect(g.dir).toBe(-1);
    expect((g.from - g.to) * 80).toBeCloseTo(distance(1980, span(1968, 1969)));
  });

  test("a guess inside the span sits on the band and does not move", () => {
    for (const guess of [1985, 1990, 1995]) {
      const g = slideGeometry(MODERN, span(1985, 1995), guess);
      expect(g.inside).toBe(true);
      expect(g.dir).toBe(0);
      expect(g.to).toBe(g.from);
      expect(g.from).toBeGreaterThanOrEqual(g.start);
      expect(g.from).toBeLessThanOrEqual(g.end);
    }
    // on a one-year span the guess, the band's edges and the dot are one point
    const one = slideGeometry(MODERN, span(1990, 1990), 1990);
    expect(one).toMatchObject({ inside: true, dir: 0 });
    expect(one.start).toBe(one.end);
    expect(one.from).toBe(one.start);
  });

  test("the era's first and last years sit at the very ends of the line", () => {
    const first = slideGeometry(MODERN, span(1945, 1946), 2025);
    expect(first.start).toBe(0);
    expect(first.from).toBe(1);
    const last = slideGeometry(MODERN, span(2020, 2025), 1945);
    expect(last.end).toBe(1);
    expect(last.from).toBe(0);
    expect(last.to).toBeCloseTo(75 / 80);
  });

  test("anything past the era's ends is held at the ends, never off the line", () => {
    const g = slideGeometry(MODERN, span(1930, 2040), 1900);
    expect(g.start).toBe(0);
    expect(g.end).toBe(1);
    expect(g.from).toBe(0);
    const late = slideGeometry(MODERN, span(1950, 1955), 2100);
    expect(late.from).toBe(1);
    for (const v of [late.start, late.end, late.to]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  test("in an era across 1 BC and AD 1 there is no point for year 0", () => {
    // 1000 BC to 1 BC is 1000 years, AD 1 to AD 499 is 499 more: 1498 from end to end
    const width = 1498;
    const g = slideGeometry(ANCIENT, span(-5, 3), -20);
    expect(g.start).toBeCloseTo(995 / width);
    expect(g.end).toBeCloseTo(1002 / width);
    expect(g.from).toBeCloseTo(980 / width);
    expect(g.to).toBe(g.start);
    expect((g.to - g.from) * width).toBeCloseTo(distance(-20, span(-5, 3)));
    // from AD 10 back to 1 BC is 10 years
    const after = slideGeometry(ANCIENT, span(-5, -1), 10);
    expect((after.from - after.to) * width).toBeCloseTo(distance(10, span(-5, -1)));
    expect(slideGeometry(ANCIENT, span(-1000, -990), 499).from).toBe(1);
    expect(slideGeometry(ANCIENT, span(-990, -980), -1000).from).toBe(0);
  });
});

describe("the slide over time", () => {
  test("it eases out: from 0 to 1, always on, faster at the start", () => {
    expect(easeOut(0)).toBe(0);
    expect(easeOut(1)).toBe(1);
    expect(easeOut(0.5)).toBeGreaterThan(0.5);
    let last = 0;
    for (let t = 0.05; t <= 1; t += 0.05) {
      expect(easeOut(t)).toBeGreaterThanOrEqual(last);
      last = easeOut(t);
    }
    // values past either end are held there
    expect(easeOut(-1)).toBe(0);
    expect(easeOut(2)).toBe(1);
  });

  test("it is short", () => {
    expect(SLIDE_MS).toBeGreaterThanOrEqual(600);
    expect(SLIDE_MS).toBeLessThanOrEqual(900);
  });

  test("the dot goes from the guess to the band, and the count from 0 to the years off, in whole years", () => {
    const g = slideGeometry(MODERN, span(1968, 1969), 1961);
    expect(slideAt(g, 0)).toBeCloseTo(g.from);
    expect(slideAt(g, 1)).toBeCloseTo(g.to);
    expect(slideAt(g, 0.5)).toBeGreaterThan(g.from + (g.to - g.from) / 2);
    expect(countAt(7, 0)).toBe(0);
    expect(countAt(7, 1)).toBe(7);
    for (let t = 0; t <= 1; t += 0.1) expect(Number.isInteger(countAt(7, t))).toBe(true);
  });
});

describe("the words", () => {
  test("the label counts years from 0, and a guess inside the span is spot on", () => {
    expect(yearsLabel(0)).toBe("0 years");
    expect(yearsLabel(1)).toBe("1 year");
    expect(yearsLabel(7)).toBe("7 years");
    expect(SPOT_ON).toBe("Spot on");
  });

  test("the ends are the era's years as the page writes them", () => {
    expect(endLabels(MODERN)).toEqual(["1945", "2025"]);
    expect(endLabels(ANCIENT)).toEqual(["1000 BC", "AD 499"]);
    expect(endLabels({ min: 500, max: 1491 })).toEqual(["500", "1491"]);
  });

  test("the text alternative says the guess, the answer and how far off", () => {
    expect(slideText(1961, span(1968, 1969), 7, false)).toBe("Your guess 1961, answer 1968 to 1969, 7 years off");
    expect(slideText(1967, span(1968, 1969), 1, false)).toBe("Your guess 1967, answer 1968 to 1969, 1 year off");
    expect(slideText(1990, span(1985, 1995), 0, false)).toBe("Your guess 1990, answer 1985 to 1995, spot on");
    expect(slideText(1990, span(1990, 1990), 0, false)).toBe("Your guess 1990, answer 1990, spot on");
    expect(slideText(-20, span(-5, 3), 15, true)).toBe("Your guess 20 BC, answer 5 BC to AD 3, 15 years off");
    expect(slideText(14, span(23, 29), 9, true)).toBe("Your guess AD 14, answer AD 23 to AD 29, 9 years off");
  });
});
