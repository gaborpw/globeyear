import { afterEach, describe, expect, test, vi } from "vitest";
import { daySummary } from "../src/game/day";
import { dayShareText, setShareText, shareText } from "../src/game/share";
import { shareDataFor, shareOrCopy } from "../src/lib/share";

// shareOrCopy with a stand-in navigator: the share sheet gets the address as its own url and the text without it (on an
// iPhone or iPad, the whole text alone); the clipboard, when the sheet is missing or refuses, gets the whole text,
// address and all.

const full = shareText({ number: 12, distance: 4, score: 84 }, "https://globeyear.example");
const body = "Globeyear Modern #12\nOff by 4 years\n🟩🟩🟩🟩🟩🟩🟩🟩⬜⬜ 84/100 🎯";

// The devices the tests stand in for, as their browsers describe themselves.
const MAC_CHROME = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36", platform: "MacIntel", maxTouchPoints: 0 };
const IPHONE = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1", platform: "iPhone", maxTouchPoints: 5 };
const IPHONE_CHROME = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.0.0 Mobile/15E148 Safari/604.1", platform: "iPhone", maxTouchPoints: 5 };
// an iPad asks for desktop sites by default, and then says it is a Mac: only its touch points tell it apart
const IPAD_AS_MAC = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15", platform: "MacIntel", maxTouchPoints: 5 };
const ANDROID = { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36", platform: "Linux armv81", maxTouchPoints: 5 };

/** A navigator whose share sheet records its data and then does `then`, and whose clipboard records its text. */
function stand(then: "share" | "refuse" | "cancel" | "missing", device: object = MAC_CHROME) {
  const shared: unknown[] = [];
  const copied: string[] = [];
  const share = async (data: unknown) => {
    shared.push(data);
    if (then === "refuse") throw new DOMException("refused", "NotAllowedError");
    if (then === "cancel") throw new DOMException("closed", "AbortError");
  };
  vi.stubGlobal("navigator", {
    ...device,
    ...(then === "missing" ? {} : { share }),
    clipboard: { writeText: async (text: string) => void copied.push(text) },
  });
  return { shared, copied };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test("the share sheet gets the text without the address, and the address as url: once, nothing copied", async () => {
  const { shared, copied } = stand("share");
  expect(await shareOrCopy(full)).toBe("shared");
  expect(shared).toEqual([{ text: body, url: "https://globeyear.example" }]);
  expect(copied).toEqual([]);
});

test("with no share sheet, the whole text is copied, address and all", async () => {
  const { copied } = stand("missing");
  expect(await shareOrCopy(full)).toBe("copied");
  expect(copied).toEqual([full]);
  expect(copied[0].split("\n").at(-1)).toBe("https://globeyear.example");
});

test("when the sheet refuses, the whole text is copied", async () => {
  const { shared, copied } = stand("refuse");
  expect(await shareOrCopy(full)).toBe("copied");
  expect(shared).toHaveLength(1);
  expect(copied).toEqual([full]);
});

test("when the sheet ends with an AbortError, nothing is copied", async () => {
  const { copied } = stand("cancel");
  expect(await shareOrCopy(full)).toBe("cancelled");
  expect(copied).toEqual([]);
});

describe("shareDataFor", () => {
  test("on a Mac, Android or anywhere else, the address is the url and not in the text", () => {
    for (const device of [MAC_CHROME, ANDROID, { userAgent: "", platform: "", maxTouchPoints: 0 }]) {
      expect(shareDataFor(full, device)).toEqual({ text: body, url: "https://globeyear.example" });
    }
  });

  test("on an iPhone or iPad, the whole text with the address in it, and no url: the sheet's Copy keeps only the text", () => {
    for (const device of [IPHONE, IPHONE_CHROME, IPAD_AS_MAC, { userAgent: "x (iPod touch; CPU OS 15_0)", platform: "iPod", maxTouchPoints: 5 }]) {
      expect(shareDataFor(full, device)).toEqual({ text: full });
    }
  });
});

test("shareOrCopy on an iPhone sends the whole text alone", async () => {
  const { shared, copied } = stand("share", IPHONE);
  expect(await shareOrCopy(full)).toBe("shared");
  expect(shared).toEqual([{ text: full }]);
  expect(copied).toEqual([]);
});

test("shareOrCopy on an iPad that says it is a Mac sends the whole text alone too", async () => {
  const { shared } = stand("share", IPAD_AS_MAC);
  await shareOrCopy(full);
  expect(shared).toEqual([{ text: full }]);
});

// The five-map texts (Peter, 10 December 2026) end with #globeyear, after the address: every way out carries both.
describe("a five-map day's and a random set's text", () => {
  const day = dayShareText({ ...daySummary([95, 84, 61, 92, 40]), date: "2026-12-10", daily: { streak: 5, average: 78 } }, "https://globeyear.example");
  const set = setShareText(daySummary([95, 84, 61, 92, 40]), "https://globeyear.example/random");

  test("the share sheet gets the address as its url and the rest as its text, #globeyear at its end", async () => {
    const { shared, copied } = stand("share", ANDROID);
    expect(await shareOrCopy(day)).toBe("shared");
    expect(await shareOrCopy(set)).toBe("shared");
    expect(shared).toEqual([
      { text: "🌍 Modern · Dec 10, 2026 🌍\n🔥 5 | Avg. Score: 78\n🟩🟨🟧🟩🟥 = 372\n\n#globeyear", url: "https://globeyear.example" },
      { text: "🌍 Modern · Random set 🌍\n🟩🟨🟧🟩🟥 = 372\n\n#globeyear", url: "https://globeyear.example/random" },
    ]);
    expect(copied).toEqual([]);
  });

  test("with no share sheet, or one that refuses, the whole text is copied: the address, then #globeyear", async () => {
    for (const then of ["missing", "refuse"] as const) {
      const { copied } = stand(then);
      expect(await shareOrCopy(day)).toBe("copied");
      expect(await shareOrCopy(set)).toBe("copied");
      expect(copied).toEqual([day, set]);
      expect(copied.map((t) => t.split("\n").slice(-3))).toEqual([
        ["", "https://globeyear.example", "#globeyear"],
        ["", "https://globeyear.example/random", "#globeyear"],
      ]);
      vi.unstubAllGlobals();
    }
  });

  test("on an iPhone or iPad the sheet gets the whole text alone, the address and #globeyear in it", async () => {
    for (const device of [IPHONE, IPAD_AS_MAC]) {
      const { shared } = stand("share", device);
      await shareOrCopy(day);
      await shareOrCopy(set);
      expect(shared).toEqual([{ text: day }, { text: set }]);
      vi.unstubAllGlobals();
    }
  });
});
