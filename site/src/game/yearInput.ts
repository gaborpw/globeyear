// The year a player types in the number box, checked before anything is sent (Review Focus item 3). Only plain digits
// make a year: "19.5", "1e3", "0x7b7", "+1975" and pasted words are refused here, so the Guess button explains and sends
// nothing. The server refuses the same (src/server/rounds.ts, parseGuess). A "-" in front still reads as a number, so
// "-5" is told the range rather than that it is not a year.
//
// In an era with BC years (the ancient one, from 1000 BC) a year may also be written as the page writes it: "200 BC"
// (or BCE), "AD 14" or "14 AD" (or CE), in any case, with or without the space; "-200" is 200 BC too. There is no year
// 0 (src/game/years.ts), so 0 is refused with its own message. Other eras take plain digits only, as before.
import { yearText } from "./years";

export type YearInput = { ok: true; year: number } | { ok: false; message: string };

const WHOLE = /^-?[0-9]+$/;
const BC = /^([0-9]+) ?BCE?$/i;
const AD_BEFORE = /^(?:AD|CE) ?([0-9]+)$/i;
const AD_AFTER = /^([0-9]+) ?(?:AD|CE)$/i;

/** The year `text` names in an era with BC years, or null when it names none. */
function readWithEra(text: string): number | null {
  if (WHOLE.test(text)) return Number(text);
  const bc = BC.exec(text);
  if (bc) return -Number(bc[1]);
  const ad = AD_BEFORE.exec(text) ?? AD_AFTER.exec(text);
  return ad ? Number(ad[1]) : null;
}

export function parseYear(text: string, range: { min: number; max: number }): YearInput {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: false, message: "Enter a year" };
  const withBc = range.min < 0;
  const year = withBc ? readWithEra(trimmed) : WHOLE.test(trimmed) ? Number(trimmed) : null;
  if (year === null) return { ok: false, message: withBc ? "Enter a year, like 200 BC or AD 14" : "Enter a whole year, like 1975" };
  // Number("-0") is -0, which equals 0
  if (withBc && year === 0) return { ok: false, message: "There is no year 0: 1 BC is followed by AD 1" };
  if (!(year >= range.min && year <= range.max)) {
    return { ok: false, message: `Pick a year from ${yearText(range.min, withBc)} to ${yearText(range.max, withBc)}` };
  }
  return { ok: true, year };
}
