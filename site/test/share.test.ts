import { describe, expect, test } from "vitest";
import { daySummary } from "../src/game/day";
import { dayShareText, forShareSheet, scoreBand, shareText, statsShareText } from "../src/game/share";
import { shareDataFor } from "../src/lib/share";

// The plan's four cases (Task 9), as exact strings, with the score-band emoji of Task 10b on the third line. The plan's
// own example pairs 4 years off with 84, from an older curve; shareText takes the score it is given, so the inputs
// here are explicit and need not match today's curve.

const url = "https://globeyear.example";

test("a daily, 4 years off, 84: the plan's example, with the band of 75 to 89", () => {
  expect(shareText({ number: 12, distance: 4, score: 84 }, url)).toBe(
    "Globeyear Modern #12\nOff by 4 years\n🟩🟩🟩🟩🟩🟩🟩🟩⬜⬜ 84/100 🎯\nhttps://globeyear.example",
  );
});

test("distance 0 reads Exact, with all ten squares and the crown of 100", () => {
  expect(shareText({ number: 3, distance: 0, score: 100 }, url)).toBe(
    "Globeyear Modern #3\nExact\n🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩 100/100 👑\nhttps://globeyear.example",
  );
});

test("distance 1 reads Off by 1 year, with the cup of 90 to 99", () => {
  expect(shareText({ number: 40, distance: 1, score: 98 }, url)).toBe(
    "Globeyear Modern #40\nOff by 1 year\n🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩 98/100 🏆\nhttps://globeyear.example",
  );
});

test("a random round's first line is Globeyear Modern, random year; below 75 the line ends at the score", () => {
  expect(shareText({ number: null, distance: 21, score: 59 }, url)).toBe(
    "Globeyear Modern, random year\nOff by 21 years\n🟩🟩🟩🟩🟩🟩⬜⬜⬜⬜ 59/100\nhttps://globeyear.example",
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
    expect(third(100)[2]).toBe("🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩 100/100 👑");
    expect(third(90)[2]).toBe("🟩🟩🟩🟩🟩🟩🟩🟩🟩⬜ 90/100 🏆");
    expect(third(75)[2]).toBe("🟩🟩🟩🟩🟩🟩🟩🟩⬜⬜ 75/100 🎯");
    expect(third(74)[2]).toBe("🟩🟩🟩🟩🟩🟩🟩⬜⬜⬜ 74/100");
    for (const score of [100, 90, 75, 74]) {
      const lines = third(score);
      expect(lines).toHaveLength(4);
      expect([lines[0], lines[1], lines[3]]).toEqual(["Globeyear Modern #7", "Off by 2 years", url]);
    }
  });
});

describe("statsShareText", () => {
  test("the example: a streak with its fire, the best streak, games played and the average", () => {
    expect(statsShareText({ current: 5, best: 12, played: 30, average: 78 }, url)).toBe(
      "Globeyear Modern stats\nStreak 5 🔥 (best 12)\nPlayed 30 · average 78\nhttps://globeyear.example",
    );
  });

  test("no streak has no fire", () => {
    expect(statsShareText({ current: 0, best: 3, played: 4, average: 61 }, url)).toBe(
      "Globeyear Modern stats\nStreak 0 (best 3)\nPlayed 4 · average 61\nhttps://globeyear.example",
    );
  });

  test("nothing played has no average", () => {
    expect(statsShareText({ current: 0, best: 0, played: 0, average: null }, url)).toBe(
      "Globeyear Modern stats\nStreak 0 (best 0)\nPlayed 0\nhttps://globeyear.example",
    );
  });
});

