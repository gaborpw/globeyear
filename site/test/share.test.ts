import { describe, expect, test } from "vitest";
import { daySummary } from "../src/game/day";
import { ERA_MARKS, dayShareText, forShareSheet, scoreBand, scoreSquare, shareDate, shareText, statsShareText } from "../src/game/share";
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

  test("an address with lines after it (the five-map texts' #globeyear): the address goes, the lines after it stay", () => {
    expect(forShareSheet("a\n\nhttps://globeyear.example\n#globeyear")).toEqual({ text: "a\n\n#globeyear", url });
    // the last address is the one taken, should a text hold two
    expect(forShareSheet("https://one.example\nb\nhttps://two.example\n#globeyear")).toEqual({ text: "https://one.example\nb\n#globeyear", url: "https://two.example" });
  });

  test("a text with no web address on a line of its own is shared as it is, with no url", () => {
    expect(forShareSheet("Globeyear Modern #1\nExact")).toEqual({ text: "Globeyear Modern #1\nExact" });
    expect(forShareSheet("one line\nnot a url")).toEqual({ text: "one line\nnot a url" });
    expect(forShareSheet("a\nmailto:someone@example.com")).toEqual({ text: "a\nmailto:someone@example.com" });
    expect(forShareSheet("a\nsee https://globeyear.example\n#globeyear")).toEqual({ text: "a\nsee https://globeyear.example\n#globeyear" });
    // an address alone, with nothing else to send, stays the text
    expect(forShareSheet("https://globeyear.example")).toEqual({ text: "https://globeyear.example" });
  });
});

