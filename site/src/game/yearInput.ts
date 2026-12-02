// The year a player types in the number box, checked before anything is sent (Review Focus item 3). Only plain digits
// make a year: "19.5", "1e3", "0x7b7", "+1975" and pasted words are refused here, so the Guess button explains and sends
// nothing. The server refuses the same (src/server/rounds.ts, parseGuess). A "-" in front still reads as a number, so
// "-5" is told the range rather than that it is not a year.

export type YearInput = { ok: true; year: number } | { ok: false; message: string };

const WHOLE = /^-?[0-9]+$/;

export function parseYear(text: string, range: { min: number; max: number }): YearInput {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: false, message: "Enter a year" };
  if (!WHOLE.test(trimmed)) return { ok: false, message: "Enter a whole year, like 1975" };
  const year = Number(trimmed);
  if (!(year >= range.min && year <= range.max)) return { ok: false, message: `Pick a year from ${range.min} to ${range.max}` };
  return { ok: true, year };
}
