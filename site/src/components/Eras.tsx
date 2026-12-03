"use client";
// The era picker: a sheet over the game, as How to play and Stats are (a native modal <dialog> named by its heading,
// Tab kept inside it, closed by Close, Escape or a tap outside). It lists every era the data holds, the modern one
// first, each with its years and two links: its daily and its random rounds. The modern daily stays the home page;
// an older era's pages are /era/<era> and /era/<era>/random (src/app/era/). The page it is on is marked as current.
// The round opens it from the era's name under the title, which shows only when the data holds an older era.
import Link from "next/link";
import { useEffect, useRef } from "react";
import type { MouseEvent } from "react";
import { ERA_NAMES, dailyPath, randomPath } from "../game/eras";
import type { Era } from "../game/eras";
import { yearText } from "../game/years";
import type { EraRange } from "../lib/api";
import { keepTabInside } from "./HowToPlay";
import styles from "./Eras.module.css";

type Props = {
  open: boolean;
  onClose: () => void;
  /** The eras the data holds, with their years. */
  eras: EraRange[];
  /** The page's own era and kind, marked as the current page. */
  era: Era;
  kind: "daily" | "random";
};

/** "1945 to 2025", "1000 BC to AD 499". */
function yearsOf({ min, max }: EraRange): string {
  return `${yearText(min, min < 0)} to ${yearText(max, min < 0)}`;
}

export function Eras({ open, onClose, eras, era, kind }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  // a click whose target is the dialog itself landed on its backdrop: the sheet inside fills the dialog's box
  const onClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  return (
    <dialog ref={ref} className={styles.dialog} aria-labelledby="eras-title" onCancel={onClose} onClose={onClose} onClick={onClick} onKeyDown={keepTabInside}>
      <div className={styles.sheet}>
        <h2 id="eras-title" className={styles.title}>
          Eras
        </h2>
        <p>Each era has its own daily map, random rounds and stats.</p>
        <ul className={styles.list}>
          {eras.map((e) => {
            const here = e.era === era;
            return (
              <li key={e.era} className={styles.era}>
                <h3 className={styles.name}>
                  {ERA_NAMES[e.era]} <span className={styles.years}>{yearsOf(e)}</span>
                </h3>
                <div className={styles.links}>
                  <Link
                    href={dailyPath(e.era)}
                    prefetch={false}
                    className={styles.link}
                    aria-label={`Daily, ${ERA_NAMES[e.era]}`}
                    aria-current={here && kind === "daily" ? "page" : undefined}
                    onClick={onClose}
                  >
                    Daily
                  </Link>
                  <Link
                    href={randomPath(e.era)}
                    prefetch={false}
                    className={styles.link}
                    aria-label={`Random, ${ERA_NAMES[e.era]}`}
                    aria-current={here && kind === "random" ? "page" : undefined}
                    onClick={onClose}
                  >
                    Random
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
        <p className={styles.note}>
          Before 1880 the borders come from Cliopatria, which records states only: land where it records none is left
          plain.
        </p>
        <button type="button" className={styles.close} onClick={onClose} autoFocus>
          Close
        </button>
      </div>
    </dialog>
  );
}
