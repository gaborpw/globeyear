// A random set on the page (src/game/set.ts) and its share text (setShareText in src/game/share.ts):
// docs/five-map-daily.md, section 5, "Random sets", with Peter's total and average (5 December 2026).
import { describe, expect, test } from "vitest";
import { DAY_MAPS, daySummary } from "../src/game/day";
import { SEE_SET, SET_LABEL, SET_MAPS } from "../src/game/set";
import { forShareSheet, setShareText } from "../src/game/share";
import { SET_MAPS as SERVER_SET_MAPS } from "../src/server/set-pick";

const url = "https://globeyear.example/random";
const plan = [84, 61, 100, 33, 92];

describe("a random set's words and size", () => {
  test("a set is as many maps as a day, on the page and on the server", () => {
    expect(SET_MAPS).toBe(DAY_MAPS);
    expect(SERVER_SET_MAPS).toBe(SET_MAPS);
  });

  test("the words on the era line and the fifth reveal", () => {
    expect(SET_LABEL).toBe("Random set");
    expect(SEE_SET).toBe("See your set");
  });
});

// A set's text is the day's look (Peter, 10 December 2026) with "Random set" in place of the date and no streak line:
// the streak and the average are the daily's.
describe("setShareText", () => {
  // the address the set card gives: the modern era's own random page (randomPath)
  const site = "https://globeyear.com/era/modern/random";
  // a square of each colour, 🟩🟨🟧🟩🟥, adding up to 372
  const peter = [95, 84, 61, 92, 40];

  test("Peter's look, exactly", () => {
    expect(setShareText(daySummary(peter), site)).toBe(["🌍 Modern · Random set 🌍", "🟩🟨🟧🟩🟥 = 372", "", "https://globeyear.com/era/modern/random", "#globeyear"].join("\n"));
  });

  test("an All eras set marks each square with its map's era, in the set's order, and links /random", () => {
    const allUrl = "https://globeyear.com/random";
    const eras = ["medieval", "modern", "classical-ancient", "early-modern", "medieval"] as const;
    expect(setShareText({ ...daySummary(peter), era: "all", eras }, allUrl)).toBe(
      ["🌍 All eras · Random set 🌍", "🏰🟩 🏢🟨 🏺🟧 ⛵🟩 🏰🟥 = 372", "", allUrl, "#globeyear"].join("\n"),
    );
    // without one era per map, the squares go alone
    expect(setShareText({ ...daySummary(peter), era: "all", eras: eras.slice(0, 4) }, allUrl).split("\n")[1]).toBe("🟩🟨🟧🟩🟥 = 372");
  });

  test("an older era puts its name first, with no years, and links to its own random page", () => {
    const eraUrl = "https://globeyear.com/era/medieval/random";
    expect(setShareText({ ...daySummary([0, 49, 50, 75, 90]), era: "medieval" }, eraUrl)).toBe(
      ["🌍 Medieval · Random set 🌍", "🟥🟥🟧🟨🟩 = 264", "", eraUrl, "#globeyear"].join("\n"),
    );
    expect(setShareText({ ...daySummary(peter), era: "classical-ancient" }, site).split("\n")[0]).toBe("🌍 Ancient · Random set 🌍");
    expect(setShareText({ ...daySummary(peter), era: "modern" }, site)).toBe(setShareText(daySummary(peter), site));
  });

  test("no streak line, and no year, span, clue or how far off, for any scores", () => {
    for (const scores of [plan, peter, [100, 100, 100, 100, 100], [0, 0, 0, 0, 0], [98, 93, 88, 78, 59]]) {
      const text = setShareText(daySummary(scores), url);
      expect(text).not.toContain("🔥");
      expect(text).not.toMatch(/[0-9]{4}/);
      expect(text).not.toMatch(/off by|exact|span|clue|\byears?\b/i);
      expect(text.split("\n")).toHaveLength(5);
    }
  });

  test("the share sheet gets the address as its url, and the rest, #globeyear too, as its text", () => {
    expect(forShareSheet(setShareText(daySummary(peter), site))).toEqual({ text: "🌍 Modern · Random set 🌍\n🟩🟨🟧🟩🟥 = 372\n\n#globeyear", url: site });
  });
});
