import { describe, expect, test } from "vitest";
import { nextRoundLabel } from "../src/game/nextRound";
import { TOO_MANY } from "../src/lib/api";
import { MESSAGES } from "../src/server/errors";

describe("nextRoundLabel", () => {
  test("on the daily, before the guess and after it, the button plays random", () => {
    expect(nextRoundLabel("daily", false)).toBe("Play random");
    expect(nextRoundLabel("daily", true)).toBe("Play random");
  });

  test("on a random round it skips the map before a guess and plays again after one", () => {
    expect(nextRoundLabel("random", false)).toBe("Skip map");
    expect(nextRoundLabel("random", true)).toBe("Play again");
  });

  test("in a random set there is no skipping: a new set until the fifth map is guessed, then play again", () => {
    expect(nextRoundLabel("random", false, true)).toBe("New set");
    expect(nextRoundLabel("random", true, true)).toBe("Play again");
    // the daily's button is the same whatever the random page plays
    expect(nextRoundLabel("daily", false, true)).toBe("Play random");
    for (const guessed of [false, true]) expect(nextRoundLabel("random", guessed, true).length).toBeLessThanOrEqual(11);
  });

  test("every label starts with a verb and is short enough for the row under the title on a phone", () => {
    for (const kind of ["daily", "random"] as const) {
      for (const guessed of [false, true]) {
        const label = nextRoundLabel(kind, guessed);
        expect(["Play", "Skip"]).toContain(label.split(" ")[0]);
        expect(label.length).toBeLessThanOrEqual(11);
      }
    }
  });
});

test("a refused new puzzle shows the API's own sentence for too_many", () => {
  expect(TOO_MANY).toBe(MESSAGES.too_many);
});
