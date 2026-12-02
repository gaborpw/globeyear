"use client";
// The year control: a slider over the era's range and a number box, kept in step (design section 7). The slider is for
// a thumb, the box for typing. The box is plain text with a numeric keypad (inputmode), not type="number", so what the
// player types reaches parseYear as typed: a number input would quietly take "19.5" or "1e3", or give "" for text.
// The box's text is the guess; the slider follows it whenever it reads as a year.
import type { ChangeEvent } from "react";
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
  return (
    <div className={styles.picker}>
      <input
        className={styles.slider}
        type="range"
        min={range.min}
        max={range.max}
        step={1}
        value={year}
        disabled={disabled}
        aria-label="Year"
        onChange={(e: ChangeEvent<HTMLInputElement>) => onYear(Number(e.target.value))}
      />
      <input
        className={styles.box}
        type="text"
        inputMode="numeric"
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
