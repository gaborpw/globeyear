import { afterEach, expect, test, vi } from "vitest";
import { shareText } from "../src/game/share";
import { shareOrCopy } from "../src/lib/share";

// shareOrCopy with a stand-in navigator: the share sheet gets the address as its own url and the text without it; the
// clipboard, when the sheet is missing or refuses, gets the whole text, address and all.

const full = shareText({ number: 12, distance: 4, score: 84 }, "https://globeyear.example");
const body = "Globeyear Modern #12\nOff by 4 years\n🟩🟩🟩🟩🟩🟩🟩🟩⬜⬜ 84/100 🎯";

/** A navigator whose share sheet records its data and then does `then`, and whose clipboard records its text. */
function stand(then: "share" | "refuse" | "cancel" | "missing") {
  const shared: unknown[] = [];
  const copied: string[] = [];
  const share = async (data: unknown) => {
    shared.push(data);
    if (then === "refuse") throw new DOMException("refused", "NotAllowedError");
    if (then === "cancel") throw new DOMException("closed", "AbortError");
  };
  vi.stubGlobal("navigator", {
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
