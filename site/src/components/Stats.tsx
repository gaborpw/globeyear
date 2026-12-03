"use client";
// The Stats sheet (design section 10, personal stats only): this browser's player's daily streaks, games played,
// average and spread of scores, with random rounds on a line of their own. It opens over the game from the header,
// as How to play does (HowToPlay.tsx): a native modal <dialog> named by its heading, Tab kept inside it, closed by
// Close, Escape or a tap outside.
//
// The numbers come from GET /api/stats for the player's own date. They are asked for each time the sheet opens, and
// again after every guess (the round bumps `refresh`), so the sheet is right when it is opened straight after one.
// Only the latest answer is shown, whichever comes back first. The player is the cookie's, so clearing cookies starts
// the stats again; the sheet says so.
import { useCallback, useEffect, useRef, useState } from "react";
import type { MouseEvent } from "react";
import { getStats, localDate } from "../lib/api";
import type { Stats as PlayerStats } from "../lib/api";
import { keepTabInside } from "./HowToPlay";
import styles from "./Stats.module.css";

export const KEPT_HERE = "Your progress is kept on this browser.";
const FAILED = "Can't load your stats. Check your connection and try again.";

type Props = {
  open: boolean;
  onClose: () => void;
  /** Goes up by one after each guess: the stats are fetched again then, open or not. */
  refresh: number;
};

/** "1 game", "2 games". */
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "Random rounds: 2 played, average 51", or "Random rounds: 0 played" when there is no average. */
function randomLine({ played, average }: PlayerStats["random"]): string {
  return `Random rounds: ${played} played${average === null ? "" : `, average ${average}`}`;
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

export function Stats({ open, onClose, refresh }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [stats, setStats] = useState<PlayerStats | null>(null);
  const [failed, setFailed] = useState(false);
  // the number of the latest request: an older answer that comes back after it is dropped
  const latest = useRef(0);

  /** Asks for the stats. The answer is shown when it comes, unless a newer request was made meanwhile. */
  const load = useCallback(() => {
    const asked = ++latest.current;
    void getStats(localDate()).then(
      (fresh) => {
        if (asked !== latest.current) return;
        setStats(fresh);
        setFailed(false);
      },
      () => {
        if (asked === latest.current) setFailed(true);
      },
    );
  }, []);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  // fresh numbers each time the sheet opens, and after each guess
  useEffect(() => {
    if (open) load();
  }, [open, load]);
  useEffect(() => {
    if (refresh > 0) load();
  }, [refresh, load]);

  // a click whose target is the dialog itself landed on its backdrop: the sheet inside fills the dialog's box
  const onClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  let body;
  if (failed) {
    body = (
      <div className={styles.note}>
        <p role="alert">{FAILED}</p>
        <button type="button" className={styles.again} onClick={load}>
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
    body = (
      <>
        <h3 className={styles.heading}>Daily puzzle</h3>
        <dl className={styles.tiles}>
          <Tile label="Played" value={daily.played} />
          <Tile label="Average" value={daily.average} />
          <Tile label="Current streak" value={daily.current} />
          <Tile label="Best streak" value={daily.best} />
        </dl>
        <Spread buckets={daily.buckets} />
        <p className={styles.random}>{randomLine(stats.random)}</p>
      </>
    );
  }

  return (
    // Escape is the browser's own: it fires cancel, then closes the dialog, which fires close a moment later.
    <dialog ref={ref} className={styles.dialog} aria-labelledby="stats-title" onCancel={onClose} onClose={onClose} onClick={onClick} onKeyDown={keepTabInside}>
      <div className={styles.sheet}>
        <h2 id="stats-title" className={styles.title}>
          Your stats
        </h2>
        {body}
        <p className={styles.kept}>{KEPT_HERE}</p>
        <button type="button" className={styles.close} onClick={onClose} autoFocus>
          Close
        </button>
      </div>
    </dialog>
  );
}
