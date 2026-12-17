"use client";
// The reveal: after the guess, over the globe, never in place of it. The score in large numerals, how far off, the
// span, the clues, Share and "Play a random year"; after a daily, also the countdown to the next one, the streak and
// today's spread (RevealDaily.tsx, Task 10b). Share uses the device's share sheet where there is one, else copies
// (ShareButton.tsx). On a phone (and any screen taller than it is wide) it is a panel
// over the bottom of the screen, where the globe leaves empty room and the bar was; on a wide screen it is a card at
// the right, in the room beside the globe. Either way most of the globe stays in view, and it still turns and names
// countries. "Hide" folds the panel down to its score line, to give the globe back.
//
// On a five-map day (docs/five-map-daily.md, section 5) each map's reveal is this one with a single main button
// (`step`): "Next map (2 of 5)" after maps 1 to 4, "See your day" after the fifth. No Share and no countdown, streak
// or spread there: those come once, on the day card (DayCard.tsx).
//
// Under the span, on every map's reveal, a line across the era's years shows how far off the guess was: the span a
// band, a dot sliding from the guess to it (SlideLine.tsx, Peter's "Animated slide", 5 December 2026).
import { useEffect, useRef, useState } from "react";
import { dailyPath, randomPath } from "../game/eras";
import type { Era } from "../game/eras";
import { offBy, shareText } from "../game/share";
import { spanText, yearText } from "../game/years";
import type { RoundResult } from "../lib/api";
import { device } from "../lib/device";
import { RevealDaily } from "./RevealDaily";
import { ShareButton } from "./ShareButton";
import { SlideLine } from "./SlideLine";
import styles from "./Reveal.module.css";

type Props = {
  result: RoundResult;
  /** The round's era: the share text names an older one and links to its page. */
  era: Era;
  /** The era's first and last years: an older era's share text names them. */
  range: { min: number; max: number };
  /** True in an era with BC years, where an AD year is written "AD 14". */
  bc: boolean;
  /** The daily's number, or null for a random round. */
  number: number | null;
  puzzleId: string;
  /** For a daily, the player's local date it was asked for with (YYYY-MM-DD); null for a random round. */
  day: string | null;
  /** The current daily streak, once known after this result; null until then, and for a random round. */
  streak: number | null;
  onRandom: () => void;
  /** Opens today's maps, once a one-map daily shown is over (the iPhone app, after midnight): in random play's place. */
  onToday?: (() => void) | null;
  /** Move focus to the score when it appears: true right after a guess, false when a played daily opens on it. */
  focus: boolean;
  /** On a map of a five-map day, the one button that goes on through the day, in place of Share and the rest. */
  step?: { label: string; onClick: () => void; busy: boolean } | null;
};

export function Reveal({ result, era, range, bc, number, puzzleId, day, streak, onRandom, onToday = null, focus, step = null }: Props) {
  const [open, setOpen] = useState(true);
  const scoreRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (focus) scoreRef.current?.focus();
  }, [focus]);

  // the share links to the era's own page: its daily, or its random rounds
  const share = () => {
    const path = number === null ? randomPath(era) : dailyPath(era);
    return shareText({ number, distance: result.distance, score: result.score, era, range }, device().siteOrigin() + path);
  };

  // the daily's main action is sharing it; a random round's is the next one
  const primary = number === null ? "random" : "share";

  return (
    <section className={`${styles.panel} ${open ? "" : styles.folded}`} aria-label="Your result" data-panel="">
      <div className={styles.head}>
        <p ref={scoreRef} className={styles.score} tabIndex={-1}>
          {result.score} / 100
        </p>
        {/* the number and "years" kept together, so where the line must break (a 320 px phone) it breaks after "by" */}
        <p className={styles.off}>{offBy(result.distance).replace(/ (?=years?$)/, "\u00a0")}</p>
        <button type="button" className={styles.fold} aria-expanded={open} aria-controls="reveal-body" onClick={() => setOpen((o) => !o)}>
          {open ? "Hide" : "Show"}
        </button>
      </div>
      <div id="reveal-body" className={styles.body} hidden={!open}>
        <p className={styles.span}>
          It was {spanText(result.span.startYear, result.span.endYear, bc)}. You guessed {yearText(result.guess, bc)}.
        </p>
        <SlideLine key={puzzleId} guess={result.guess} span={result.span} distance={result.distance} range={range} animate={focus} />
        {result.clues.length > 0 ? (
          <ul className={styles.clues}>
            {result.clues.map((clue) => (
              <li key={clue}>{clue}</li>
            ))}
          </ul>
        ) : null}
        <p className={styles.hint}>Tap a country to see its name.</p>
        {step === null && number !== null && day !== null ? <RevealDaily puzzleId={puzzleId} day={day} score={result.score} streak={streak} justGuessed={focus} late={onToday !== null} /> : null}
        {step !== null ? (
          <div className={styles.actions}>
            <button type="button" className={styles.primary} onClick={step.onClick} disabled={step.busy} aria-busy={step.busy}>
              {step.label}
            </button>
          </div>
        ) : (
          <div className={styles.actions}>
            <ShareButton label="Share" text={share} className={primary === "share" ? styles.primary : styles.secondary} copyClassName={styles.secondary} />
            <button type="button" className={primary === "random" ? styles.primary : styles.secondary} onClick={onToday ?? onRandom}>
              {onToday ? "Play today’s maps" : "Play a random year"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
