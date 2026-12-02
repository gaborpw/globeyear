"use client";
// The reveal: after the guess, over the globe, never in place of it. The score in large numerals, how far off, the
// span, the clues, Share and "Play a random year". On a phone (and any screen taller than it is wide) it is a panel
// over the bottom of the screen, where the globe leaves empty room and the bar was; on a wide screen it is a card at
// the right, in the room beside the globe. Either way most of the globe stays in view, and it still turns and names
// countries. "Hide" folds the panel down to its score line, to give the globe back.
import { useEffect, useRef, useState } from "react";
import { offBy, shareText } from "../game/share";
import type { RoundResult } from "../lib/api";
import styles from "./Reveal.module.css";

type Props = {
  result: RoundResult;
  /** The daily's number, or null for a random round. */
  number: number | null;
  onRandom: () => void;
  /** Move focus to the score when it appears: true right after a guess, false when a played daily opens on it. */
  focus: boolean;
};

/** "1990", or "1990 to 1991". */
function spanOf({ startYear, endYear }: RoundResult["span"]): string {
  return startYear === endYear ? String(startYear) : `${startYear} to ${endYear}`;
}

/**
 * Puts `text` on the clipboard. The Clipboard API first; where it is missing or refused (an older browser, a page not
 * served over https), the old way, through a hidden text box. False when neither worked.
 */
async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      area.remove();
    }
  }
}

export function Reveal({ result, number, onRandom, focus }: Props) {
  const [open, setOpen] = useState(true);
  const [shared, setShared] = useState<"Share" | "Copied" | "Could not copy">("Share");
  const scoreRef = useRef<HTMLParagraphElement>(null);
  const timer = useRef<number>(0);

  useEffect(() => {
    if (focus) scoreRef.current?.focus();
  }, [focus]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onShare = async () => {
    const ok = await copy(shareText({ number, distance: result.distance, score: result.score }, window.location.origin));
    setShared(ok ? "Copied" : "Could not copy");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setShared("Share"), 2500);
  };

  // the daily's main action is sharing it; a random round's is the next one
  const primary = number === null ? "random" : "share";

  return (
    <section className={`${styles.panel} ${open ? "" : styles.folded}`} aria-label="Your result">
      <div className={styles.head}>
        <p ref={scoreRef} className={styles.score} tabIndex={-1}>
          {result.score} / 100
        </p>
        <p className={styles.off}>{offBy(result.distance)}</p>
        <button type="button" className={styles.fold} aria-expanded={open} aria-controls="reveal-body" onClick={() => setOpen((o) => !o)}>
          {open ? "Hide" : "Show"}
        </button>
      </div>
      <div id="reveal-body" className={styles.body} hidden={!open}>
        <p className={styles.span}>
          It was {spanOf(result.span)}. You guessed {result.guess}.
        </p>
        {result.clues.length > 0 ? (
          <ul className={styles.clues}>
            {result.clues.map((clue) => (
              <li key={clue}>{clue}</li>
            ))}
          </ul>
        ) : null}
        <p className={styles.hint}>Tap a country to see its name.</p>
        <div className={styles.actions}>
          <button type="button" className={primary === "share" ? styles.primary : styles.secondary} onClick={onShare} aria-live="polite">
            {shared}
          </button>
          <button type="button" className={primary === "random" ? styles.primary : styles.secondary} onClick={onRandom}>
            Play a random year
          </button>
        </div>
      </div>
    </section>
  );
}
