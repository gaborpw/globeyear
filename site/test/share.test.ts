import { describe, expect, test } from "vitest";
import { scoreBand, shareText, statsShareText } from "../src/game/share";

// The plan's four cases (Task 9), as exact strings, with the score-band emoji of Task 10b on the third line. The plan's
// own example pairs 4 years off with 84, from an older curve; shareText takes the score it is given, so the inputs
// here are explicit and need not match today's curve.

const url = "https://globeyear.example";

test("a daily, 4 years off, 84: the plan's example, with the band of 75 to 89", () => {
  expect(shareText({ number: 12, distance: 4, score: 84 }, url)).toBe(
    "Globeyear #12\nOff by 4 years\n🟫🟫🟫🟫🟫🟫🟫🟫⬜⬜ 84/100 🎯\nhttps://globeyear.example",
  );
});

test("distance 0 reads Exact, with all ten squares and the crown of 100", () => {
  expect(shareText({ number: 3, distance: 0, score: 100 }, url)).toBe(
    "Globeyear #3\nExact\n🟫🟫🟫🟫🟫🟫🟫🟫🟫🟫 100/100 👑\nhttps://globeyear.example",
  );
});

test("distance 1 reads Off by 1 year, with the cup of 90 to 99", () => {
  expect(shareText({ number: 40, distance: 1, score: 98 }, url)).toBe(
    "Globeyear #40\nOff by 1 year\n🟫🟫🟫🟫🟫🟫🟫🟫🟫🟫 98/100 🏆\nhttps://globeyear.example",
  );
});

test("a random round's first line is Globeyear, random year; below 75 the line ends at the score", () => {
  expect(shareText({ number: null, distance: 21, score: 59 }, url)).toBe(
    "Globeyear, random year\nOff by 21 years\n🟫🟫🟫🟫🟫🟫⬜⬜⬜⬜ 59/100\nhttps://globeyear.example",
  );
});

test("a score of 0 is ten empty squares, and the text holds no year", () => {
  const text = shareText({ number: 5, distance: 80, score: 0 }, url);
  expect(text.split("\n")[2]).toBe("⬜⬜⬜⬜⬜⬜⬜⬜⬜⬜ 0/100");
  expect(text).not.toMatch(/(19|20)[0-9]{2}/);
});

describe("the score band", () => {
  test("100 is the crown, 90 to 99 the cup, 75 to 89 the target, below 75 nothing", () => {
    const bands = [100, 99, 90, 89, 75, 74, 50, 0].map((score) => [score, scoreBand(score)]);
    expect(bands).toEqual([
      [100, "👑"],
      [99, "🏆"],
      [90, "🏆"],
      [89, "🎯"],
      [75, "🎯"],
      [74, ""],
      [50, ""],
      [0, ""],
    ]);
  });

  test("each band's third line, exactly; every other line is unchanged", () => {
    const third = (score: number) => shareText({ number: 7, distance: 2, score }, url).split("\n");
    expect(third(100)[2]).toBe("🟫🟫🟫🟫🟫🟫🟫🟫🟫🟫 100/100 👑");
    expect(third(90)[2]).toBe("🟫🟫🟫🟫🟫🟫🟫🟫🟫⬜ 90/100 🏆");
    expect(third(75)[2]).toBe("🟫🟫🟫🟫🟫🟫🟫🟫⬜⬜ 75/100 🎯");
    expect(third(74)[2]).toBe("🟫🟫🟫🟫🟫🟫🟫⬜⬜⬜ 74/100");
    for (const score of [100, 90, 75, 74]) {
      const lines = third(score);
      expect(lines).toHaveLength(4);
      expect([lines[0], lines[1], lines[3]]).toEqual(["Globeyear #7", "Off by 2 years", url]);
    }
  });
});

describe("statsShareText", () => {
  test("the example: a streak with its fire, the best streak, games played and the average", () => {
    expect(statsShareText({ current: 5, best: 12, played: 30, average: 78 }, url)).toBe(
      "Globeyear stats\nStreak 5 🔥 (best 12)\nPlayed 30 · average 78\nhttps://globeyear.example",
    );
  });

  test("no streak has no fire", () => {
    expect(statsShareText({ current: 0, best: 3, played: 4, average: 61 }, url)).toBe(
      "Globeyear stats\nStreak 0 (best 3)\nPlayed 4 · average 61\nhttps://globeyear.example",
    );
  });

  test("nothing played has no average", () => {
    expect(statsShareText({ current: 0, best: 0, played: 0, average: null }, url)).toBe(
      "Globeyear stats\nStreak 0 (best 0)\nPlayed 0\nhttps://globeyear.example",
    );
  });
});

// An older era's share texts name the era (and link to it, as the page passes its address); the modern ones above
// stay as they were.
describe("an older era", () => {
  const eraUrl = "https://globeyear.example/era/medieval";

  test("a daily names its era before the number", () => {
    expect(shareText({ number: 12, distance: 4, score: 84, era: "medieval" }, eraUrl)).toBe(
      "Globeyear Medieval #12\nOff by 4 years\n🟫🟫🟫🟫🟫🟫🟫🟫⬜⬜ 84/100 🎯\nhttps://globeyear.example/era/medieval",
    );
  });

  test("a random round names its era too", () => {
    expect(shareText({ number: null, distance: 0, score: 100, era: "classical-ancient" }, url).split("\n")[0]).toBe("Globeyear Ancient, random year");
  });

  test("the modern era named outright reads as before", () => {
    expect(shareText({ number: 12, distance: 4, score: 84, era: "modern" }, url)).toBe(shareText({ number: 12, distance: 4, score: 84 }, url));
    expect(statsShareText({ current: 1, best: 1, played: 1, average: 50, era: "modern" }, url).split("\n")[0]).toBe("Globeyear stats");
  });

  test("the stats name the era", () => {
    expect(statsShareText({ current: 2, best: 3, played: 4, average: 61, era: "early-modern" }, url)).toBe(
      "Globeyear Early modern stats\nStreak 2 🔥 (best 3)\nPlayed 4 · average 61\nhttps://globeyear.example",
    );
  });
});
