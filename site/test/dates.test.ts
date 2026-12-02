// Calendar dates for the daily puzzle (src/game/dates.ts): which day number a date is, and which local dates the
// server accepts. Everything is in whole UTC days, so the results must not depend on the machine's time zone. The last
// test switches the zone itself, so this holds in every run, CI's (in UTC, where a slip into local time would not
// show) included. The whole file can also be run under far-apart zones:
//   TZ=Pacific/Kiritimati npx vitest run test/dates.test.ts   (UTC+14)
//   TZ=Etc/GMT+12 npx vitest run test/dates.test.ts           (UTC-12)
import { describe, expect, test } from "vitest";
import { acceptsLocalDate, dailyNumber, isLocalDate } from "../src/game/dates";

// The plan's tests (Task 5, Step 1), as written there.
test("numbers count from the epoch", () => {
  expect(dailyNumber("2027-01-01", "2027-01-01")).toBe(1);
  expect(dailyNumber("2027-03-01", "2027-01-01")).toBe(60);
  expect(() => dailyNumber("2026-12-31", "2027-01-01")).toThrow();
});
test("local dates one day either side of UTC are accepted", () => {
  const now = new Date("2027-01-10T12:00:00Z");
  expect(["2027-01-09", "2027-01-10", "2027-01-11"].every(d => acceptsLocalDate(d, now))).toBe(true);
  expect(["2027-01-08", "2027-01-12", "not-a-date", "2027-02-30"].some(d => acceptsLocalDate(d, now))).toBe(false);
});

describe("isLocalDate", () => {
  test("takes a YYYY-MM-DD that names a real day", () => {
    for (const d of ["2027-01-10", "2027-12-31", "2028-02-29", "2000-02-29", "1945-05-08", "2027-04-30", "0001-01-01"]) {
      expect(isLocalDate(d), d).toBe(true);
    }
  });

  test("refuses a day the calendar does not have", () => {
    // 2027 and 1900 are not leap years (1900 is a century not divisible by 400); April has 30 days.
    for (const d of ["2027-02-29", "1900-02-29", "2027-02-30", "2027-04-31", "2027-06-31", "2027-13-01", "2027-00-10", "2027-01-00", "2027-01-32"]) {
      expect(isLocalDate(d), d).toBe(false);
    }
  });

  test("refuses anything but the strict form", () => {
    const bad = [
      "", "not-a-date", "2027-1-10", "2027-01-1", "27-01-10", "20270110", "2027/01/10", "2027-01-10T00:00:00Z",
      " 2027-01-10", "2027-01-10 ", "2027-01-10\n", "+02027-01-10", "-2027-01-10", "2027-01-1O", "２０２７-01-10",
    ];
    for (const d of bad) expect(isLocalDate(d), JSON.stringify(d)).toBe(false);
  });

  test("refuses what is not a string", () => {
    for (const v of [undefined, null, 20270110, new Date("2027-01-10T00:00:00Z"), ["2027-01-10"], { toString: () => "2027-01-10" }]) {
      expect(isLocalDate(v)).toBe(false);
    }
  });
});

describe("dailyNumber", () => {
  test("counts across a leap day", () => {
    expect(dailyNumber("2028-02-28", "2028-02-28")).toBe(1);
    expect(dailyNumber("2028-02-29", "2028-02-28")).toBe(2);
    expect(dailyNumber("2028-03-01", "2028-02-28")).toBe(3);
    // 2027 has no 29 February, so 1 March follows 28 February.
    expect(dailyNumber("2027-03-01", "2027-02-28")).toBe(2);
  });

  test("counts across a year end", () => {
    expect(dailyNumber("2028-01-01", "2027-12-31")).toBe(2);
    expect(dailyNumber("2028-01-01", "2027-01-01")).toBe(366); // 2027 has 365 days
    expect(dailyNumber("2029-01-01", "2027-01-01")).toBe(732); // and 2028 has 366
  });

  test("throws on a malformed date or epoch, without echoing the date", () => {
    const odd = "2027-02-30";
    for (const [date, epoch] of [[odd, "2027-01-01"], ["2027-03-01", odd], ["2027-3-1", "2027-01-01"], ["", "2027-01-01"]]) {
      let message = "";
      try {
        dailyNumber(date, epoch);
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message, `${date} ${epoch}`).not.toBe("");
      expect(message).not.toContain(odd);
      expect(message).not.toContain("2027-3-1");
    }
  });

  test("throws on a date before the epoch, also by a single day across a year end", () => {
    expect(() => dailyNumber("2027-12-31", "2028-01-01")).toThrow();
  });
});

