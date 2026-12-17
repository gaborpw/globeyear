// What the app writes for the home screen widget (src/widget.ts): the All eras daily's progress and streak, nothing
// that tells a year or a person, and never one player's numbers after another has signed in.
import { expect, test, vi } from "vitest";
import type { DayProgress } from "@/lib/device";
import { createWidget } from "../src/widget";

const progress = (over: Partial<DayProgress> = {}): DayProgress => ({ era: "all", date: "2026-12-15", played: 3, total: 5, score: 214, done: false, ...over });
const STREAK = { streak: 12, lastFinished: "2026-12-14" };

function widget(streak: (date: string) => Promise<typeof STREAK> = async () => STREAK) {
  const asked = vi.fn(streak);
  const written: unknown[] = [];
  const made = createWidget({
    plugin: {
      set: async ({ record }: { record: string }) => void written.push(JSON.parse(record)),
      clear: async () => void written.push("cleared"),
    },
    streak: asked,
  });
  return { ...made, asked, written };
}
/** Lets every promise under way finish. */
const settle = () => new Promise((done) => setTimeout(done, 0));

test("a day opened is written with its points and the streak up to that day", async () => {
  const { progress: tell, asked, written } = widget();
  tell(progress());
  await settle();
  expect(asked).toHaveBeenCalledExactlyOnceWith("2026-12-15");
  expect(written).toEqual([{ v: 1, date: "2026-12-15", played: 3, total: 214, ...STREAK }]);
});

test("a guess in the same day needs no second question; the fifth asks for the new streak", async () => {
  let now = STREAK;
  const { progress: tell, asked, written } = widget(async () => now);
  tell(progress());
  await settle();
  tell(progress({ played: 4, score: 300 }));
  await settle();
  expect(asked).toHaveBeenCalledTimes(1);
  now = { streak: 13, lastFinished: "2026-12-15" };
  tell(progress({ played: 5, score: 372, done: true }));
  await settle();
  expect(asked).toHaveBeenCalledTimes(2);
  expect(written.at(-1)).toEqual({ v: 1, date: "2026-12-15", played: 5, total: 372, streak: 13, lastFinished: "2026-12-15" });
});

test("another era's daily is not the widget's", async () => {
  const { progress: tell, asked, written } = widget();
  tell(progress({ era: "modern" }));
  await settle();
  expect(asked).not.toHaveBeenCalled();
  expect(written).toEqual([]);
});

test("without the streak the day is still written", async () => {
  const { progress: tell, written } = widget(() => Promise.reject(new Error("offline")));
  tell(progress());
  await settle();
  expect(written).toEqual([{ v: 1, date: "2026-12-15", played: 3, total: 214, streak: null, lastFinished: null }]);
});

test("after a sign-in or out the last player's numbers are gone, an answer on its way included", async () => {
  let answer: (streak: typeof STREAK) => void = () => {};
  const { progress: tell, clear, asked, written } = widget(() => new Promise((done) => (answer = done)));
  tell(progress());
  clear();
  answer(STREAK);
  await settle();
  expect(written).toEqual(["cleared"]);
  tell(progress({ played: 1 }));
  expect(asked).toHaveBeenCalledTimes(2);
});

test("a plugin that fails stops nothing", async () => {
  const fails = () => Promise.reject(new Error("no widget"));
  const made = createWidget({ plugin: { set: fails, clear: fails }, streak: async () => STREAK });
  made.progress(progress());
  made.clear();
  made.progress(progress());
  // a refusal left unhandled would fail this run
  await settle();
});
