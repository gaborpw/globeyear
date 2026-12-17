"use client";
// What the reveal adds after a daily (Task 10b): when the next puzzle comes, the streak to keep, a new streak
// milestone, and today's spread: how many of today's players the player beat, and behind "Show how everyone did", today's
// average and a small bar for each number of squares.
//
// The spread is asked for here, and this part is only drawn once the guess is stored (the reveal exists only with a
// result), so it is never asked for before: the API would answer not_found anyway. Under five counted players it says
// so in a plain note (FEW_PLAYERS) and shows no numbers (src/server/spread.ts says what is counted, and why).
import { useEffect, useState } from "react";
import { nextPuzzleText, untilNextMinute } from "../game/countdown";
import { reachedMilestone } from "../game/milestones";
import { squares } from "../game/score";
import { getSpread } from "../lib/api";
import type { Spread } from "../lib/api";
import { device } from "../lib/device";
import styles from "./Reveal.module.css";

type Props = {
  puzzleId: string;
  /** The player's local date the daily was asked for with (YYYY-MM-DD): the countdown runs to the midnight ending it. */
  day: string;
  score: number;
  /** The current daily streak, once the stats after this guess are in; null until then. */
  streak: number | null;
  /** True right after a guess made here: only then is a milestone reached now. */
  justGuessed: boolean;
  /** True once the day shown is over and today's can be played from here (the iPhone app's day card). */
  late?: boolean;
};

/** "Next puzzle in 5h 12m", counted to the player's own midnight that ends the daily's date, changing each minute. */
function NextPuzzle({ day }: { day: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    // wake at the start of each minute, when the text can change
    const tick = () => {
      const at = new Date();
      setNow(at);
      timer = window.setTimeout(tick, untilNextMinute(at) + 50);
    };
    timer = window.setTimeout(tick, untilNextMinute(new Date()) + 50);
    return () => window.clearTimeout(timer);
  }, []);
  return <p className={styles.next}>{nextPuzzleText(now, day, device().kind === "web")}</p>;
}

/**
 * Under five counted players today. A plain note, in words for a player who is early, not a refusal (Peter's phone
 * test, 5 December 2026: "Not enough players yet today" in bold read like an error), and short, so it keeps to a line
 * or two on a 320 px phone.
 */
export const FEW_PLAYERS = "Everyone’s scores show once a few more have played.";

/** "1 player", "2 players". */
const players = (n: number) => `${n} ${n === 1 ? "player" : "players"}`;

function TodaySpread({ spread, score, late }: { spread: Spread; score: number; late: boolean }) {
  const [open, setOpen] = useState(false);
  if (spread.beaten === null || spread.average === null) {
    return <p className={styles.few}>{FEW_PLAYERS}</p>;
  }
  const most = Math.max(1, ...spread.buckets);
  const mine = squares(score);
  return (
    <div className={styles.today}>
      <p className={styles.beaten}>You scored higher than {spread.beaten}% of {late ? "yesterday" : "today"}&apos;s players</p>
      <button type="button" className={styles.everyone} aria-expanded={open} aria-controls="reveal-everyone" onClick={() => setOpen((o) => !o)}>
        {open ? "Hide how everyone did" : "Show how everyone did"}
      </button>
      <div id="reveal-everyone" hidden={!open}>
        <p className={styles.average}>{late ? "Yesterday" : "Today"}&apos;s average: {spread.average}</p>
        <ol className={styles.bars} aria-label={`${late ? "Yesterday" : "Today"}'s scores, in squares out of 10`}>
          {spread.buckets.map((n, i) => (
            <li key={i} className={styles.barColumn}>
              <span className={styles.barTrack} aria-hidden="true">
                <span className={i === mine ? styles.barMine : styles.bar} style={{ height: `${(n / most) * 100}%` }} />
              </span>
              <span className={styles.barLabel} aria-hidden="true">
                {i}
              </span>
              <span className={styles.hidden}>{`${i} ${i === 1 ? "square" : "squares"}: ${players(n)}${i === mine ? ", yours" : ""}`}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

export function RevealDaily({ puzzleId, day, score, streak, justGuessed, late = false }: Props) {
  const [spread, setSpread] = useState<Spread | null>(null);

  useEffect(() => {
    let cancelled = false;
    getSpread(puzzleId).then(
      (fresh) => {
        if (!cancelled) setSpread(fresh);
      },
      () => {
        // the spread is extra: without it the reveal is still whole, so a failure shows nothing
      },
    );
    return () => {
      cancelled = true;
    };
  }, [puzzleId]);

  const milestone = justGuessed && streak !== null ? reachedMilestone(streak) : null;

  return (
    <>
      {milestone !== null ? <p className={styles.milestone}>New streak: {milestone} days</p> : null}
      <NextPuzzle day={day} />
      {streak !== null && streak > 0 ? <p className={styles.keep}>{late ? "Play today’s maps" : "Come back tomorrow"} to keep your {streak}-day streak</p> : null}
      {spread ? <TodaySpread spread={spread} score={score} late={late} /> : null}
    </>
  );
}
