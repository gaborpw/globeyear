"use client";
// The year control: a slider over the era's range and a number box, kept in step (design section 7). The slider is for
// a thumb, the box for typing. The box is plain text with a numeric keypad (inputmode), not type="number", so what the
// player types reaches parseYear as typed: a number input would quietly take "19.5" or "1e3", or give "" for text.
// The box's text is the guess; the slider follows it whenever it reads as a year.
//
// In an era with BC years (the ancient one) the box takes "200 BC" or "AD 14" (src/game/yearInput.ts), so it offers
// the full keyboard rather than the numeric keypad, which has no letters and, on iOS, no minus sign. The slider has no
// place for year 0 there (toSlider in src/game/years.ts), and says each year as the page writes it ("200 BC").
import type { ChangeEvent } from "react";
import { fromSlider, toSlider, yearText } from "../game/years";
import styles from "./YearPicker.module.css";

type Props = {
  range: { min: number; max: number };
  /** What the number box holds, as typed. */
  text: string;
  /** Where the slider sits. */
  year: number;
  onText: (text: string) => void;
  onYear: (year: number) => void;
  /** The id of the message that explains a refused year, while there is one. */
  messageId?: string;
  disabled?: boolean;
};

export function YearPicker({ range, text, year, onText, onYear, messageId, disabled }: Props) {
  const bc = range.min < 0;
  return (
    <div className={styles.picker}>
      <input
        className={styles.slider}
        type="range"
        min={toSlider(range.min, range)}
        max={toSlider(range.max, range)}
        step={1}
        value={toSlider(year, range)}
        disabled={disabled}
        aria-label="Year"
        aria-valuetext={bc ? yearText(year, true) : undefined}
        onChange={(e: ChangeEvent<HTMLInputElement>) => onYear(fromSlider(Number(e.target.value), range))}
      />
      <input
        className={bc ? `${styles.box} ${styles.wide}` : styles.box}
        type="text"
        inputMode={bc ? "text" : "numeric"}
        enterKeyHint="go"
        autoComplete="off"
        spellCheck={false}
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
