// The daily reminder (src/reminder.ts): which moments it is set for, and that iOS holds exactly those.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createReminder, reminderTimes } from "../src/reminder";

const zone = process.env.TZ;
afterEach(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

const text = (at: Date) => `${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()} ${at.getHours()}:${String(at.getMinutes()).padStart(2, "0")}`;
const days = (times: Date[]) => new Set(times.map((at) => text(at).split(" ")[0]));
const at9 = (now: Date, doneToday = false) => reminderTimes({ now, hour: 9, minute: 0, doneToday });

test("the next 14 days at the set hour, today first while it is still to come", () => {
  const times = at9(new Date(2026, 11, 15, 8));
  expect(times).toHaveLength(14);
  expect(text(times[0])).toBe("2026-12-15 9:00");
  expect(text(times[13])).toBe("2026-12-28 9:00");
  expect(days(times).size).toBe(14);
});

test("today is left out once its hour has come, or its maps are done", () => {
  for (const times of [at9(new Date(2026, 11, 15, 9)), at9(new Date(2026, 11, 15, 21)), at9(new Date(2026, 11, 15, 8), true)]) {
    expect(times).toHaveLength(14);
    expect(text(times[0])).toBe("2026-12-16 9:00");
    expect(text(times[13])).toBe("2026-12-29 9:00");
  }
});

test.each([
  ["spring", new Date(2027, 2, 10, 12)],
  ["autumn", new Date(2027, 10, 3, 12)],
])("one a day at the same hour across the US clock change in %s", (_, now) => {
  process.env.TZ = "America/New_York";
  const times = at9(now);
  expect(days(times).size).toBe(14);
  for (const at of times) expect([at.getHours(), at.getMinutes()]).toEqual([9, 0]);
  // an hour that one night lacks and another has twice is still once a day
  const night = [reminderTimes({ now, hour: 2, minute: 30, doneToday: false }), reminderTimes({ now, hour: 1, minute: 30, doneToday: false })];
  for (const at of night) expect(days(at).size).toBe(14);
});

type Asked = { id: number; title: string; body: string; schedule?: { at?: Date } };

/** An iPhone's notifications and settings, as the reminder sees them. */
function phone({ allowed = "prompt", answer = "granted", done = false }: { allowed?: string; answer?: string; done?: boolean } = {}) {
  const on = { allowed, done, now: new Date(2026, 11, 15, 8) };
  let waiting: Asked[] = [];
  const kept = new Map<string, string>();
  const requestPermissions = vi.fn(async () => ({ display: (on.allowed = answer) }));
  const reminder = createReminder({
    notifications: {
      checkPermissions: async () => ({ display: on.allowed }),
      requestPermissions,
      cancelAll: async () => void (waiting = []),
      schedule: async ({ notifications }: { notifications: Asked[] }) => {
        // iOS keeps one per id
        waiting = [...waiting.filter((w) => notifications.every((n) => n.id !== w.id)), ...notifications];
        return { notifications };
      },
    } as never,
    store: { get: async ({ key }) => ({ value: kept.get(key) ?? null }), set: async ({ key, value }) => void kept.set(key, value) },
    doneToday: () => on.done,
    now: () => on.now,
  });
  return { on, kept, reminder, requestPermissions, waiting: () => waiting };
}

test("it is off, at 9:00, until the player says yes, and asks iOS nothing before that", async () => {
  const { reminder, requestPermissions, waiting } = phone();
  await reminder.reset();
  expect(await reminder.state()).toEqual({ on: false, hour: 9, minute: 0, offered: false, refused: false });
  expect(waiting()).toEqual([]);
  expect(requestPermissions).not.toHaveBeenCalled();
});

test("on, iOS holds 14, each with the same words and nothing about the player", async () => {
  const { reminder, waiting } = phone();
  await reminder.turnOn();
  expect(await reminder.state()).toMatchObject({ on: true, refused: false });
  expect(waiting()).toHaveLength(14);
  expect(new Set(waiting().map((n) => n.id)).size).toBe(14);
  for (const n of waiting()) expect([n.title, n.body]).toEqual(["Globeyear", "Today's five maps are ready."]);
});

test("off, none is left waiting", async () => {
  const { reminder, waiting } = phone();
  await reminder.turnOn();
  await reminder.turnOff();
  expect(waiting()).toEqual([]);
  expect(await reminder.state()).toMatchObject({ on: false });
});

test("a day finished, and another hour, set them afresh", async () => {
  const { on, reminder, waiting } = phone();
  await reminder.turnOn();
  on.done = true;
  await reminder.reset();
  expect(text(waiting()[0].schedule!.at!)).toBe("2026-12-16 9:00");
  await reminder.setTime(20, 30);
  expect(waiting()).toHaveLength(14);
  expect(text(waiting()[0].schedule!.at!)).toBe("2026-12-16 20:30");
});

test("refused by iOS nothing is set; allowed later in Settings, it starts by itself", async () => {
  const { on, reminder, waiting } = phone({ answer: "denied" });
  await reminder.turnOn();
  expect(await reminder.state()).toMatchObject({ on: false, refused: true });
  expect(waiting()).toEqual([]);
  on.allowed = "granted";
  await reminder.reset();
  expect(await reminder.state()).toMatchObject({ on: true, refused: false });
  expect(waiting()).toHaveLength(14);
});

test("a refusal means nothing to a player who does not want it", async () => {
  const { reminder } = phone({ allowed: "denied" });
  expect(await reminder.state()).toMatchObject({ on: false, refused: false });
});

test("calls that cross keep their order: the last one wins", async () => {
  const { reminder, waiting } = phone();
  await Promise.all([reminder.turnOn(), reminder.reset(), reminder.setTime(7, 15), reminder.turnOff()]);
  expect(waiting()).toEqual([]);
  expect(await reminder.state()).toMatchObject({ on: false, hour: 7, minute: 15 });
});

test("the offer is made until it has been shown, and never after", async () => {
  const { reminder } = phone();
  expect(await reminder.mayOffer()).toBe(true);
  // the player left before it was drawn
  expect(await reminder.mayOffer()).toBe(true);
  await reminder.offerShown();
  expect(await reminder.mayOffer()).toBe(false);
});

test("no offer to a player who has it on already", async () => {
  const { reminder } = phone();
  await reminder.turnOn();
  expect(await reminder.mayOffer()).toBe(false);
});

test("a setting that does not read is the first one again", async () => {
  const { kept, reminder } = phone();
  for (const held of ["{oops", "null", '{"on":"yes"}', '{"on":true,"hour":99,"minute":0,"offered":true}']) {
    kept.set("reminder", held);
    expect(await reminder.state(), held).toEqual({ on: false, hour: 9, minute: 0, offered: false, refused: false });
  }
});
