import { describe, expect, test } from "vitest";
import { DAY_MAPS, daySummary, fiveMapDailies, mapOf, nextMapLabel } from "../src/game/day";
import { dayScore } from "../src/game/score";
import { DAY_MAPS as SERVER_DAY_MAPS } from "../src/server/day-schedule";

describe("daySummary", () => {
  test("the plan's day: five scores, their total out of 500 and their average, rounded", () => {
    // 84 + 61 + 100 + 33 + 92 = 370, over 5 is 74
    expect(daySummary([84, 61, 100, 33, 92])).toEqual({ scores: [84, 61, 100, 33, 92], total: 370, outOf: 500, average: 74 });
  });

  test("the total is the plain sum of the stored scores, never rounded", () => {
    expect(daySummary([70, 70, 75, 75, 73]).total).toBe(363);
    expect(daySummary([1, 2, 3, 4, 5]).total).toBe(15);
  });

  test("the average is rounded to a whole number, as the server's day score is", () => {
    // 363 / 5 = 72.6 rounds to 73; 362 / 5 = 72.4 to 72
    expect(daySummary([70, 70, 75, 75, 73]).average).toBe(73);
    expect(daySummary([70, 70, 75, 75, 72]).average).toBe(72);
    for (const scores of [[0, 0, 0, 0, 1], [100, 100, 100, 100, 99], [1, 2, 3, 4, 5], [50, 51, 50, 51, 50]]) {
      expect(daySummary(scores).average).toBe(dayScore(scores));
    }
  });

  test("all 100s make 500 and average 100, all 0s make 0", () => {
    expect(daySummary([100, 100, 100, 100, 100])).toMatchObject({ total: 500, outOf: 500, average: 100 });
    expect(daySummary([0, 0, 0, 0, 0])).toMatchObject({ total: 0, outOf: 500, average: 0 });
  });

  test("a one-map day's total and average are its one score, out of 100", () => {
    expect(daySummary([86])).toEqual({ scores: [86], total: 86, outOf: 100, average: 86 });
  });

  test("no scores is refused, as dayScore refuses it", () => {
    expect(() => daySummary([])).toThrow();
  });
});

describe("the day's labels", () => {
  test("the era line's progress reads Map k of 5", () => {
    expect([1, 2, 3, 4, 5].map(mapOf)).toEqual(["Map 1 of 5", "Map 2 of 5", "Map 3 of 5", "Map 4 of 5", "Map 5 of 5"]);
  });

  test("the reveal's main button after maps 1 to 4 names the next map", () => {
    expect([1, 2, 3, 4].map(nextMapLabel)).toEqual(["Next map (2 of 5)", "Next map (3 of 5)", "Next map (4 of 5)", "Next map (5 of 5)"]);
  });

  test("a day is the server's five maps", () => {
    expect(DAY_MAPS).toBe(SERVER_DAY_MAPS);
  });
});

describe("fiveMapDailies: which streak rule the Stats sheet gives", () => {
  const one = { maps: 1 as const };
  const five = { maps: 5 as const };

  test("on a five-map day's page, the five-map rule", () => {
    expect(fiveMapDailies(true, [])).toBe(true);
    expect(fiveMapDailies(true, [one])).toBe(true);
  });

  test("on a random round, the five-map rule once the player has finished a five-map day", () => {
    expect(fiveMapDailies(false, [one, five])).toBe(true);
    expect(fiveMapDailies(false, [five])).toBe(true);
  });

  test("with only one-map days, or none, the one-map rule, as before the switch", () => {
    expect(fiveMapDailies(false, [])).toBe(false);
    expect(fiveMapDailies(false, [one, one])).toBe(false);
  });
});
