"use client";
// The set card (docs/five-map-daily.md, section 5, "Random sets"): after the fifth map of a random set, in the reveal's
// place. As the day card (DayCard.tsx) is for a five-map day, without what only a daily has (the countdown, the streak
// and the spread): the set's total large, out of 500, with its average out of 100 under it, both from daySummary
// (Peter, 5 December 2026: "shows your total score and average"), the five scores in a row of five small columns (score over a mini bar), then
// Share as its main button and Play again. It is the reveal's panel (Reveal.module.css): along the bottom on a phone,
// the card at the right on a wide screen, and "Hide" folds it to its score line. The page still never scrolls.
//
// Share sends the set's text (setShareText): the day's look (Peter, 10 December 2026) with "Random set" in place of the
// date and no streak line, a coloured square per map and the total, then the address and #globeyear; never a year, a
// span or a clue.
//
// An All eras set (Peter, 16 December 2026, docs/all-eras-daily.md, section 7) labels each column with its map's era, as
// the All eras day card does, and its text marks each square with its era and links /random.
import { useEffect, useRef, useState } from "react";
import { daySummary } from "../game/day";
import { ERA_NAMES, randomPath } from "../game/eras";
import type { Daily } from "../game/eras";
import { setShareText } from "../game/share";
import type { PlayedRound } from "../lib/api";
import { device } from "../lib/device";
import { ShareButton } from "./ShareButton";
import styles from "./Reveal.module.css";

type Props = {
  /** The set's rounds, all five, in order, with their results. */
  played: PlayedRound[];
  /** The set's era, or "all" for an All eras set, whose rounds each name their own era. */
  era: Daily;
  /** Starts a new set in place of this one. */
  onAgain: () => void;
  /** True right after the set was finished here: the card takes focus. */
  justFinished: boolean;
};

export function SetCard({ played, era, onAgain, justFinished }: Props) {
  const [open, setOpen] = useState(true);
  const scoreRef = useRef<HTMLParagraphElement>(null);
  const summary = daySummary(played.map((p) => p.result.score));
  const { scores, total, outOf, average } = summary;

  useEffect(() => {
    if (justFinished) scoreRef.current?.focus();
  }, [justFinished]);

  // an All eras set's maps' eras, in the set's order, for the columns' labels and the text's marks
  const eras = era === "all" && played.every((p) => p.era !== undefined) ? played.map((p) => p.era!) : null;

  // the era's own random address, the modern one's /era/modern/random too, and /random for an All eras set
  const share = () => setShareText({ ...summary, era, eras }, device().siteOrigin() + randomPath(era));

  return (
    <section className={`${styles.panel} ${styles.day} ${open ? "" : styles.folded}`} aria-label="Your set" data-panel="">
      <div className={styles.head}>
        {/* focused when the set ends, so a screen reader reads the total and the average together, once */}
        <p ref={scoreRef} className={styles.score} tabIndex={-1}>
          <span aria-hidden="true">
            {total} / {outOf}
          </span>
          <span className={styles.hidden}>{`Total ${total} of ${outOf}, average ${average}`}</span>
        </p>
        <p className={styles.off} aria-hidden="true">
          Average {average} / 100
        </p>
        <button type="button" className={styles.fold} aria-expanded={open} aria-controls="set-body" onClick={() => setOpen((o) => !o)}>
          {open ? "Hide" : "Show"}
        </button>
      </div>
      <div id="set-body" className={styles.body} hidden={!open}>
        <ol className={styles.maps} aria-label="Your scores, map by map">
          {scores.map((score, i) => (
            <li key={i} className={styles.map} data-testid="set-map">
              <span className={styles.mapScore} aria-hidden="true">
                {score}
              </span>
              <span className={styles.mapTrack} aria-hidden="true">
                <span className={styles.mapBar} style={{ height: `${Math.max(2, score)}%` }} />
              </span>
              <span className={eras ? `${styles.mapLabel} ${styles.mapEra}` : styles.mapLabel} aria-hidden="true">
                {eras ? ERA_NAMES[eras[i]] : `Map ${i + 1}`}
              </span>
              <span className={styles.hidden}>{eras ? `Map ${i + 1}, ${ERA_NAMES[eras[i]]}: ${score}` : `Map ${i + 1}: ${score}`}</span>
            </li>
          ))}
        </ol>
        <div className={styles.actions}>
          <ShareButton label="Share" text={share} className={styles.primary} copyClassName={styles.secondary} />
          <button type="button" className={styles.secondary} onClick={onAgain}>
            Play again
          </button>
        </div>
      </div>
    </section>
  );
}