describe("acceptsLocalDate", () => {
  test("the window is the same at the first and the last second of the UTC day", () => {
    for (const now of [new Date("2027-01-10T00:00:00Z"), new Date("2027-01-10T23:59:59Z"), new Date("2027-01-10T23:59:59.999Z")]) {
      for (const d of ["2027-01-09", "2027-01-10", "2027-01-11"]) expect(acceptsLocalDate(d, now), `${d} at ${now.toISOString()}`).toBe(true);
      for (const d of ["2027-01-08", "2027-01-12"]) expect(acceptsLocalDate(d, now), `${d} at ${now.toISOString()}`).toBe(false);
    }
  });

  test("moves at UTC midnight", () => {
    const justAfter = new Date("2027-01-11T00:00:00Z");
    expect(acceptsLocalDate("2027-01-12", justAfter)).toBe(true);
    expect(acceptsLocalDate("2027-01-09", justAfter)).toBe(false);
  });

  test("works across a year end", () => {
    const now = new Date("2026-12-31T23:59:59Z");
    expect(["2026-12-30", "2026-12-31", "2027-01-01"].every((d) => acceptsLocalDate(d, now))).toBe(true);
    expect(["2026-12-29", "2027-01-02"].some((d) => acceptsLocalDate(d, now))).toBe(false);
  });

  test("refuses a day the calendar does not have, even next to the UTC date", () => {
    // Read loosely, 2027-02-29 would roll over to 1 March, which is within a day of 28 February.
    const now = new Date("2027-02-28T12:00:00Z");
    expect(acceptsLocalDate("2027-02-29", now)).toBe(false);
    expect(acceptsLocalDate("2027-03-01", now)).toBe(true);
    expect(acceptsLocalDate("2028-02-29", new Date("2028-02-28T12:00:00Z"))).toBe(true);
  });

  test("refuses everything when the server's clock reading is not a date", () => {
    expect(acceptsLocalDate("2027-01-10", new Date(Number.NaN))).toBe(false);
  });
});

/** Runs `fn` with the process in time zone `tz` (Node applies a change to process.env.TZ at once), then puts it back. */
function inZone(tz: string, fn: () => void): void {
  const before = process.env.TZ;
  process.env.TZ = tz;
  try {
    fn();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

test("gives the same answers in every time zone, from UTC+14 to UTC-12", () => {
  // The offset Date reports for each zone, in minutes behind UTC, to show the switch took effect.
  const zones = [
    ["Pacific/Kiritimati", -840],
    ["Etc/GMT+12", 720],
    ["UTC", 0],
  ] as const;
  for (const [tz, offset] of zones) {
    inZone(tz, () => {
      expect(new Date("2027-01-10T12:00:00Z").getTimezoneOffset(), tz).toBe(offset);
      for (const now of [new Date("2027-01-10T00:00:00Z"), new Date("2027-01-10T12:00:00Z"), new Date("2027-01-10T23:59:59Z")]) {
        const at = `${now.toISOString()} in ${tz}`;
        expect(["2027-01-09", "2027-01-10", "2027-01-11"].every((d) => acceptsLocalDate(d, now)), at).toBe(true);
        expect(["2027-01-08", "2027-01-12"].some((d) => acceptsLocalDate(d, now)), at).toBe(false);
      }
      expect(dailyNumber("2027-03-01", "2027-01-01"), tz).toBe(60);
      expect(dailyNumber("2028-03-01", "2028-02-28"), tz).toBe(3);
      expect(isLocalDate("2027-02-29"), tz).toBe(false);
    });
  }
});
