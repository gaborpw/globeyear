"use client";
// The month calendar of the player's dailies in the Stats sheet (Task 10b). Each day played shows its score as a small
// number on a shade that deepens with the squares it filled; a day not played is plain. Arrows move a month at a
// time, back to the first month played and on to the player's own month, where it opens.
//
// It is a table: a caption names the month, the column headers the days of the week, and each played day is labelled
// for a screen reader ("3 December: 86, off by 6 years", or "4 December: average 74 of 5 maps" for a five-map day).
// The arrows are buttons, so a keyboard moves between months with Tab and Enter; a button at its end is disabled. The
// days are the results' own local dates (GET /api/stats); a five-map day's score is its average, its date the day's.
import { useState } from "react";
import { addMonths, dayLabel, monthBefore, monthGrid, monthOf, monthTitle } from "../game/calendar";
import type { Month } from "../game/calendar";
import { squares } from "../game/score";
import type { Stats } from "../lib/api";
import styles from "./Calendar.module.css";

type Day = Stats["daily"]["days"][number];

const WEEKDAYS = [
  ["M", "Monday"],
  ["T", "Tuesday"],
  ["W", "Wednesday"],
  ["T", "Thursday"],
  ["F", "Friday"],
  ["S", "Saturday"],
  ["S", "Sunday"],
];

/** The shade class for a day that filled `n` of the ten squares. */
const shade = (n: number) => styles[`s${Math.min(10, Math.max(0, n))}`];

const pad = (n: number) => String(n).padStart(2, "0");

/** The "YYYY-MM-DD" of day `day` of month `m`. */
const dateIn = (m: Month, day: number) => `${String(m.year).padStart(4, "0")}-${pad(m.month)}-${pad(day)}`;

export function Calendar({ days, today }: { days: Day[]; today: string }) {
  const last = monthOf(today);
  // the first month played, or this month when nothing is (or a day is somehow after today's month)
  const first = days.length > 0 && monthBefore(monthOf(days[0].date), last) ? monthOf(days[0].date) : last;
  const [shown, setShown] = useState<Month>(last);
  // a day played twice (a change of time zone) shows the later daily, the last in the list
  const byDate = new Map(days.map((d) => [d.date, d]));

  const atFirst = !monthBefore(first, shown);
  const atLast = !monthBefore(shown, last);

  return (
    <div className={styles.calendar}>
      <div className={styles.head}>
        <button type="button" className={styles.arrow} aria-label="Previous month" disabled={atFirst} onClick={() => setShown((m) => addMonths(m, -1))}>
          <span aria-hidden="true">‹</span>
        </button>
        <p className={styles.month} aria-live="polite">
          {monthTitle(shown)}
        </p>
        <button type="button" className={styles.arrow} aria-label="Next month" disabled={atLast} onClick={() => setShown((m) => addMonths(m, 1))}>
          <span aria-hidden="true">›</span>
        </button>
      </div>
      <table className={styles.grid}>
        <caption className={styles.hidden}>{`Your dailies in ${monthTitle(shown)}`}</caption>
        <thead>
          <tr>
            {WEEKDAYS.map(([letter, name]) => (
              <th key={name} scope="col" abbr={name}>
                {letter}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthGrid(shown).map((week, w) => (
            <tr key={w}>
              {week.map((day, i) => {
                if (day === null) return <td key={i} />;
                const played = byDate.get(dateIn(shown, day));
                if (!played) {
                  return (
                    <td key={i} className={styles.plain}>
                      <span className={styles.date}>{day}</span>
                    </td>
                  );
                }
                return (
                  <td key={i} className={`${styles.played} ${shade(squares(played.score))}`} aria-label={dayLabel(played.date, played.score, played.distance, played.maps)}>
                    <span className={styles.date} aria-hidden="true">
                      {day}
                    </span>
                    <span className={styles.score} aria-hidden="true">
                      {played.score}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
