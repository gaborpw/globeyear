"use client";
// The Stats sheet (design section 10, personal stats only): this browser's player's daily streaks, games played,
// average, best score and spread of scores, with random rounds on a line of their own. Task 10b added the streak rule,
// the streak badges (src/game/milestones.ts), a month calendar of the dailies played (Calendar.tsx) and Share stats.
// It opens over the game from the header, as How to play does (HowToPlay.tsx): a native modal <dialog> named by its
// heading, Tab kept inside it, closed by Close, Escape or a tap outside.
//
// The numbers come from GET /api/stats for the player's own date, through useStats, which the round holds: it asks
// each time the sheet opens and after every guess, so the sheet is right when it is opened straight after one, and the
// reveal reads the current streak from the same answer. Only the latest answer is shown, whichever comes back first.
// The player is the cookie's, so clearing cookies starts the stats again; the sheet says so.
import { useCallback, useEffect, useRef, useState } from "react";
import type { MouseEvent } from "react";
import { fiveMapDailies } from "../game/day";
import { dailyPath } from "../game/eras";
import type { Daily } from "../game/eras";
import { badges, daysToGo, nextMilestone } from "../game/milestones";
import { statsShareText } from "../game/share";
import { dailyTitle } from "../game/years";
import { getStats, localDate } from "../lib/api";
import type { Stats as PlayerStats } from "../lib/api";
import { device, thisDevice } from "../lib/device";
import { Calendar } from "./Calendar";
import { keepTabInside } from "./HowToPlay";
import { ShareButton } from "./ShareButton";
import styles from "./Stats.module.css";

export const STREAK_RULE = "Play the daily before your midnight to keep your streak. Random rounds don't count.";
/** The streak rule once dailies are five maps (docs/five-map-daily.md, section 5; Peter's answer A1). */
export const FIVE_MAP_STREAK_RULE =
  "Finish all five maps of each day's daily to keep your streak. A day you start before midnight can still be finished after it.";
const FAILED = "Can't load your stats. Check your connection and try again.";

/**
 * The player's stats and how asking for them went. `load` asks again; `reset` forgets the numbers held (and any answer
 * still on its way), for after a guess, so nothing reads a streak from before it.
 */
export function useStats(era: Daily = "modern"): { stats: PlayerStats | null; failed: boolean; load: () => void; reset: () => void } {
  const [stats, setStats] = useState<PlayerStats | null>(null);
  const [failed, setFailed] = useState(false);
  // the number of the latest request: an older answer that comes back after it is dropped
  const latest = useRef(0);

  /** Asks for the stats. The answer is shown when it comes, unless a newer request was made meanwhile. */
  const load = useCallback(() => {
    const asked = ++latest.current;
    void getStats(localDate(), era).then(
      (fresh) => {
        if (asked !== latest.current) return;
        setStats(fresh);
        setFailed(false);
      },
      () => {
        if (asked === latest.current) setFailed(true);
      },
    );
  }, [era]);

  const reset = useCallback(() => {
    latest.current++;
    setStats(null);
    setFailed(false);
  }, []);

  return { stats, failed, load, reset };
}

type Props = {
  open: boolean;
  onClose: () => void;
  /** From useStats: the numbers, or null while they load. */
  stats: PlayerStats | null;
  failed: boolean;
  /** Asks for the stats again, from Try again. */
  onRetry: () => void;
  /**
   * The daily whose stats these are, named over them, and its years once known: an era's, or "all", the All eras daily's
   * own (docs/all-eras-daily.md, section 6), named with no years, its random line counting All eras random sets.
   */
  era?: Daily;
  range?: { min: number; max: number };
  /**
   * True on a five-map day's page, or a random set's: the streak rule and Share stats speak of days of five maps, and
   * the random line of sets. They do too once the player has finished a five-map day (fiveMapDailies), so a random
   * round after the day gives the same rule.
   */
  fiveMaps?: boolean;
};

/** "1 game", "2 games". */
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * "Random rounds: 2 played, average 51", or "Random rounds: 0 played" when there is no average. Once random play is in
 * sets of five (`sets`, with the five-map daily) the line counts finished sets, a single round from before being a
 * one-map set: "Random sets: 4 played, average 71".
 */
function randomLine({ played, average }: PlayerStats["random"], sets = false): string {
  return `${sets ? "Random sets" : "Random rounds"}: ${played} played${average === null ? "" : `, average ${average}`}`;
}

function Tile({ label, value }: { label: string; value: number | null }) {
  return (
    <div className={styles.tile}>
      <dt>{label}</dt>
      <dd>
        {value === null ? (
          <>
            <span aria-hidden="true">-</span>
            <span className={styles.hidden}>none yet</span>
          </>
        ) : (
          value
        )}
      </dd>
    </div>
  );
}