// Each era is named in its share texts (Peter, 3 December 2026): the modern one as "Modern", an older one with its
// years as the page writes them, "Medieval (500–1491)". The page passes the era's range and its own address.
describe("an older era", () => {
  const eraUrl = "https://globeyear.example/era/medieval";
  const medieval = { min: 500, max: 1491 };

  test("a daily names its era and its years before the number", () => {
    expect(shareText({ number: 12, distance: 4, score: 84, era: "medieval", range: medieval }, eraUrl)).toBe(
      "Globeyear Medieval (500–1491) #12\nOff by 4 years\n🟩🟩🟩🟩🟩🟩🟩🟩⬜⬜ 84/100 🎯\nhttps://globeyear.example/era/medieval",
    );
  });

  test("a random round names its era too, BC and AD as the page writes them", () => {
    expect(shareText({ number: null, distance: 0, score: 100, era: "classical-ancient", range: { min: -1000, max: 499 } }, url).split("\n")[0]).toBe(
      "Globeyear Ancient (1000 BC–AD 499), random year",
    );
  });

  test("the modern era is Modern, with no years, whether it is named or not", () => {
    expect(shareText({ number: 12, distance: 4, score: 84, era: "modern", range: { min: 1945, max: 2025 } }, url)).toBe(shareText({ number: 12, distance: 4, score: 84 }, url));
    expect(statsShareText({ current: 1, best: 1, played: 1, average: 50, era: "modern" }, url).split("\n")[0]).toBe("Globeyear Modern stats");
  });

  test("the stats name the era and its years", () => {
    expect(statsShareText({ current: 2, best: 3, played: 4, average: 61, era: "early-modern", range: { min: 1492, max: 1879 } }, url)).toBe(
      "Globeyear Early modern (1492–1879) stats\nStreak 2 🔥 (best 3)\nPlayed 4 · average 61\nhttps://globeyear.example",
    );
  });
});

test("a filled square is green, an empty one white (Peter, 4 December 2026)", () => {
  expect(shareText({ number: 1, distance: 30, score: 50 }, url).split("\n")[2]).toBe("🟩🟩🟩🟩🟩⬜⬜⬜⬜⬜ 50/100");
  expect(shareText({ number: 1, distance: 30, score: 50 }, url)).not.toContain("🟫");
});

// The share sheet takes the address as its own url, apart from the text (Peter, 4 December 2026: "it doesnt incoude
// the link"), so the address is never only a line of plain text, and never there twice.
describe("forShareSheet", () => {
  test("a result: the address on the last line becomes the url, and the text ends at the squares", () => {
    expect(forShareSheet(shareText({ number: 12, distance: 4, score: 84 }, url))).toEqual({
      text: "Globeyear Modern #12\nOff by 4 years\n🟩🟩🟩🟩🟩🟩🟩🟩⬜⬜ 84/100 🎯",
      url: "https://globeyear.example",
    });
  });

  test("the stats, and an older era's own address with its path", () => {
    expect(forShareSheet(statsShareText({ current: 5, best: 12, played: 30, average: 78 }, url))).toEqual({
      text: "Globeyear Modern stats\nStreak 5 🔥 (best 12)\nPlayed 30 · average 78",
      url: "https://globeyear.example",
    });
    const eraUrl = "https://globeyear.example/era/medieval";
    const shared = forShareSheet(shareText({ number: 3, distance: 0, score: 100, era: "medieval", range: { min: 500, max: 1491 } }, eraUrl));
    expect(shared.url).toBe(eraUrl);
    expect(shared.text).not.toContain("https://");
  });

  test("a local address works too, as in the browser tests", () => {
    expect(forShareSheet("Globeyear Modern stats\nStreak 0 (best 0)\nPlayed 0\nhttp://localhost:3000").url).toBe("http://localhost:3000");
  });

  test("a text whose last line is no web address is shared as it is, with no url", () => {
    expect(forShareSheet("Globeyear Modern #1\nExact")).toEqual({ text: "Globeyear Modern #1\nExact" });
    expect(forShareSheet("one line\nnot a url")).toEqual({ text: "one line\nnot a url" });
    expect(forShareSheet("a\nmailto:someone@example.com")).toEqual({ text: "a\nmailto:someone@example.com" });
  });
});

