// A random set on the page (src/game/set.ts) and its share text (setShareText in src/game/share.ts):
// docs/five-map-daily.md, section 5, "Random sets", with Peter's total and average (5 December 2026).
import { describe, expect, test } from "vitest";
import { DAY_MAPS } from "../src/game/day";
import { SEE_SET, SET_LABEL, SET_MAPS, setSummary } from "../src/game/set";
import { forShareSheet, setShareText } from "../src/game/share";
import { SET_MAPS as SERVER_SET_MAPS } from "../src/server/set-pick";

const url = "https://globeyear.example/random";
const plan = [84, 61, 100, 33, 92];

describe("setSummary", () => {
  test("five scores in order, their total out of 500 and their average, rounded", () => {
    expect(setSummary(plan)).toEqual({ scores: plan, total: 370, average: 74 });
    expect(setSummary([100, 100, 100, 100, 100])).toEqual({ scores: [100, 100, 100, 100, 100], total: 500, average: 100 });
    // 0.5 rounds up, as the day's score does
    expect(setSummary([1, 1, 1, 0, 0]).average).toBe(1);
    expect(setSummary([0, 0, 0, 0, 2]).average).toBe(0);
  });

  test("a set is as many maps as a day, on the page and on the server", () => {
    expect(SET_MAPS).toBe(DAY_MAPS);
    expect(SERVER_SET_MAPS).toBe(SET_MAPS);
  });

  test("no scores throws, as a day's score does", () => {
    expect(() => setSummary([])).toThrow();
  });

  test("the words on the era line and the fifth reveal", () => {
    expect(SET_LABEL).toBe("Random set");
    expect(SEE_SET).toBe("See your set");
  });
});

describe("setShareText", () => {
  test("the plan's example, with Peter's total and average in place of the average alone", () => {
    expect(setShareText({ scores: plan, total: 370, average: 74 }, url)).toBe(
      [
        "Globeyear Modern, random set",
        "🟩🟩🟩🟩🟩🟩🟩🟩⬜⬜ 84 🎯",
        "🟩🟩🟩🟩🟩🟩⬜⬜⬜⬜ 61",
        "🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩 100 👑",
        "🟩🟩🟩⬜⬜⬜⬜⬜⬜⬜ 33",
        "🟩🟩🟩🟩🟩🟩🟩🟩🟩⬜ 92 🏆",
        "Total 370/500 · Average 74/100",
        "https://globeyear.example/random",
      ].join("\n"),
    );
  });

  test("an older era names itself with its years and links to its own random page", () => {
    const eraUrl = "https://globeyear.example/era/medieval/random";
    const text = setShareText({ scores: [0, 10, 20, 30, 40], total: 100, average: 20, era: "medieval", range: { min: 500, max: 1491 } }, eraUrl);
    expect(text.split("\n")[0]).toBe("Globeyear Medieval (500–1491), random set");
    expect(text.split("\n")[1]).toBe("⬜⬜⬜⬜⬜⬜⬜⬜⬜⬜ 0");
    expect(text.split("\n").at(-1)).toBe(eraUrl);
  });

  test("no year, span, clue or how far off, for any scores", () => {
    for (const scores of [plan, [100, 100, 100, 100, 100], [0, 0, 0, 0, 0], [98, 93, 88, 78, 59]]) {
      const { total, average } = setSummary(scores);
      const body = forShareSheet(setShareText({ scores, total, average }, url)).text;
      expect(body).not.toMatch(/[0-9]{4}/);
      expect(body).not.toMatch(/off by|exact|span|clue|\byears?\b/i);
      expect(body.split("\n")).toHaveLength(7);
    }
  });

  test("the share sheet gets the address as its url, and the lines before it as its text", () => {
    const text = setShareText({ scores: plan, total: 370, average: 74 }, url);
    expect(forShareSheet(text)).toEqual({ text: text.split("\n").slice(0, -1).join("\n"), url });
  });
});