/** One column per bucket, 0 to 10 squares, each as tall as its share of the fullest one. */
function Spread({ buckets }: { buckets: number[] }) {
  const most = Math.max(1, ...buckets);
  return (
    <>
      <h3 id="stats-spread" className={styles.heading}>
        Daily scores, in squares out of 10
      </h3>
      <ol className={styles.spread} aria-labelledby="stats-spread">
        {buckets.map((n, squares) => (
          <li key={squares} className={styles.column}>
            <span className={styles.count} aria-hidden="true">
              {n}
            </span>
            <span className={styles.track} aria-hidden="true">
              <span className={n > 0 ? styles.bar : styles.empty} style={{ height: `${(n / most) * 100}%` }} />
            </span>
            <span className={styles.squares} aria-hidden="true">
              {squares}
            </span>
            <span className={styles.hidden}>{`${count(squares, "square", "squares")}: ${count(n, "game", "games")}`}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

/** The four badges, earned ones in ink and the rest faded; the next one says how many days it still needs. */
function Badges({ best, current }: { best: number; current: number }) {
  const next = nextMilestone(best, current);
  return (
    <>
      <h3 id="stats-badges" className={styles.heading}>
        Streak badges
      </h3>
      <ul className={styles.badges} aria-labelledby="stats-badges">
        {badges(best).map(({ days, earned }) => {
          const toGo = !earned && next?.days === days ? daysToGo(next.toGo) : null;
          return (
            <li key={days} className={earned ? styles.earned : styles.unearned} data-earned={earned ? "" : undefined}>
              <span className={styles.badgeDays}>{days}</span>
              <span className={styles.badgeUnit}>days</span>
              {toGo ? <span className={styles.toGo}>{toGo}</span> : null}
              <span className={styles.hidden}>{earned ? ", earned" : toGo ? "" : ", not yet"}</span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function Stats({ open, onClose, stats, failed, onRetry, era = "modern", range, fiveMaps = false }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // Close takes the focus (autoFocus), which scrolls the sheet down to it: the sheet is longer than a phone's
      // screen, so it is put back to its top, where the numbers are
      if (sheetRef.current) sheetRef.current.scrollTop = 0;
    }
    else if (!open && dialog.open) dialog.close();
  }, [open]);


  // a click whose target is the dialog itself landed on its backdrop: the sheet inside fills the dialog's box
  const onClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  let body;
  if (failed) {
    body = (
      <div className={styles.note}>
        <p role="alert">{FAILED}</p>
        <button type="button" className={styles.again} onClick={onRetry}>
          Try again
        </button>
      </div>
    );
  } else if (stats === null) {
    body = (
      <p className={styles.note} role="status">
        Loading your stats.
      </p>
    );
  } else {
    const { daily } = stats;
    const days = fiveMapDailies(fiveMaps, daily.days);
    const share = () =>
      statsShareText(
        { current: daily.current, best: daily.best, played: daily.played, average: daily.average, era, range, days },
        // the All eras daily's page is the home page: the site's address alone, as its day's share text gives it
        device().siteOrigin() + (era === "all" ? "" : dailyPath(era)),
      );
    body = (
      <>
        <h3 className={styles.heading}>{`${dailyTitle(era)} daily`}</h3>
        <dl className={styles.tiles}>
          <Tile label="Played" value={daily.played} />
          <Tile label="Average" value={daily.average} />
          <Tile label="Best score" value={daily.bestScore} />
          <Tile label="Current streak" value={daily.current} />
          <Tile label="Best streak" value={daily.best} />
        </dl>
        <p className={styles.rule}>{days ? FIVE_MAP_STREAK_RULE : STREAK_RULE}</p>
        <Badges best={daily.best} current={daily.current} />
        <h3 className={styles.heading}>Your dailies</h3>
        {/* the player's own date as the stats are drawn: the calendar's last month */}
        <Calendar days={daily.days} today={localDate()} />
        <Spread buckets={daily.buckets} />
        {/* All eras' line counts its own random sets (Peter, 16 December 2026: docs/all-eras-daily.md, section 7) */}
        <p className={styles.random}>{randomLine(stats.random, era === "all" || days)}</p>
        <ShareButton label="Share stats" text={share} className={styles.share} />
      </>
    );
  }

  return (
    // Escape is the browser's own: it fires cancel, then closes the dialog, which fires close a moment later.
    <dialog ref={ref} className={styles.dialog} aria-labelledby="stats-title" onCancel={onClose} onClose={onClose} onClick={onClick} onKeyDown={keepTabInside}>
      <div ref={sheetRef} className={styles.sheet}>
        <h2 id="stats-title" className={styles.title}>
          {`Your stats: ${dailyTitle(era, range)}`}
        </h2>
        {body}
        <p className={styles.kept}>Your progress is kept on this {thisDevice()}.</p>
        <button type="button" className={styles.close} onClick={onClose} autoFocus>
          Close
        </button>
      </div>
    </dialog>
  );
}
