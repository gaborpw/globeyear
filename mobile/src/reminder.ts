// The daily reminder: "Today's five maps are ready.", set on the phone itself, off until the player says yes.
//
// iOS is given one for each of the next 14 days, and they are set afresh each time the app opens or wakes, a map is
// played or the setting changes. So a finished day has none, and they stop by themselves 14 days after the app was last
// opened. iOS is asked for permission only when the player turns the reminder on.
import { LocalNotifications } from "@capacitor/local-notifications";
import type { LocalNotificationsPlugin } from "@capacitor/local-notifications";
import { Preferences } from "@capacitor/preferences";
import type { PreferencesPlugin } from "@capacitor/preferences";
import { doneToday } from "./open-day";

const DAYS = 14;
const TITLE = "Globeyear";
const BODY = "Today's five maps are ready.";
const KEY = "reminder";

/** The moments to remind at: one a day on the player's own clock, 14 in all, today's only while it is still of use. */
export function reminderTimes({ now, hour, minute, doneToday }: { now: Date; hour: number; minute: number; doneToday: boolean }): Date[] {
  // a day's own hour, not 24 hours on: the nights the clocks change are longer or shorter
  const on = (day: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, hour, minute);
  const first = doneToday || on(0) <= now ? 1 : 0;
  return Array.from({ length: DAYS }, (_, i) => on(first + i));
}

/** What the player asked for. `on` stands while iOS refuses, so the reminder starts once it is allowed in Settings. */
type Setting = { on: boolean; hour: number; minute: number; offered: boolean };
const FIRST: Setting = { on: false, hour: 9, minute: 0, offered: false };

/** What to show: `on` only when reminders will really come, `refused` when the player wants them and iOS's Settings stop them. */
export type ReminderState = Setting & { refused: boolean };

const whole = (n: unknown, max: number) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max;

function read(value: string | null): Setting {
  try {
    const { on, hour, minute, offered } = JSON.parse(value ?? "null") as Setting;
    if (typeof on === "boolean" && typeof offered === "boolean" && whole(hour, 23) && whole(minute, 59)) return { on, hour, minute, offered };
  } catch {
    // nothing kept yet, or not ours
  }
  return FIRST;
}

/** A day's reminder is always the same one to iOS (20261215), so no day can ever have two. */
const idOf = (at: Date) => at.getFullYear() * 10_000 + (at.getMonth() + 1) * 100 + at.getDate();

type Parts = {
  notifications: Pick<LocalNotificationsPlugin, "checkPermissions" | "requestPermissions" | "cancelAll" | "schedule">;
  store: Pick<PreferencesPlugin, "get" | "set">;
  doneToday: () => boolean;
  now: () => Date;
};

export function createReminder({ notifications, store, doneToday, now }: Parts) {
  const kept = async () => read((await store.get({ key: KEY })).value);
  const keep = async (change: Partial<Setting>) => store.set({ key: KEY, value: JSON.stringify({ ...(await kept()), ...change }) });

  async function set(): Promise<void> {
    await notifications.cancelAll();
    const { on, hour, minute } = await kept();
    // checked first: scheduling would itself ask the player for permission
    if (!on || (await notifications.checkPermissions()).display !== "granted") return;
    const times = reminderTimes({ now: now(), hour, minute, doneToday: doneToday() });
    await notifications.schedule({
      // not shown over the game itself
      notifications: times.map((at) => ({ id: idOf(at), title: TITLE, body: BODY, schedule: { at }, foreground: false })),
    });
  }

  // one thing at a time, in the order asked: a reset under way must not set again what turning it off has cleared
  let last: Promise<unknown> = Promise.resolve();
  function inTurn<T>(run: () => Promise<T>): Promise<T> {
    const mine = last.then(run);
    last = mine.catch(() => {});
    return mine;
  }

  return {
    state: () =>
      inTurn(async (): Promise<ReminderState> => {
        const setting = await kept();
        const { display } = await notifications.checkPermissions();
        return { ...setting, on: setting.on && display === "granted", refused: setting.on && display === "denied" };
      }),
    /** Sets the waiting reminders afresh, by the setting, the clock and whether today's maps are done. */
    reset: () => inTurn(set),
    turnOn: () =>
      inTurn(async () => {
        await notifications.requestPermissions();
        await keep({ on: true, offered: true });
        await set();
      }),
    turnOff: () =>
      inTurn(async () => {
        await keep({ on: false });
        await set();
      }),
    setTime: (hour: number, minute: number) =>
      inTurn(async () => {
        await keep({ hour, minute });
        await set();
      }),
    /** Whether to offer the reminder: until it has been on screen once, and never to a player who has it on. */
    mayOffer: () =>
      inTurn(async () => {
        const { on, offered } = await kept();
        return !on && !offered;
      }),
    /** The offer is on screen: it is never made again, whatever the player answers. */
    offerShown: () => inTurn(() => keep({ offered: true })),
  };
}

export const reminder = createReminder({ notifications: LocalNotifications, store: Preferences, doneToday, now: () => new Date() });

/** "9:00 AM", or "09:00" where the clock has 24 hours. */
export const clockText = (hour: number, minute: number) => new Date(2000, 0, 1, hour, minute).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
