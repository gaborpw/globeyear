"use client";
// The reveal's line (src/game/slide.ts says what it shows, and why): the era's years from end to end, the answer span
// as a band, and a dot that slides from the guess to the band while the label over it counts the years off. A guess
// inside the span sits on the band, "Spot on", and nothing moves. Under prefers-reduced-motion it shows the end at
// once: no slide and no count.
//
// The line is drawn for the eye only (aria-hidden): the reveal already says the guess, the span and the years off in
// words, so a screen reader hears only the era's years the line runs across (lineText). Its places are set
// through the style object, which the Content Security Policy allows (src/server/security-headers.ts); it is only ever
// drawn in the browser, after the guess is stored, so no inline style is written into the HTML.
import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { SLIDE_MS, SPOT_ON, countAt, easeOut, endLabels, lineText, slideAt, slideGeometry, yearsLabel } from "../game/slide";
import type { Range } from "../game/years";
import styles from "./Reveal.module.css";

type Props = {
  guess: number;
  span: { startYear: number; endYear: number };
  /** Years from the guess to the span, from the stored result. */
  distance: number;
  /** The era's first and last years: the line's two ends. */
  range: Range;
  /** Slide right after a guess; a reveal opened later (a played daily) shows the end at once. */
  animate: boolean;
};

const REDUCE = "(prefers-reduced-motion: reduce)";

/** True when the player's device asks for less motion. */
function lessMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(REDUCE).matches;
}

const pct = (share: number) => `${share * 100}%`;

/** The band reaches this far past its span's years each side (Reveal.module.css's .slideBand), so a one-year span shows. */
const BAND_PAD_PX = 3;
/** The dot's radius (.slideDot is 12 px wide). */
const DOT_R_PX = 6;
/** How far short of the span's year the dot stops: just touching the band. */
const STOP_PX = BAND_PAD_PX + DOT_R_PX;

export function SlideLine({ guess, span, distance, range, animate }: Props) {
  const g = slideGeometry(range, span, guess);
  // decided once, when the line first shows: a reveal opened later, a guess inside the span, or a device asking for
  // less motion starts at the end
  const [moves] = useState(() => animate && !g.inside && !lessMotion());
  const [t, setT] = useState(moves ? 0 : 1);

  useEffect(() => {
    if (!moves) return;
    let frame = 0;
    let began: number | null = null;
    const step = (now: number) => {
      began ??= now;
      const done = Math.min(1, (now - began) / SLIDE_MS);
      setT(done);
      if (done < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [moves]);

  const dot = slideAt(g, t);
  const years = g.inside ? 0 : countAt(distance, t);
  const [first, last] = endLabels(range);
  // The dot stops against the band's edge, not on the span's year, so even a band of a pixel or two stays in view; it
  // never goes back past the guess (a guess a year or two off). The ink stroke runs from the guess to the dot.
  const back = STOP_PX * easeOut(t);
  let dotLeft = pct(g.from);
  let gap: CSSProperties | null = null;
  if (g.dir === 1) {
    dotLeft = `max(${pct(g.from)}, calc(${pct(dot)} - ${back}px))`;
    gap = { left: pct(g.from), width: `max(0px, calc(${pct(dot - g.from)} - ${back}px))` };
  } else if (g.dir === -1) {
    dotLeft = `min(${pct(g.from)}, calc(${pct(dot)} + ${back}px))`;
    gap = { right: pct(1 - g.from), width: `max(0px, calc(${pct(g.from - dot)} - ${back}px))` };
  }

  return (
    <div className={styles.slide} data-testid="slide" data-done={t >= 1 ? "true" : "false"}>
      <span className={styles.hidden}>{lineText(range)}</span>
      <div className={styles.slideFigure} aria-hidden="true">
        <span className={styles.slideCount} data-testid="slide-count" style={{ "--at": String((g.from + dot) / 2) } as CSSProperties}>
          {g.inside ? SPOT_ON : yearsLabel(years)}
        </span>
        <span className={styles.slideTrack}>
          <span
            className={styles.slideBand}
            data-testid="slide-band"
            style={{ left: `calc(${pct(g.start)} - ${BAND_PAD_PX}px)`, width: `calc(${pct(g.end - g.start)} + ${2 * BAND_PAD_PX}px)` }}
          />
          {gap === null ? null : (
            <>
              <span className={styles.slideGap} style={gap} />
              <span className={styles.slideGuess} data-testid="slide-guess" style={{ left: pct(g.from) }} />
            </>
          )}
          <span className={g.inside ? styles.slideDotOn : styles.slideDot} data-testid="slide-dot" style={{ left: dotLeft }} />
        </span>
        <span className={styles.slideEnds}>
          <span>{first}</span>
          <span>{last}</span>
        </span>
      </div>
    </div>
  );
}
