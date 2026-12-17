"use client";
// How to play: a sheet over the game (design section 11) that opens by itself on a player's first visit, and from the
// "?" button any time. Whether it has been seen is kept on this device (localStorage, gy_seen_howto); when storage is
// blocked it is remembered for as long as the page is open. The All eras daily, the home page since it shipped, has a key
// of its own (gy_seen_howto_all), so every player sees the sheet once more there: what All eras is, and where the
// Modern daily went (docs/all-eras-daily.md, section 5).
//
// It is a native modal <dialog>: the rest of the page is inert while it is open, Escape closes it, and it is named by
// its heading. Tab and Shift+Tab are also kept inside it by hand, so focus never leaves for the browser's own controls.
// A tap outside the sheet (on the dimmed backdrop) closes it too.
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import { BRING_STREAK, device } from "../lib/device";
import styles from "./HowToPlay.module.css";

/** The localStorage key that says How to play has been seen on this device. */
export const SEEN_KEY = "gy_seen_howto";

/** The key that says it has been seen on the All eras daily (the home page): every player sees it there once more. */
export const SEEN_ALL_KEY = "gy_seen_howto_all";

const listeners = new Set<() => void>();
/** The keys seen in this tab when storage would not keep them. */
const seenHere = new Set<string>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => { if (event.key === SEEN_KEY || event.key === SEEN_ALL_KEY || event.key === null) listener(); };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function seen(key: string): boolean {
  if (seenHere.has(key)) return true;
  try {
    return window.localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

/**
 * Marks the sheet seen on this device. Also called when the player signs in (src/components/Account.tsx): a signed-in
 * player has played before, so the sheet does not open by itself for them (Peter, 9 December 2026); it marks both keys,
 * as it goes back to the home page, the All eras daily. `key` is SEEN_KEY unless named.
 */
export function markSeen(key: string = SEEN_KEY): void {
  seenHere.add(key);
  try {
    window.localStorage.setItem(key, "1");
  } catch {
    // storage blocked or full: seenHere keeps it shut for this page
  }
  for (const listener of listeners) listener();
}

/**
 * Whether the sheet has been seen on this device. The server, and the first render after it, say yes, so the page is
 * the same for everyone until it is live; then a first visit opens the sheet.
 */
export function useSeenHowToPlay(key: string = SEEN_KEY): [boolean, () => void] {
  // `key` is SEEN_KEY, or SEEN_ALL_KEY on the All eras daily
  const isSeen = useCallback(() => seen(key), [key]);
  const mark = useCallback(() => markSeen(key), [key]);
  return [useSyncExternalStore(subscribe, isSeen, () => true), mark];
}

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A sheet's onKeyDown: keeps Tab and Shift+Tab inside the dialog, going round from its last control to its first and
 * back. The Stats sheet (Stats.tsx) uses it too.
 */
export function keepTabInside(event: KeyboardEvent<HTMLDialogElement>): void {
  if (event.key !== "Tab") return;
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)];
  if (items.length === 0) return;
  const first = items[0], last = items[items.length - 1];
  const active = document.activeElement;
  if (event.shiftKey && (active === first || !event.currentTarget.contains(active))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (active === last || !event.currentTarget.contains(active))) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * `olderEras` is true when the data holds an older era, which the Change era button then offers (Eras.tsx);
 * `fiveMaps` when today's daily is five maps (docs/five-map-daily.md): the player gets their total out of 500 and
 * their average, which is the day's score, and random play is in sets of five. The game as it is since then, in short
 * lines for a phone (Peter's phone test, 5 December 2026). The round opens the sheet on a first visit only once it
 * knows which (Round.tsx). `allEras` on the All eras daily (docs/all-eras-daily.md): each map's era, and where the
 * Modern daily went. In the iPhone app, which has no addresses to go to, the web address goes, and a line says how a
 * streak comes over from the site.
 */
export function HowToPlay({
  open,
  onClose,
  olderEras = false,
  fiveMaps = false,
  allEras = false,
}: {
  open: boolean;
  onClose: () => void;
  olderEras?: boolean;
  fiveMaps?: boolean;
  allEras?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const app = device().kind === "app";

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  // a click whose target is the dialog itself landed on its backdrop: the sheet inside fills the dialog's box
  const onClick = (event: MouseEvent<HTMLDialogElement>) => { if (event.target === event.currentTarget) onClose(); };

  return (
    // Escape is the browser's own: it fires cancel, then closes the dialog, which fires close a moment later. Both
    // count as closing it, so the sheet is marked seen as soon as Escape is pressed.
    <dialog ref={ref} className={styles.dialog} aria-labelledby="howto-title" onCancel={onClose} onClose={onClose} onClick={onClick} onKeyDown={keepTabInside}>
      <div className={styles.sheet}>
        <h2 id="howto-title" className={styles.title}>How to play</h2>
        {/* Short on purpose: three lines on a five-map day, two on a one-map day, and one more for the older eras (Peter, 9 December 2026). */}
        {allEras ? (
          <>
            <p>Five maps a day, each from one era. Each map says which era it is from: guess a year in that era.</p>
            <p>A guess inside the answer&rsquo;s span of years scores 100. Your day&rsquo;s score is the average of the five. Years before AD 1 are BC.</p>
            <p>The Modern daily, with your streak, is under Change era{app ? "" : ", at globeyear.com/era/modern"}.</p>
          </>
        ) : fiveMaps ? (
          <>
            <p>Five maps a day. Guess the year of each from its borders, scored out of 100.</p>
            <p>A guess inside the answer&rsquo;s span of years scores 100. Your day&rsquo;s score is the average of the five.</p>
            <p>A new day comes at midnight. Random maps come in sets of five.</p>
          </>
        ) : (
          <>
            <p>Guess the year of the map from its borders. One guess, scored out of 100.</p>
            <p>A guess inside the answer&rsquo;s span of years scores 100. A new map comes at midnight.</p>
          </>
        )}
        {olderEras && !allEras ? <p>Older eras: tap Change era. Years before AD 1 are BC.</p> : null}
        {app ? <p>{BRING_STREAK}</p> : null}
        <button type="button" className={styles.close} onClick={onClose} autoFocus>
          Close
        </button>
      </div>
    </dialog>
  );
}
