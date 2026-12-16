// What the home screen widget shows: the All eras daily's progress, its points and the streak, written to storage the
// widget reads (ios/App/App/WidgetRecordPlugin.swift, ios/App/GlobeyearWidget). Never a year, a map or who plays.
import { registerPlugin } from "@capacitor/core";
import type { PluginListenerHandle } from "@capacitor/core";
import { getStats } from "@/lib/api";
import type { DayProgress } from "@/lib/device";

/** The streak up to a day, and the last day finished; both null when they could not be asked for. */
type Streak = { streak: number | null; lastFinished: string | null };
const UNKNOWN: Streak = { streak: null, lastFinished: null };

type WidgetPlugin = {
  set(options: { record: string }): Promise<void>;
  clear(): Promise<void>;
  addListener(event: "opened", listener: () => void): Promise<PluginListenerHandle>;
};

export function createWidget({ plugin, streak }: { plugin: Pick<WidgetPlugin, "set" | "clear">; streak: (date: string) => Promise<Streak> }) {
  // the streak last asked for and the day it was asked for; a guess before the fifth does not change it
  let known: (Streak & { date: string }) | null = null;
  // goes up with each change, so an answer that comes after a newer one, or after another player signed in, is dropped
  let latest = 0;

  const write = ({ date, played, score }: DayProgress, { streak, lastFinished }: Streak) =>
    void plugin.set({ record: JSON.stringify({ v: 1, date, played, total: score, streak, lastFinished }) }).catch(() => {});

  return {
    progress(day: DayProgress): void {
      if (day.era !== "all") return;
      const mine = ++latest;
      if (known?.date === day.date && !day.done) return write(day, known);
      streak(day.date).then(
        (answer) => {
          if (mine !== latest) return;
          known = { ...answer, date: day.date };
          write(day, answer);
        },
        () => mine === latest && write(day, UNKNOWN),
      );
    },
    /** Takes the last player's numbers away, at a sign-in, a sign-out or a deletion. The next day opened writes again. */
    clear(): void {
      latest++;
      known = null;
      void plugin.clear().catch(() => {});
    },
  };
}

const plugin = registerPlugin<WidgetPlugin>("WidgetRecord");

export const widget = createWidget({
  plugin,
  // asked up to the day itself, not today: finishing yesterday still saves a streak that today's count has dropped
  streak: async (date) => {
    const { daily } = await getStats(date, "all");
    return { streak: daily.current, lastFinished: daily.days.at(-1)?.date ?? null };
  },
});

/** Calls `listener` when a tap on the widget opened the app; gives back what stops it. */
export function onWidgetTap(listener: () => void): () => void {
  const tapped = plugin.addListener("opened", listener);
  return () => void tapped.then((handle) => handle.remove());
}
