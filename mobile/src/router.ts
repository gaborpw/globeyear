// The app's addresses. The site's screens link to each other by the site's own paths (src/game/eras.ts in site/), so the
// app keeps those paths and shows the screen each one names. An address the app has no screen for (the privacy page)
// opens in the browser, on the site.
import { useSyncExternalStore } from "react";
import { device } from "@/lib/device";
import { isEra } from "@/game/eras";
import type { Daily } from "@/game/eras";

export type Screen =
  | { at: "round"; kind: "daily"; era: Daily }
  | { at: "round"; kind: "random"; era: Daily }
  | { at: "account" }
  | { at: "credits" }
  | { at: "outside"; path: string };

export function screenFor(path: string): Screen {
  if (path === "/") return { at: "round", kind: "daily", era: "all" };
  // All eras' random sets (randomPath("all") in site/src/game/eras.ts)
  if (path === "/random") return { at: "round", kind: "random", era: "all" };
  if (path === "/account") return { at: "account" };
  if (path === "/credits") return { at: "credits" };
  const [, first, era, random, ...rest] = path.split("/");
  if (first === "era" && isEra(era) && rest.length === 0) {
    if (random === undefined) return { at: "round", kind: "daily", era };
    if (random === "random") return { at: "round", kind: "random", era };
  }
  return { at: "outside", path };
}

let path = "/";
/** The screens Back goes through, the last one first to go to. The daily has nothing behind it. */
let behind: string[] = [];
/** Goes up with each refresh, so what depends on who is signed in is asked for again. */
let refreshes = 0;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Shows the screen of `next`, a path of the site, or opens it in the browser when the app has none for it. */
export function navigate(next: string): void {
  if (screenFor(next).at === "outside") {
    // Capacitor hands an address outside the app to the phone's browser
    window.open(device().siteOrigin() + next, "_blank");
    return;
  }
  if (next === path) return;
  behind = next === "/" ? [] : [...behind, path];
  path = next;
  tell();
}

/** The app has no browser's Back button, so the screens that need one have their own. */
export function back(): void {
  path = behind.at(-1) ?? "/";
  behind = behind.slice(0, -1);
  tell();
}

/**
 * Takes a tap on one of the site's plain links (`<a href="/privacy">`), which would otherwise load a page inside the
 * app. Links of the stand-in for next/link have handled their own by the time this hears of them, and one to another
 * site is Capacitor's, which opens it in the browser.
 */
export function followPlainLink(event: MouseEvent): void {
  if (event.defaultPrevented) return;
  const href = (event.target as Element).closest("a[href]")?.getAttribute("href");
  if (!href?.startsWith("/")) return;
  event.preventDefault();
  navigate(href);
}

export const currentPath = (): string => path;

export function refresh(): void {
  refreshes++;
  tell();
}

export const usePath = (): string => useSyncExternalStore(subscribe, () => path);
export const useRefreshes = (): number => useSyncExternalStore(subscribe, () => refreshes);
