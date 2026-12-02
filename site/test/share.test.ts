import { expect, test } from "vitest";
import { shareText } from "../src/game/share";

// The plan's four cases (Task 9), as exact strings. The plan's own example pairs 4 years off with 84, from an older
// curve; shareText takes the score it is given, so the inputs here are explicit and need not match today's curve.

const url = "https://globeyear.example";

test("a daily, 4 years off, 84: the plan's example", () => {
  expect(shareText({ number: 12, distance: 4, score: 84 }, url)).toBe(
    "Globeyear #12\nOff by 4 years\n🟫🟫🟫🟫🟫🟫🟫🟫⬜⬜ 84/100\nhttps://globeyear.example",
  );
});

test("distance 0 reads Exact, with all ten squares", () => {
  expect(shareText({ number: 3, distance: 0, score: 100 }, url)).toBe(
    "Globeyear #3\nExact\n🟫🟫🟫🟫🟫🟫🟫🟫🟫🟫 100/100\nhttps://globeyear.example",
  );
});

test("distance 1 reads Off by 1 year", () => {
  expect(shareText({ number: 40, distance: 1, score: 98 }, url)).toBe(
    "Globeyear #40\nOff by 1 year\n🟫🟫🟫🟫🟫🟫🟫🟫🟫🟫 98/100\nhttps://globeyear.example",
  );
});

test("a random round's first line is Globeyear, random year", () => {
  expect(shareText({ number: null, distance: 21, score: 59 }, url)).toBe(
    "Globeyear, random year\nOff by 21 years\n🟫🟫🟫🟫🟫🟫⬜⬜⬜⬜ 59/100\nhttps://globeyear.example",
  );
});

test("a score of 0 is ten empty squares, and the text holds no year", () => {
  const text = shareText({ number: 5, distance: 80, score: 0 }, url);
  expect(text.split("\n")[2]).toBe("⬜⬜⬜⬜⬜⬜⬜⬜⬜⬜ 0/100");
  expect(text).not.toMatch(/(19|20)[0-9]{2}/);
});