// The five-map day's text (docs/five-map-daily.md, section 5), as Peter picked it (10 December 2026): the day's date
// between two globes, the daily's streak and average, a coloured square per map and the day's total, then a blank
// line, the address and #globeyear. Never a year, a span, a clue or "off by": five of those would give too much away.
describe("dayShareText", () => {
  const site = "https://globeyear.com";
  // a square of each colour, in Peter's order: 🟩🟨🟧🟩🟥, adding up to 372
  const peter = [95, 84, 61, 92, 40];
  const daily = { streak: 5, average: 78 };

  test("Peter's example, exactly", () => {
    // the address the day card gives: the modern daily's own page (dailyPath)
    expect(dayShareText({ ...daySummary(peter), date: "2026-12-10", daily }, `${site}/era/modern`)).toBe(
      ["🌍 Modern · Dec 10, 2026 🌍", "🔥 5 | Avg. Score: 78", "🟩🟨🟧🟩🟥 = 372", "", "https://globeyear.com/era/modern", "#globeyear"].join("\n"),
    );
  });

  test("an older era puts its name before the date, with no years, and links to its own daily", () => {
    const eraUrl = "https://globeyear.com/era/medieval";
    expect(dayShareText({ ...daySummary(peter), date: "2026-12-10", era: "medieval", daily }, eraUrl)).toBe(
      ["🌍 Medieval · Dec 10, 2026 🌍", "🔥 5 | Avg. Score: 78", "🟩🟨🟧🟩🟥 = 372", "", "https://globeyear.com/era/medieval", "#globeyear"].join("\n"),
    );
    const first = (era: "classical-ancient" | "early-modern" | "modern") => dayShareText({ ...daySummary(peter), date: "2026-12-10", era, daily }, site).split("\n")[0];
    expect(first("classical-ancient")).toBe("🌍 Ancient · Dec 10, 2026 🌍");
    expect(first("early-modern")).toBe("🌍 Early modern · Dec 10, 2026 🌍");
    // every daily names itself, the modern one too (docs/all-eras-daily.md, section 5), whether it is passed or not
    expect(first("modern")).toBe("🌍 Modern · Dec 10, 2026 🌍");
  });

  test("the streak and the average are the ones given (the Stats sheet's), as whole numbers", () => {
    const line = (d: { streak: number; average: number }) => dayShareText({ ...daySummary(peter), date: "2026-12-10", daily: d }, site).split("\n")[1];
    expect(line({ streak: 1, average: 74 })).toBe("🔥 1 | Avg. Score: 74");
    expect(line({ streak: 120, average: 100 })).toBe("🔥 120 | Avg. Score: 100");
    expect(line({ streak: 0, average: 0 })).toBe("🔥 0 | Avg. Score: 0");
    expect(line({ streak: 3, average: 77.5 })).toBe("🔥 3 | Avg. Score: 78");
  });

  test("without the stats (still loading, or failed), the streak line is left out and the rest is as it would be", () => {
    for (const missing of [null, undefined]) {
      expect(dayShareText({ ...daySummary(peter), date: "2026-12-10", daily: missing }, `${site}/era/modern`)).toBe(
        ["🌍 Modern · Dec 10, 2026 🌍", "🟩🟨🟧🟩🟥 = 372", "", "https://globeyear.com/era/modern", "#globeyear"].join("\n"),
      );
    }
  });

  test("each colour band's edges: 🟩 90 to 100, 🟨 75 to 89, 🟧 50 to 74, 🟥 under 50", () => {
    expect([0, 49, 50, 74, 75, 89, 90, 100].map((score) => [score, scoreSquare(score)])).toEqual([
      [0, "🟥"],
      [49, "🟥"],
      [50, "🟧"],
      [74, "🟧"],
      [75, "🟨"],
      [89, "🟨"],
      [90, "🟩"],
      [100, "🟩"],
    ]);
    const squaresLine = (scores: number[]) => dayShareText({ ...daySummary(scores), date: "2026-12-10", daily }, site).split("\n")[2];
    expect(squaresLine([49, 50, 74, 75, 89])).toBe("🟥🟧🟧🟨🟨 = 337");
    expect(squaresLine([90, 100, 0, 100, 90])).toBe("🟩🟩🟥🟩🟩 = 380");
    expect(squaresLine([100, 100, 100, 100, 100])).toBe("🟩🟩🟩🟩🟩 = 500");
    expect(squaresLine([0, 0, 0, 0, 0])).toBe("🟥🟥🟥🟥🟥 = 0");
  });

  test("the date is the day's own, the month in its English short name", () => {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    for (let m = 1; m <= 12; m++) expect(shareDate(`2027-${String(m).padStart(2, "0")}-01`)).toBe(`${months[m - 1]} 1, 2027`);
    expect(shareDate("2026-12-10")).toBe("Dec 10, 2026");
    expect(shareDate("2026-12-09")).toBe("Dec 9, 2026");
    expect(shareDate("2028-02-29")).toBe("Feb 29, 2028");
    for (const bad of ["2027-02-29", "2026-13-01", "10 December 2026", ""]) expect(() => shareDate(bad), bad).toThrow();
  });

  // Each player plays the day's five maps in an order of their own ("Order per player"): the squares go in the day's
  // common order, so the third square is the same map in every friend's text; the total does not change.
  test("squares in the day's common order, from the player's own: the same text for two orders of the same day", () => {
    // the day's maps in common order scored 95, 84, 61, 92, 40; one player met them in the order 3, 1, 5, 2, 4 of the
    // day, another in the order 2, 5, 4, 1, 3
    const one = { scores: [61, 95, 40, 84, 92], common: [2, 4, 1, 5, 3] };
    const two = { scores: [84, 40, 92, 95, 61], common: [4, 1, 5, 3, 2] };
    const expected = dayShareText({ ...daySummary(peter), date: "2026-12-10", daily }, site);
    expect(expected.split("\n")[2]).toBe("🟩🟨🟧🟩🟥 = 372");
    expect(dayShareText({ ...daySummary(one.scores), common: one.common, date: "2026-12-10", daily }, site)).toBe(expected);
    expect(dayShareText({ ...daySummary(two.scores), common: two.common, date: "2026-12-10", daily }, site)).toBe(expected);
    // played in the common order, the order is the identity
    expect(dayShareText({ ...daySummary(peter), common: [1, 2, 3, 4, 5], date: "2026-12-10", daily }, site)).toBe(expected);
  });

  test("without an order of the maps, the squares stay in the player's order", () => {
    const own = dayShareText({ ...daySummary(peter), date: "2026-12-10", daily }, site);
    for (const common of [null, undefined, [1, 2, 3], [1, 1, 2, 3, 4], [0, 1, 2, 3, 4], [2, 3, 4, 5, 6]]) {
      expect(dayShareText({ ...daySummary(peter), common, date: "2026-12-10", daily }, site), JSON.stringify(common)).toBe(own);
    }
  });

  test("no year, span, clue or how far off, for any scores: the only four-digit number is the date's year", () => {
    for (const scores of [peter, [100, 100, 100, 100, 100], [0, 0, 0, 0, 0], [98, 93, 88, 78, 59]]) {
      const text = dayShareText({ ...daySummary(scores), date: "2026-12-10", daily }, url);
      const [date, ...rest] = forShareSheet(text).text.split("\n");
      expect(date).toBe("🌍 Modern · Dec 10, 2026 🌍");
      expect(rest.join("\n")).not.toMatch(/[0-9]{4}/);
      expect(text).not.toMatch(/off by|exact|span|clue|\byears?\b/i);
      expect(text.split("\n")).toHaveLength(6);
    }
  });

  test("the share sheet: the address as its url and the rest, #globeyear too, as its text; on an iPhone the whole text", () => {
    const text = dayShareText({ ...daySummary(peter), date: "2026-12-10", daily }, site);
    const mac = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 0 };
    const iphone = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", platform: "iPhone", maxTouchPoints: 5 };
    const sheet = { text: ["🌍 Modern · Dec 10, 2026 🌍", "🔥 5 | Avg. Score: 78", "🟩🟨🟧🟩🟥 = 372", "", "#globeyear"].join("\n"), url: site };
    expect(forShareSheet(text)).toEqual(sheet);
    expect(shareDataFor(text, mac)).toEqual(sheet);
    expect(shareDataFor(text, iphone)).toEqual({ text });
    // an older era's own address is found the same way
    const eraUrl = "https://globeyear.com/era/medieval";
    expect(forShareSheet(dayShareText({ ...daySummary(peter), date: "2026-12-10", era: "medieval", daily }, eraUrl)).url).toBe(eraUrl);
  });
});

