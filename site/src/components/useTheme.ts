"use client";
// The theme that shows, light or dark, as React state (src/game/theme.ts has the rules): the device's setting, unless
// the player chose the other theme with the round's button, a choice kept on this device (localStorage, gy_theme).
//
// The page's colours follow by CSS alone (globals.css): the device's setting through prefers-color-scheme, and a choice
// through data-theme on <html>, which the fixed script in the page's head sets before the page is drawn (THEME_SCRIPT)
// and this store keeps up to date. What CSS cannot reach reads this store: the globe, drawn on a canvas in its palette
// (palette.ts), the button's pressed state, and the browser's bar colour (the theme-color tags).
//
// The server and the first render after it say light; the theme the page shows takes over as soon as the page is
// live. The device changing its setting, or another tab choosing, changes it here too. While something on the page
// listens (ThemeSync, in the root layout, always does), a choice that has come to match the device is dropped, and the
// palette menu's old key is removed.
import { useCallback, useSyncExternalStore } from "react";
import { PALETTES } from "../game/palette";
import { DARK_QUERY, THEME_KEY, forgetOldPalette, loadChoice, pressed, saveChoice, settled, shownTheme } from "../game/theme";
import type { Theme } from "../game/theme";

const listeners = new Set<() => void>();
/** A choice made in this tab that storage would not keep, so it still lasts while the page is open. */
let unkept: { choice: Theme | null } | null = null;
/** Takes down the device and storage listeners; set while anything listens. */
let stop: (() => void) | null = null;

function deviceTheme(): Theme {
  return typeof window !== "undefined" && window.matchMedia?.(DARK_QUERY).matches ? "dark" : "light";
}

function choice(): Theme | null {
  return unkept ? unkept.choice : loadChoice();
}

function current(): Theme {
  return shownTheme(choice(), deviceTheme());
}

/**
 * Puts the choice on the page: data-theme on <html> (none while the site follows the device), and the browser's bar in
 * the theme's paper. Each theme-color tag of the layout's viewport names the device setting it is for; with a choice,
 * both take the chosen theme's paper.
 */
function apply(): void {
  const chosen = choice();
  const root = document.documentElement;
  if (chosen) root.dataset.theme = chosen;
  else delete root.dataset.theme;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const own: Theme = meta.media.includes("dark") ? "dark" : "light";
    meta.content = PALETTES[chosen ?? own].paper;
  }
}

function notify(): void {
  for (const listener of listeners) listener();
}

/** Keeps a choice (or none), on the device if it can, puts it on the page, and tells the listeners. */
function keep(next: Theme | null): void {
  unkept = saveChoice(next) ? null : { choice: next };
  apply();
  notify();
}

/** Drops a choice that has come to match the device, so the site follows the device again. */
function settle(): void {
  const chosen = choice();
  if (chosen !== null && settled(chosen, deviceTheme()) === null) keep(null);
}

function start(): () => void {
  forgetOldPalette();
  settle();
  apply();
  const media = window.matchMedia?.(DARK_QUERY);
  const onDevice = () => {
    settle();
    apply();
    notify();
  };
  // another tab chose (or cleared storage): what it kept now wins over a choice this tab could not keep
  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_KEY && event.key !== null) return;
    unkept = null;
    apply();
    notify();
  };
  media?.addEventListener("change", onDevice);
  window.addEventListener("storage", onStorage);
  return () => {
    media?.removeEventListener("change", onDevice);
    window.removeEventListener("storage", onStorage);
    // nothing on the page shows the theme any more: a choice this tab could not keep goes with it
    unkept = null;
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  stop ??= start();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && stop) {
      stop();
      stop = null;
    }
  };
}

/** The round's button: the other theme, kept unless it is the device's own (pressed in theme.ts). */
function press(): void {
  keep(pressed(choice(), deviceTheme()));
}

/** The store behind useTheme, for its tests: subscribe as React does, read the theme, and press the button. */
export const themeStore = { subscribe, current, press };

/** The theme that shows, and the round button's press. */
export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(subscribe, current, () => "light" as const);
  const onPress = useCallback(() => press(), []);
  return [theme, onPress];
}

/** Keeps the theme up to date on every page (src/app/layout.tsx), the plain pages round the game included. Renders nothing. */
export function ThemeSync(): null {
  useTheme();
  return null;
}
