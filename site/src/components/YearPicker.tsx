"use client";
// The year control: a slider over the era's range and a number box, kept in step (design section 7). The slider is for
// a thumb, the box for typing. The box is plain text with a numeric keypad (inputmode), not type="number", so what the
// player types reaches parseYear as typed: a number input would quietly take "19.5" or "1e3", or give "" for text.
// The box's text is the guess; the slider follows it whenever it reads as a year.
//
// In an era with BC years (the ancient one) the box takes "200 BC" or "AD 14" (src/game/yearInput.ts), so it offers
// the full keyboard rather than the numeric keypad, which has no letters and, on iOS, no minus sign. The slider has no
// place for year 0 there (toSlider in src/game/years.ts), and says each year as the page writes it ("200 BC").
//
// A round starts with no year (Peter's phone test, 9 December 2026: the slider and box started on the middle of the
// era, and Guess pressed without looking averaged 61 out of 100, once 100). Until the player picks one the box is empty,
// showing "Year", and the slider has a hollow thumb where it rests (the middle, at the start of a round) and says "No
// year picked" to a screen reader. Moving it, an arrow key, or a tap on it picks a year: the tap counts even where the
// thumb already is, since a range input reports no change for a tap that leaves its value as it was (and on iOS a tap
// on the track does not move it). Emptying the box takes the year away again: the box's text is the guess.
import type { ChangeEvent, MouseEvent } from "react";
import { fromSlider, toSlider, yearText } from "../game/years";
import styles from "./YearPicker.module.css";

type Props = {
  range: { min: number; max: number };
  /** What the number box holds, as typed: "" until a year is picked. */
  text: string;
  /** Where the slider sits; before a year is picked, where it rests. */
  year: number;
  onText: (text: string) => void;
  onYear: (year: number) => void;
  /** The id of the message that explains a refused year, while there is one. */
  messageId?: string;
  disabled?: boolean;
};

/** What the slider says to a screen reader before a year is picked. */
const NO_YEAR = "No year picked";

export function YearPicker({ range, text, year, onText, onYear, messageId, disabled }: Props) {
  const bc = range.min < 0;
  const picked = text.trim() !== "";
  return (
    <div className={styles.picker}>
      <input
        className={picked ? styles.slider : `${styles.slider} ${styles.unset}`}
        type="range"
        min={toSlider(range.min, range)}
        max={toSlider(range.max, range)}
        step={1}
        value={toSlider(year, range)}
        disabled={disabled}
        aria-label="Year"
        aria-valuetext={!picked ? NO_YEAR : bc ? yearText(year, true) : undefined}
        onChange={(e: ChangeEvent<HTMLInputElement>) => onYear(fromSlider(Number(e.target.value), range))}
        // after a drag the year is picked already, and this sets the same one again
        onClick={(e: MouseEvent<HTMLInputElement>) => { if (!picked) onYear(fromSlider(Number(e.currentTarget.value), range)); }}
      />
      <input
        className={bc ? `${styles.box} ${styles.wide}` : styles.box}
        type="text"
        inputMode={bc ? "text" : "numeric"}
        enterKeyHint="go"
        autoComplete="off"
        spellCheck={false}
        placeholder="Year"
        value={text}
        disabled={disabled}
        aria-label="Year"
        aria-invalid={messageId ? true : undefined}
        aria-describedby={messageId}
        onChange={(e: ChangeEvent<HTMLInputElement>) => onText(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
      />
    </div>
  );
}
