"use client";
// The day card (docs/five-map-daily.md, section 5): after the fifth map of a five-map day, in the reveal's place, and
// what a reload or a later visit opens on once the day is finished. The five's total large, out of 500, with the day's
// score under it (their mean, rounded), both from daySummary; the five scores in a row of five small columns (score
// over a mini bar), then what a daily's reveal adds (RevealDaily.tsx: the countdown, the streak, a milestone, the
// day's spread), Share as its main button, and Play random. It is the reveal's panel (Reveal.module.css): along the bottom on a phone, the card at the right on a wide
// screen, and "Hide" folds it to its score line, to give the globe back. The page still never scrolls.
//
// Share sends the day's text (dayShareText, Peter's look of 10 December 2026): the day's date, the daily's streak and
// average, a coloured square per map and the total, then the address and #globeyear; never a year, a span or a clue.
// The streak and the average are the Stats sheet's, from the stats the round asks for after the fifth guess
// (`streak` and `dailyAverage`); while they are on their way, or when they could not be loaded, the text leaves their
// line out. The card shows the maps in the player's own order, as they played them; the share text's squares go in
// the day's common order (`common`), so the third square is the same map for everyone (docs/five-map-daily.md, "Order
// per player").
//
// On the All eras daily (docs/all-eras-daily.md, section 6) each column is labelled with its map's era in place of
// "Map 1" ("Early modern" on two lines on a narrow phone), a screen reader hears "Map 1, Medieval: 84", and the share
// text puts each map's era mark before its square and links the home page, the All eras daily's own.
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { daySummary } from "../game/day";
import { ERA_NAMES, dailyPath } from "../game/eras";
import type { Daily } from "../game/eras";
import { dayShareText } from "../game/share";
import type { PlayedRound } from "../lib/api";
import { device } from "../lib/device";
import { RevealDaily } from "./RevealDaily";
import { ShareButton } from "./ShareButton";
import styles from "./Reveal.module.css";

type Props = {
  /** The day's rounds, all five, in the player's order, with their results. */
  played: PlayedRound[];
  /** The player's map numbers in the day's common order (DayView's `common`), for the share text; null when not known. */
  common: number[] | null;
  /** The daily: an era's, or "all" for the All eras daily, whose rounds each name their own era. */
  era: Daily;
  /**
   * The player's local date the day was started on (YYYY-MM-DD): the countdown runs to the midnight ending it, and the
   * share text gives it as the day's date.
   */
  day: string;
  /** The current daily streak, once the stats after the day are in; null until then, or when they failed. */
  streak: number | null;
  /** The daily's average over every day played (the Stats sheet's), from the same stats; null as `streak` is. */
  dailyAverage: number | null;
  onRandom: () => void;
  /** Opens today's maps, once the day shown is over (the iPhone app, after midnight): in Play random's place. */
  onToday?: (() => void) | null;
  /** The iPhone app's offer of a daily reminder, under the day's numbers; nothing on the site. */
  offer?: ReactNode;
  /** True right after the day was finished here: the card takes focus, and only then is a milestone reached now. */
  justFinished: boolean;
};

export function DayCard({ played, common, era, day, streak, dailyAverage, onRandom, onToday = null, offer = null, justFinished }: Props) {
  const [open, setOpen] = useState(true);
  const scoreRef = useRef<HTMLParagraphElement>(null);
  const summary = daySummary(played.map((p) => p.result.score));
  const { scores, total, outOf, average } = summary;

  useEffect(() => {
    if (justFinished) scoreRef.current?.focus();
  }, [justFinished]);

  // each map's era, on the All eras daily (each of its rounds names one); null on an era's own day
  const eras = era === "all" && played.every((p) => p.era !== undefined) ? played.map((p) => p.era!) : null;

  // the share links to the daily's own page (the home page, the site's address alone, for All eras); the streak line
  // only once both numbers are in, read when Share is pressed
  const share = () =>
    dayShareText(
      { ...summary, date: day, common, era, eras, daily: streak !== null && dailyAverage !== null ? { streak, average: dailyAverage } : null },
      device().siteOrigin() + (era === "all" ? "" : dailyPath(era)),
    );

  return (
    <section className={`${styles.panel} ${styles.day} ${open ? "" : styles.folded}`} aria-label="Your day" data-panel="">
      <div className={styles.head}>
        {/* focused when the day ends, so a screen reader reads the total and the average together, once */}
        <p ref={scoreRef} className={styles.score} tabIndex={-1}>
          <span aria-hidden="true">
            {total} / {outOf}
          </span>
          <span className={styles.hidden}>{`Total ${total} of ${outOf}, average ${average}`}</span>
        </p>
        <p className={styles.off} aria-hidden="true">
          Average {average} / 100
        </p>
        <button type="button" className={styles.fold} aria-expanded={open} aria-controls="day-body" onClick={() => setOpen((o) => !o)}>
          {open ? "Hide" : "Show"}
        </button>
      </div>
      <div id="day-body" className={styles.body} hidden={!open}>
        <ol className={styles.maps} aria-label="Your scores, map by map">
          {scores.map((score, i) => (
            <li key={i} className={styles.map} data-testid="day-map">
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
        <RevealDaily puzzleId={played[played.length - 1].puzzleId} day={day} score={average} streak={streak} justGuessed={justFinished} late={onToday !== null} />
        {offer}
        <div className={styles.actions}>
          <ShareButton label="Share" text={share} className={styles.primary} copyClassName={styles.secondary} />
          {/* the plan's words, and short, so Share and it keep one row on a 320 px phone */}
          <button type="button" className={styles.secondary} onClick={onToday ?? onRandom}>
            {onToday ? "Play today’s maps" : "Play random"}
          </button>
        </div>
      </div>
    </section>
  );
}
