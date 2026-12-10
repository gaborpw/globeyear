// The site's two themes, light and dark, and which one shows (Peter, 10 December 2026: "get rid of the color change,
// we should just add a dark mode theme"). The site follows the device's setting (prefers-color-scheme), and the round's
// button (ThemeButton.tsx) picks the other theme, a choice kept on this device. A choice is kept only while it differs
// from the device: pressing back to the device's own theme, or the device coming round to the one chosen, drops it, so
// the site follows the device again. The page's colours are in src/app/globals.css, the globe's in palette.ts.
//
// Until that day the header held a palette menu instead, "Ink and wash" or "Old atlas", kept under gy_palette. Ink and
// wash is now the light theme; Old atlas is gone, and its key is removed when seen (forgetOldPalette).
//
// This file reads no DOM at load, so the server, the proxy's policy (THEME_SCRIPT's hash) and the unit tests import it.

export type Theme = "light" | "dark";

/** The localStorage key the player's choice is kept under: "light" or "dark", absent while the site follows the device. */
export const THEME_KEY = "gy_theme";

/** The key the palette menu kept its choice under until 10 December 2026. Nothing reads it. */
export const OLD_PALETTE_KEY = "gy_palette";

/** The media query that says the device is set to dark. */
export const DARK_QUERY = "(prefers-color-scheme: dark)";

export function isTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark";
}

/** The theme that shows: the player's choice, if there is one, else the device's. */
export function shownTheme(choice: Theme | null, device: Theme): Theme {
  return choice ?? device;
}

/** The choice to keep after the button is pressed: the other theme, or none when the other theme is the device's. */
export function pressed(choice: Theme | null, device: Theme): Theme | null {
  const next: Theme = shownTheme(choice, device) === "dark" ? "light" : "dark";
  return next === device ? null : next;
}

/** A choice that has come to match the device is dropped, so the site follows the device again. */
export function settled(choice: Theme | null, device: Theme): Theme | null {
  return choice === device ? null : choice;
}

type Reader = { getItem(key: string): string | null };
type Writer = { setItem(key: string, value: string): void; removeItem(key: string): void };

/**
 * The device's localStorage, or null. Even reading `window.localStorage` can throw (a SecurityError when the browser
 * blocks storage for the site), so it is only ever touched inside a try.
 */
export function deviceStorage(): (Reader & Writer) | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** The choice kept on this device, or null when none is kept, it is not a theme, or storage is blocked. */
export function loadChoice(storage: Reader | null = deviceStorage()): Theme | null {
  try {
    const kept = storage?.getItem(THEME_KEY);
    return isTheme(kept) ? kept : null;
  } catch {
    return null;
  }
}

/**
 * Keeps a choice on this device, or removes it (null). False when storage is blocked or full: then the choice lasts
 * only as long as the page (useTheme.ts).
 */
export function saveChoice(choice: Theme | null, storage: Writer | null = deviceStorage()): boolean {
  try {
    if (!storage) return false;
    if (choice === null) storage.removeItem(THEME_KEY);
    else storage.setItem(THEME_KEY, choice);
    return true;
  } catch {
    return false;
  }
}

/** Removes the palette menu's old key. A storage that refuses is left as it is: nothing reads the key anyway. */
export function forgetOldPalette(storage: Writer | null = deviceStorage()): void {
  try {
    storage?.removeItem(OLD_PALETTE_KEY);
  } catch {
    // blocked storage: the key, if any, stays, unread
  }
}

/**
 * Puts the player's choice on the page before it is first drawn, so a page never shows the other theme first: the root
 * layout writes it into every page's <head>, where it runs before the body is read. It sets data-theme on <html> to a
 * kept choice, which globals.css reads; with none kept, nothing is set and the CSS follows the device's setting. It
 * never throws (storage may be blocked), and it is the same text for every page, so the Content Security Policy allows
 * it by its SHA-256 (THEME_SCRIPT_SHA256 in src/server/security-headers.ts; test/theme.test.ts checks the two agree):
 * a page's prerendered shell is built once, so this script cannot carry a request's nonce.
 */
export const THEME_SCRIPT =
  'try{var t=localStorage.getItem("gy_theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}';
