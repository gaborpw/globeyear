"use client";
// The round's theme button (Peter, 10 December 2026: "get rid of the color change, we should just add a dark mode
// theme"), first of the header's tools, where the palette menu was: a round 44 px button like Stats and How to play
// beside it. The site follows the device's light or dark setting; a press picks the other theme, and a press back to
// the device's own keeps nothing, so the site follows the device again (src/game/theme.ts, useTheme.ts).
//
// A toggle button: "Dark theme" to a screen reader, pressed while the dark theme shows. It shows the moon in the light
// theme and the sun in the dark one, the theme a press gives. Which icon shows is up to the CSS (globals.css sets
// --in-light and --in-dark with the theme's colours), so it is right from the page's first paint, before this
// component runs; aria-pressed follows once it does.
import { useTheme } from "./useTheme";
import styles from "./Round.module.css";

/** The button's name to a screen reader, and its tooltip. */
export const THEME_LABEL = "Dark theme";

export function ThemeButton({ className }: { className?: string }) {
  const [theme, press] = useTheme();
  return (
    <button type="button" className={className} aria-label={THEME_LABEL} aria-pressed={theme === "dark"} title={THEME_LABEL} onClick={press}>
      {/* a crescent moon */}
      <svg className={styles.moon} viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">
        <path d="M17.5 10.7A7.5 7.5 0 1 1 9.3 2.5a5.8 5.8 0 0 0 8.2 8.2z" fill="currentColor" />
      </svg>
      {/* a sun: a disc and eight rays */}
      <svg className={styles.sun} viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">
        <circle cx="10" cy="10" r="3.6" fill="currentColor" />
        <path
          d="M10 1.8v2.4M10 15.8v2.4M1.8 10h2.4M15.8 10h2.4M4.2 4.2l1.7 1.7M14.1 14.1l1.7 1.7M4.2 15.8l1.7-1.7M14.1 5.9l1.7-1.7"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}
