"use client";
// How to play: a sheet over the game (design section 11) that opens by itself on a player's first visit, and from the
// "?" button any time. Whether it has been seen is kept on this device (localStorage, gy_seen_howto); when storage is
// blocked it is remembered for as long as the page is open.
//
// It is a native modal <dialog>: the rest of the page is inert while it is open, Escape closes it, and it is named by
// its heading. Tab and Shift+Tab are also kept inside it by hand, so focus never leaves for the browser's own controls.
// A tap outside the sheet (on the dimmed backdrop) closes it too.
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import styles from "./HowToPlay.module.css";

/** The localStorage key that says How to play has been seen on this device. */
export const SEEN_KEY = "gy_seen_howto";

const listeners = new Set<() => void>();
/** Seen in this tab when storage would not keep it. */
let seenHere = false;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => { if (event.key === SEEN_KEY || event.key === null) listener(); };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function seen(): boolean {
  if (seenHere) return true;
  try {
    return window.localStorage.getItem(SEEN_KEY) !== null;
  } catch {
    return false;
  }
}

function markSeen(): void {
  seenHere = true;
  try {
    window.localStorage.setItem(SEEN_KEY, "1");
  } catch {
    // storage blocked or full: seenHere keeps it shut for this page
  }
  for (const listener of listeners) listener();
}

/**
 * Whether the sheet has been seen on this device. The server, and the first render after it, say yes, so the page is
 * the same for everyone until it is live; then a first visit opens the sheet.
 */
export function useSeenHowToPlay(): [boolean, () => void] {
  // markSeen is a module function, the same on every render
  return [useSyncExternalStore(subscribe, seen, () => true), markSeen];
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
 * knows which (Round.tsx).
 */
export function HowToPlay({ open, onClose, olderEras = false, fiveMaps = false }: { open: boolean; onClose: () => void; olderEras?: boolean; fiveMaps?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);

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
        <p>The globe shows the world&rsquo;s borders as they were in one year. Turn it, zoom in, and read the names.</p>
        {fiveMaps ? (
          <>
            <p>Five maps a day. Guess the year of each: one guess per map, scored out of 100.</p>
            <p>The answer is a span of years: the borders stayed the same all through it. A guess inside the span scores 100.</p>
            <p>After the fifth map you get your total out of 500, and your average, which is your day&rsquo;s score.</p>
            <p>A new day of five comes at midnight. Random maps come in sets of five, any time.</p>
          </>
        ) : (
          <>
            <p>Guess the year. You get one guess, scored out of 100.</p>
            <p>The answer is a span of years: the borders on the globe stayed the same all through it. A guess inside the span scores 100.</p>
            <p>A new daily map comes at midnight. Random years are there any time.</p>
          </>
        )}
        {olderEras ? (
          <p>
            For older maps, tap Change era: each era has its own daily. Years before AD 1 are BC: type 200 BC, or use the
            slider.
          </p>
        ) : null}
        <button type="button" className={styles.close} onClick={onClose} autoFocus>
          Close
        </button>
      </div>
    </dialog>
  );
}
