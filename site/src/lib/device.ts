// What differs between the website and the iPhone app (mobile/ at the root of the repository), which plays the same
// screens from this folder packed inside it: where the API is reached and how, the address share links start with, and
// the share sheet. The website's own version is here and is what every page uses; the app puts its version in with
// setDevice before its first render. Nothing else in src/ needs to know which of the two it runs in.
import type { Daily } from "../game/eras";
import { localDate } from "./local-date";

/** How far a daily has got: maps played of `total` and their scores added up, on the local date it was started on. */
export type DayProgress = { era: Daily; date: string; played: number; total: number; score: number; done: boolean };

export type Device = {
  kind: "web" | "app";
  /** The site's address, with no slash at its end, as share links start: https://globeyear.com. */
  siteOrigin(): string;
  /** Sends a request to the site's API: `path` starts with a slash (`/api/day?date=...`). Rejects when unreachable. */
  send(path: string, init?: RequestInit): Promise<Response>;
  /** The device's own share sheet, or null to use the page's (src/lib/share.ts). Rejects when it could not open. */
  share: ((text: string) => Promise<"shared" | "cancelled">) | null;
  /** A touch felt in the hand: the year slider moving, Guess taken, a score of 100. Nothing on the site. */
  haptic(kind: "tick" | "guess" | "perfect"): void;
  /** The local date (YYYY-MM-DD) a daily opens on: today's, or in the app a yesterday that is part played. */
  startDate(era: Daily): string;
  /** Told how far a daily has got each time one opens and after each of its guesses. */
  dayProgress(progress: DayProgress): void;
  /** Calls `listener` each time the app comes back to the screen; gives back what stops it. Never on the site. */
  onWake(listener: () => void): () => void;
};

const web: Device = {
  kind: "web",
  // the host the page is on, so a local or test site links to itself
  siteOrigin: () => window.location.origin,
  // no-store: every answer is per player and per moment (the API says so too)
  send: (path, init = {}) => fetch(path, { ...init, cache: "no-store", credentials: "same-origin" }),
  share: null,
  haptic: () => {},
  startDate: () => localDate(),
  dayProgress: () => {},
  onWake: () => () => {},
};

let current: Device = web;

/** The device the game runs on: the website, unless the app has put its own in. */
export function device(): Device {
  return current;
}

/** Puts another device in: the app's, at its start, or a test's. */
export function setDevice(next: Device): void {
  current = next;
}

/** What the game calls the thing it runs on, in text about what is kept on it. */
export function thisDevice(): "browser" | "iPhone" {
  return current.kind === "app" ? "iPhone" : "browser";
}

/** For the app alone, where the player's games in Safari cannot be seen: how a streak comes over (Account, How to play). */
export const BRING_STREAK = "Already play on globeyear.com? Sign in there first, then here, and your streak comes with you.";
