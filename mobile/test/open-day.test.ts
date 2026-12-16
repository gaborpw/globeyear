// Which day the app opens (src/open-day.ts): today's, or yesterday's while it is part played, so a streak can be saved
// after midnight.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { DayProgress } from "@/lib/device";
import { dateToOpen, doneToday, keepProgress, onWake, startDate } from "../src/open-day";

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) });
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const TODAY = "2026-12-15";
const day = (date: string, played: number, done = false) => ({ date, played, done });

test.each([
  ["nothing kept", null],
  ["a finished yesterday", day("2026-12-14", 5, true)],
  ["a yesterday never started", day("2026-12-14", 0)],
  ["a part-played day two days ago", day("2026-12-13", 3)],
  ["a date after today", day("2026-12-16", 3)],
  ["a part-played today", day(TODAY, 3)],
  ["a date that is none", day("yesterday", 3)],
])("%s opens today", (_, open) => {
  expect(dateToOpen(open, TODAY)).toBe(TODAY);
});

test.each([1, 2, 3, 4])("yesterday with %i of 5 played opens yesterday", (played) => {
  expect(dateToOpen(day("2026-12-14", played), TODAY)).toBe("2026-12-14");
});

test.each([
  ["2026-11-30", "2026-12-01"],
  ["2026-12-31", "2027-01-01"],
  ["2028-02-29", "2028-03-01"],
  ["2027-02-28", "2027-03-01"],
  // the nights the clocks change in the US and in Europe
  ["2027-03-13", "2027-03-14"],
  ["2027-10-30", "2027-10-31"],
])("%s is the day before %s", (yesterday, today) => {
  expect(dateToOpen(day(yesterday, 2), today)).toBe(yesterday);
});

const progress = (over: Partial<DayProgress>): DayProgress => ({ era: "all", date: "2026-12-14", played: 3, total: 5, score: 214, done: false, ...over });

test("each daily is remembered on its own, until it is finished", () => {
  vi.setSystemTime(new Date(2026, 11, 14, 23, 50));
  keepProgress(progress({}));
  keepProgress(progress({ era: "medieval", played: 5, done: true }));
  expect(startDate("all")).toBe("2026-12-14");
  vi.setSystemTime(new Date(2026, 11, 15, 0, 10));
  expect(startDate("all")).toBe("2026-12-14");
  expect(startDate("medieval")).toBe("2026-12-15");
  expect(startDate("modern")).toBe("2026-12-15");
  keepProgress(progress({ played: 5, done: true }));
  expect(startDate("all")).toBe("2026-12-15");
});

test("today is done only once the All eras daily of today is", () => {
  vi.setSystemTime(new Date(2026, 11, 14, 20));
  expect(doneToday()).toBe(false);
  keepProgress(progress({ era: "modern", played: 5, done: true }));
  keepProgress(progress({ played: 4 }));
  expect(doneToday()).toBe(false);
  keepProgress(progress({ played: 5, done: true }));
  expect(doneToday()).toBe(true);
  vi.setSystemTime(new Date(2026, 11, 15, 0, 10));
  expect(doneToday()).toBe(false);
});

test("storage that fails or holds something else opens today", () => {
  vi.setSystemTime(new Date(2026, 11, 15, 9));
  for (const held of ["{oops", "[]", "null", '{"all":3}', '{"all":{"date":7,"played":"3"}}']) {
    vi.stubGlobal("localStorage", { getItem: () => held, setItem: () => { throw new Error("full"); } });
    expect(startDate("all"), held).toBe("2026-12-15");
    expect(() => keepProgress(progress({}))).not.toThrow();
  }
});

test("waking is Capacitor's resume event, until the listener is taken off", () => {
  const page = new EventTarget();
  vi.stubGlobal("document", page);
  const woke = vi.fn();
  const stop = onWake(woke);
  page.dispatchEvent(new Event("resume"));
  expect(woke).toHaveBeenCalledOnce();
  stop();
  page.dispatchEvent(new Event("resume"));
  expect(woke).toHaveBeenCalledOnce();
});
