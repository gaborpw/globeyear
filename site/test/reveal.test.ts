// The reveal of a one-map daily left open past midnight: in the iPhone app (mobile/) it opens today's maps, as a
// five-map day's card does, and otherwise the player has only random play there.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Reveal } from "../src/components/Reveal";

const reveal = (onToday: (() => void) | null) =>
  renderToStaticMarkup(
    createElement(Reveal, {
      result: { guess: 1950, score: 100, distance: 0, span: { startYear: 1949, endYear: 1951 }, clues: [] },
      era: "modern",
      range: { min: 1880, max: 2025 },
      bc: false,
      number: 3,
      puzzleId: "p",
      day: "2026-12-15",
      streak: 2,
      onRandom: () => {},
      onToday,
      focus: false,
    }),
  );

test("a one-map daily that is over offers today's maps in random play's place", () => {
  expect(reveal(() => {})).toContain("Play today’s maps</button>");
  expect(reveal(() => {})).toContain("Play today’s maps to keep your 2-day streak");
  expect(reveal(() => {})).not.toContain("Play a random year");
});

test("any other daily offers random play", () => {
  expect(reveal(null)).toContain("Play a random year</button>");
  expect(reveal(null)).not.toContain("today’s maps");
});