// The five-map day's text (docs/five-map-daily.md, section 5): after the fifth map only, one row per map with its
// squares, score and band, then the day's average, then the address. Never a year, a span, a clue or "off by": five of
// those would give too much away.
describe("dayShareText", () => {
  const plan = [84, 61, 100, 33, 92];

  test("the plan's example, exactly", () => {
    expect(dayShareText({ number: 12, ...daySummary(plan) }, url)).toBe(
      [
        "Globeyear Modern #12",
        "🟩🟩🟩🟩🟩🟩🟩🟩⬜⬜ 84 🎯",
        "🟩🟩🟩🟩🟩🟩⬜⬜⬜⬜ 61",
        "🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩 100 👑",
        "🟩🟩🟩⬜⬜⬜⬜⬜⬜⬜ 33",
        "🟩🟩🟩🟩🟩🟩🟩🟩🟩⬜ 92 🏆",
        "Total 370/500 · Average 74/100",
        "https://globeyear.example",
      ].join("\n"),
    );
  });

  // Each player plays the day's five maps in an order of their own ("Order per player"): the rows go in the day's
  // common order, so row 3 is the same map in every friend's text; the total and the average do not change.
  test("rows in the day's common order, from the player's own: the same text for two orders of the same day", () => {
    // the day's maps in common order scored 84, 61, 100, 33, 92; one player met them in the order 3, 1, 5, 2, 4 of the
    // day, another in the order 2, 5, 4, 1, 3
    const one = { scores: [100, 84, 92, 61, 33], common: [2, 4, 1, 5, 3] };
    const two = { scores: [61, 92, 33, 84, 100], common: [4, 1, 5, 3, 2] };
    const expected = dayShareText({ number: 12, ...daySummary(plan) }, url);
    expect(dayShareText({ number: 12, ...daySummary(one.scores), common: one.common }, url)).toBe(expected);
    expect(dayShareText({ number: 12, ...daySummary(two.scores), common: two.common }, url)).toBe(expected);
    // played in the common order, the order is the identity
    expect(dayShareText({ number: 12, ...daySummary(plan), common: [1, 2, 3, 4, 5] }, url)).toBe(expected);
  });

  test("without an order of the maps, the rows stay in the player's order", () => {
    const own = dayShareText({ number: 12, ...daySummary(plan) }, url);
    for (const common of [null, undefined, [1, 2, 3], [1, 1, 2, 3, 4], [0, 1, 2, 3, 4], [2, 3, 4, 5, 6]]) {
      expect(dayShareText({ number: 12, ...daySummary(plan), common }, url), JSON.stringify(common)).toBe(own);
    }
  });

  test("an older era names its era and years, and its own address", () => {
    const eraUrl = "https://globeyear.example/era/medieval";
    const text = dayShareText({ number: 3, ...daySummary([0, 10, 20, 30, 40]), era: "medieval", range: { min: 500, max: 1491 } }, eraUrl);
    expect(text.split("\n")[0]).toBe("Globeyear Medieval (500–1491) #3");
    expect(text.split("\n")[1]).toBe("⬜⬜⬜⬜⬜⬜⬜⬜⬜⬜ 0");
    expect(text.split("\n").at(-2)).toBe("Total 100/500 · Average 20/100");
    expect(text.split("\n").at(-1)).toBe(eraUrl);
  });

  test("no year, span, clue or how far off, for any scores", () => {
    for (const scores of [plan, [100, 100, 100, 100, 100], [0, 0, 0, 0, 0], [98, 93, 88, 78, 59]]) {
      const text = dayShareText({ number: 40, ...daySummary(scores) }, url);
      const body = forShareSheet(text).text;
      expect(body).not.toMatch(/[0-9]{4}/);
      expect(body).not.toMatch(/off by|exact|span|clue|\byears?\b/i);
      expect(body.split("\n")).toHaveLength(7);
    }
  });

  test("the share sheet gets the address as its url off an iPhone, and the whole text on one", () => {
    const text = dayShareText({ number: 12, ...daySummary(plan) }, url);
    const mac = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 0 };
    const iphone = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", platform: "iPhone", maxTouchPoints: 5 };
    expect(shareDataFor(text, mac)).toEqual({ text: text.split("\n").slice(0, -1).join("\n"), url });
    expect(shareDataFor(text, iphone)).toEqual({ text });
  });
});

describe("statsShareText on five-map days", () => {
  test("Played counts days", () => {
    expect(statsShareText({ current: 3, best: 3, played: 30, average: 74, days: true }, url)).toBe(
      "Globeyear Modern stats\nStreak 3 🔥 (best 3)\nPlayed 30 days · average 74\nhttps://globeyear.example",
    );
    expect(statsShareText({ current: 0, best: 0, played: 1, average: 50, days: true }, url).split("\n")[2]).toBe("Played 1 day · average 50");
  });
});
