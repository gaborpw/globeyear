// The button under the title that starts a random year of the page's era, there before the guess and after it, on the
// daily and on a random round (Peter, 4 December 2026: "can we have it so you can always slect a new map ? or theres a
// play again option as well"). Its words say what a tap does, as every button's do: on the daily it opens the era's
// random rounds, and the daily stays as it was, unanswered until it is guessed; on a random round it skips the map
// before a guess and plays again after one. Pure, so the words are tested on their own (test/nextRound.test.ts).

/** The button's words on a round of `kind`, before the guess (`guessed` false) or after it. */
export function nextRoundLabel(kind: "daily" | "random", guessed: boolean): string {
  if (kind === "daily") return "Play random";
  return guessed ? "Play again" : "Skip map";
}
