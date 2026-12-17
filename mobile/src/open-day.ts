// Which day a daily opens on in the app. The site asks for the day when its page loads; an app sleeps for days and wakes
// where it was. So the app remembers how far each daily got, and a yesterday begun but not finished opens again on its
// next map, which the server takes while that date is at most a day from its own. Any other day gives way to today's.
import type { Daily } from "@/game/eras";
import type { DayProgress } from "@/lib/device";
import { localDate } from "@/lib/local-date";

/** The localStorage key: for each daily, the last day opened. Dates and counts only, never a year or a map's id. */
const KEY = "gy_open_day";
const DAY_MS = 86_400_000;

type OpenDay = { date: string; played: number; done: boolean };

/** The date to open with `open` the last day opened: yesterday's when it is part played, else today's. */
export function dateToOpen(open: OpenDay | null, today: string): string {
  if (open === null || open.done || open.played < 1) return today;
  // both read as UTC midnights, so a night the clocks change is a day like any other
  return Date.parse(today) - Date.parse(open.date) === DAY_MS ? open.date : today;
}

function kept(): Partial<Record<Daily, unknown>> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return typeof value === "object" && value !== null ? value : {};
  } catch {
    return {};
  }
}

function isOpenDay(value: unknown): value is OpenDay {
  if (typeof value !== "object" || value === null) return false;
  const { date, played, done } = value as Record<string, unknown>;
  return typeof date === "string" && typeof played === "number" && typeof done === "boolean";
}

export function startDate(era: Daily): string {
  const open = kept()[era];
  return dateToOpen(isOpenDay(open) ? open : null, localDate());
}

export function keepProgress({ era, date, played, done }: DayProgress): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...kept(), [era]: { date, played, done } }));
  } catch {
    // not kept: the next start opens today's
  }
}

/** Whether today's All eras daily, the one the reminder is for, is finished. */
export function doneToday(): boolean {
  const open = kept().all;
  return isOpenDay(open) && open.done && open.date === localDate();
}

/** Calls `listener` each time the app comes back to the screen: the document event Capacitor sends for it on iOS. */
export function onWake(listener: () => void): () => void {
  document.addEventListener("resume", listener);
  return () => document.removeEventListener("resume", listener);
}
