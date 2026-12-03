import { afterEach, expect, test } from "vitest";
import { localDate } from "../src/lib/api";

// localDate is the browser's own calendar date: the day changes at the player's local midnight (design section 7), so
// it reads local time on purpose. These tests fix the Date, and two of them fix the time zone too.

const zone = process.env.TZ;
afterEach(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

test("one second either side of local midnight", () => {
  // new Date(year, monthIndex, ...) is local time, so these hold in whatever zone the tests run
  expect(localDate(new Date(2026, 11, 2, 23, 59, 59))).toBe("2026-12-02");
  expect(localDate(new Date(2026, 11, 3, 0, 0, 1))).toBe("2026-12-03");
  expect(localDate(new Date(2026, 11, 31, 23, 59, 59))).toBe("2026-12-31");
  expect(localDate(new Date(2027, 0, 1, 0, 0, 0))).toBe("2027-01-01");
});

test("the local date, not the UTC one, at UTC+14 and UTC-12", () => {
  // 10:30 UTC on 2 December is 00:30 on 3 December at UTC+14 (Kiritimati)
  process.env.TZ = "Pacific/Kiritimati";
  expect(localDate(new Date("2026-12-02T10:30:00Z"))).toBe("2026-12-03");
  // 11:30 UTC on 2 December is 23:30 on 1 December at UTC-12
  process.env.TZ = "Etc/GMT+12";
  expect(localDate(new Date("2026-12-02T11:30:00Z"))).toBe("2026-12-01");
});

test("months and days are written with two digits, years with four", () => {
  process.env.TZ = "UTC";
  expect(localDate(new Date("2027-03-04T12:00:00Z"))).toBe("2027-03-04");
  expect(localDate(new Date("0987-01-09T12:00:00Z"))).toBe("0987-01-09");
});

test("with no argument it is today's date here", () => {
  const now = new Date();
  const expected = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n, i) => String(n).padStart(i ? 2 : 4, "0")).join("-");
  expect(localDate()).toBe(expected);
});
