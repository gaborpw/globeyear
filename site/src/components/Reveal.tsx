"use client";
// The reveal: after the guess, over the globe, never in place of it. The score in large numerals, how far off, the
// span, the clues, Share and "Play a random year"; after a daily, also the countdown to the next one, the streak and
// today's spread (RevealDaily.tsx, Task 10b). Share uses the device's share sheet where there is one, else copies
// (ShareButton.tsx). On a phone (and any screen taller than it is wide) it is a panel
// over the bottom of the screen, where the globe leaves empty room and the bar was; on a wide screen it is a card at
// the right, in the room beside the globe. Either way most of the globe stays in view, and it still turns and names
// countries. "Hide" folds the panel down to its score line, to give the globe back.
import { useEffect, useRef, useState } from "react";
import { offBy, shareText } from "../game/share";
import type { RoundResult } from "../lib/api";
import { RevealDaily } from "./RevealDaily";
import { ShareButton } from "./ShareButton";
import styles from "./Reveal.module.css";

type Props = {
  result: RoundResult;
  /** The daily's number, or null for a random round. */
  number: number | null;
  puzzleId: string;
  /** For a daily, the player's local date it was asked for with (YYYY-MM-DD); null for a random round. */
  day: string | null;
  /** The current daily streak, once known after this result; null until then, and for a random round. */
  streak: number | null;
  onRandom: () => void;
  /** Move focus to the score when it appears: true right after a guess, false when a played daily opens on it. */
  focus: boolean;
};

/** "1990", or "1990 to 1991". */
function spanOf({ startYear, endYear }: RoundResult["span"]): string {
  return startYear === endYear ? String(startYear) : `${startYear} to ${endYear}`;
}

export function Reveal({ result, number, puzzleId, day, streak, onRandom, focus }: Props) {
  const [open, setOpen] = useState(true);
  const scoreRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (focus) scoreRef.current?.focus();
  }, [focus]);

  const share = () => shareText({ number, distance: result.distance, score: result.score }, window.location.origin);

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
        {number !== null && day !== null ? <RevealDaily puzzleId={puzzleId} day={day} score={result.score} streak={streak} justGuessed={focus} /> : null}
        <div className={styles.actions}>
          <ShareButton label="Share" text={share} className={primary === "share" ? styles.primary : styles.secondary} copyClassName={styles.secondary} />
          <button type="button" className={primary === "random" ? styles.primary : styles.secondary} onClick={onRandom}>
            Play a random year
          </button>
        </div>
      </div>
    </section>
  );
}
