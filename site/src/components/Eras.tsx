"use client";
// The era picker: a sheet over the game, as How to play and Stats are (a native modal <dialog> named by its heading,
// Tab kept inside it, closed by Close, Escape or a tap outside). It lists every era the data holds, the modern one
// first, each with its years and two links: its daily and its random rounds, at /era/<era> and /era/<era>/random
// (src/app/era/), the modern era's too (/era/modern, docs/all-eras-daily.md, section 5). The page it is on is marked as
// current, by its era and kind, whatever its address.
// The round opens it from its Change era button, which shows only when the data holds an older era. Its first entry is
// All eras (docs/all-eras-daily.md, sections 4, 5 and 7): its daily, the home page, five maps a day each from one era,
// and its random sets at /random, five maps each from one era (Peter, 16 December 2026).
import Link from "next/link";
import { useEffect, useRef } from "react";
import type { MouseEvent } from "react";
import { ERA_NAMES, dailyPath, randomPath } from "../game/eras";
import type { Daily } from "../game/eras";
import { eraTitle } from "../game/years";
import type { EraRange } from "../lib/api";
import { keepTabInside } from "./HowToPlay";
import styles from "./Eras.module.css";

type Props = {
  open: boolean;
  onClose: () => void;
  /** The eras the data holds, with their years. */
  eras: EraRange[];
  /** The page's own daily (an era, or "all" for the All eras daily) and kind, marked as the current page. */
  era: Daily;
  kind: "daily" | "random";
};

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
          <li className={styles.era}>
            <div>
              <h3 className={styles.name}>All eras</h3>
              <p className={styles.about}>Five maps, each from one era.</p>
            </div>
            <div className={styles.links}>
              <Link
                href={dailyPath("all")}
                prefetch={false}
                className={styles.link}
                aria-label="Daily, All eras"
                aria-current={era === "all" && kind === "daily" ? "page" : undefined}
                onClick={onClose}
              >
                Daily
              </Link>
              <Link
                href={randomPath("all")}
                prefetch={false}
                className={styles.link}
                aria-label="Random, All eras"
                aria-current={era === "all" && kind === "random" ? "page" : undefined}
                onClick={onClose}
              >
                Random
              </Link>
            </div>
          </li>
          {eras.map((e) => {
            const here = e.era === era;
            return (
              <li key={e.era} className={styles.era}>
                <h3 className={styles.name}>{eraTitle(e.era, e)}</h3>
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
