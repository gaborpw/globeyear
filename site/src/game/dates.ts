// Calendar dates for the daily puzzle: a player's local date as "YYYY-MM-DD", which day of the schedule it is, and
// whether the server takes it. Pure, with no Node imports, so the browser can use it too.
//
// A date here is a calendar day with no time and no zone. Each one is turned into a whole number of days since
// 1970-01-01 by UTC rules, and only those numbers are compared, so nothing depends on the time zone of the machine
// this runs on. Local time (getDate, new Date(y, m, d) and the like) is never used.

const DAY_MS = 86_400_000;
const LOCAL_DATE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

/** Days since 1970-01-01 of a strict "YYYY-MM-DD" naming a real calendar day, or null for anything else. */
function dayOf(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = LOCAL_DATE.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  // setUTCFullYear, unlike Date.UTC, keeps years 0 to 99 as they are. A day the month lacks (30 February) rolls over
  // into the next month, so reading the parts back and comparing them is what refuses it.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.getTime() / DAY_MS;
}

/** True for a strict "YYYY-MM-DD" that names a real calendar day ("2028-02-29" yes, "2027-02-29" no). */
export function isLocalDate(value: unknown): value is string {
  return dayOf(value) !== null;
}

/**
 * The schedule's number for `localDate`: the epoch day is 1, the day after it 2. Throws when either date is not a
 * real "YYYY-MM-DD", or when `localDate` is before the epoch. The message never repeats the date it was given.
 */
export function dailyNumber(localDate: string, epoch: string): number {
  const day = dayOf(localDate);
  const first = dayOf(epoch);
  if (first === null) throw new Error("the daily epoch is not a YYYY-MM-DD date");
  if (day === null) throw new Error("the date is not a YYYY-MM-DD date");
  if (day < first) throw new Error("the date is before the daily epoch");
  return day - first + 1;
}

/**
 * True when `localDate` is a real "YYYY-MM-DD" at most one calendar day before or after the UTC date of `nowUtc`.
 * The day changes at each player's local midnight, and local dates run from UTC-12 to UTC+14, so a player's date is
 * the server's UTC date or one day either side. False for anything else, and when `nowUtc` is an invalid Date.
 */
export function acceptsLocalDate(localDate: string, nowUtc: Date): boolean {
  const day = dayOf(localDate);
  const today = Math.floor(nowUtc.getTime() / DAY_MS);
  if (day === null || !Number.isFinite(today)) return false;
  return Math.abs(day - today) <= 1;
}
