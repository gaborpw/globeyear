// The player's local date while the round is on screen, in the iPhone app only: an app stays open over midnight, and
// wakes days later, with no page load to start a new day. On the site this is always null, and a daily left open over
// midnight stays as it is until the page is reloaded.
import { useSyncExternalStore } from "react";
import { device } from "../lib/device";
import { localDate } from "../lib/local-date";

const CHECK_MS = 30_000;

function subscribe(check: () => void): () => void {
  if (device().kind !== "app") return () => {};
  const stop = device().onWake(check);
  const timer = window.setInterval(check, CHECK_MS);
  return () => {
    stop();
    window.clearInterval(timer);
  };
}

export const useToday = (): string | null =>
  useSyncExternalStore(
    subscribe,
    () => (device().kind === "app" ? localDate() : null),
    () => null,
  );