// The All eras daily's text (docs/all-eras-daily.md, section 6): Peter's look with "All eras" before the date, each
// map's era mark before its square, the pairs in the day's common order, and the home page's address.
describe("dayShareText on the All eras daily", () => {
  const site = "https://globeyear.com";
  const peter = [95, 84, 61, 92, 40];
  const eras = ["classical-ancient", "medieval", "medieval", "early-modern", "modern"] as const;
  const daily = { streak: 5, average: 78 };

  test("the design's example, exactly", () => {
    expect(dayShareText({ ...daySummary(peter), date: "2026-12-10", era: "all", eras, daily }, site)).toBe(
      ["🌍 All eras · Dec 10, 2026 🌍", "🔥 5 | Avg. Score: 78", "🏺🟩 🏰🟨 🏰🟧 ⛵🟩 🏢🟥 = 372", "", "https://globeyear.com", "#globeyear"].join("\n"),
    );
  });

  test("each mark goes with its own map's square, in the day's common order", () => {
    // `common` is the player's map numbers in the day's own order: the day's round 1 was their map 2, round 2 their map 4
    const common = [2, 4, 1, 5, 3];
    const line = dayShareText({ ...daySummary(peter), date: "2026-12-10", era: "all", eras, common, daily }, site).split("\n")[2];
    expect(line).toBe("🏰🟨 ⛵🟩 🏺🟩 🏢🟥 🏰🟧 = 372");
  });

  test("the marks are four emoji that show as emoji by default, one per era", () => {
    expect(Object.keys(ERA_MARKS).sort()).toEqual(["classical-ancient", "early-modern", "medieval", "modern"]);
    expect(new Set(Object.values(ERA_MARKS)).size).toBe(4);
    for (const mark of Object.values(ERA_MARKS)) expect(mark, mark).toMatch(/^\p{Emoji_Presentation}$/u);
  });

  test("without each map's era (or a wrong count of them), the squares go alone, as on any day", () => {
    for (const bad of [null, undefined, eras.slice(0, 4)]) {
      expect(dayShareText({ ...daySummary(peter), date: "2026-12-10", era: "all", eras: bad, daily }, site).split("\n")[2]).toBe("🟩🟨🟧🟩🟥 = 372");
    }
  });

  test("the stats' text names the All eras daily and links the home page", () => {
    expect(statsShareText({ current: 2, best: 4, played: 6, average: 71, era: "all", days: true }, site)).toBe(
      ["Globeyear All eras stats", "Streak 2 🔥 (best 4)", "Played 6 days · average 71", site].join("\n"),
    );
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
