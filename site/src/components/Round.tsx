"use client";
// The round: the screen a player plays on (Task 9). One layout for phone and desktop (Peter, 2 December 2026): the globe
// fills the screen above a slim bar holding the year slider, the number box and Guess; after the guess the reveal
// sits over the globe, which stays where it was and can still be turned and tapped. The page never scrolls.
//
// Nothing about the puzzle reaches the page from the server: this component is the same HTML for everyone, and it asks
// the API for the puzzle once it runs in the browser. Before the guess it holds the puzzle's random id, its number,
// the era's range and the starting view, then the map and its names (both fetched together, so the names are on the
// globe from its first frame). The year, the span and the clues arrive only in the guess's answer, once the guess is
// stored. A daily already played comes back with its result and opens on the reveal.
//
// The header holds the palette switch, Stats (Stats.tsx, the player's own stats as a sheet) and How to play. The round
// holds the stats (useStats): asked for when the sheet opens, after each guess, and when a played daily opens on its
// reveal, which shows the current streak from them (Task 10b).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { PALETTES, PALETTE_LABELS, isPaletteName } from "../game/palette";
import { parseYear } from "../game/yearInput";
import { ApiFailure, getDaily, getPuzzleMap, localDate, newRandom, sendGuess } from "../lib/api";
import type { PuzzleView, RoundResult } from "../lib/api";
import { Globe } from "./Globe";
import type { PlayFile } from "./globe/draw";
import type { Names } from "./globe/labels";
import { HowToPlay, useSeenHowToPlay } from "./HowToPlay";
import { Reveal } from "./Reveal";
import { Stats, useStats } from "./Stats";
import { usePalette } from "./usePalette";
import { YearPicker } from "./YearPicker";
import styles from "./Round.module.css";

export const CANT_REACH = "Can't reach Globeyear. Check your connection and try again.";
const RETIRED = "This puzzle was retired.";
const ENDED = "This daily has ended.";

/** The longest a round may take, as the API takes it (MAX_TOOK_MS in src/server/rounds.ts): one day. */
const MAX_TOOK_MS = 86_400_000;

/** A round once loaded; `day` is the local date a daily was asked for with (the countdown's), null for a random one. */
type Loaded = { puzzle: PuzzleView; map: PlayFile; names: Names; day: string | null };
type Status = "loading" | "ready" | "retired" | "ended" | "failed";

const retiredOrNot = (e: unknown): Status => (e instanceof ApiFailure && e.code === "puzzle_retired" ? "retired" : "failed");

/**
 * Fits the page to what is visible while iOS's on-screen keyboard is up. Chrome on Android shrinks the page for the
 * keyboard itself (the layout's viewport meta asks for interactive-widget=resizes-content), and 100dvh follows; iOS
 * Safari lays the keyboard over the page instead and only the visual viewport shrinks. Then the body (fixed to the
 * screen, globals.css) takes the visual viewport's height and place, so the bar sits on the keyboard and the globe is
 * drawn again, smaller. Not while the page is zoomed: a pinch shrinks the visual viewport too.
 */
function useKeyboardFit(): void {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const clear = () => {
      root.style.removeProperty("--vv-height");
      root.style.removeProperty("--vv-top");
    };
    const fit = () => {
      const covered = window.innerHeight - vv.height;
      if (Math.abs(vv.scale - 1) < 0.01 && covered > 60) {
        root.style.setProperty("--vv-height", `${vv.height}px`);
        root.style.setProperty("--vv-top", `${vv.offsetTop}px`);
      } else clear();
    };
    vv.addEventListener("resize", fit);
    vv.addEventListener("scroll", fit);
    fit();
    return () => {
      vv.removeEventListener("resize", fit);
      vv.removeEventListener("scroll", fit);
      clear();
    };
  }, []);
}

export function Round({ kind }: { kind: "daily" | "random" }) {
  const router = useRouter();
  const [palette, setPalette] = usePalette();
  const [seen, markSeen] = useSeenHowToPlay();
  const [helpAsked, setHelpAsked] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const { stats, failed: statsFailed, load: loadStats, reset: resetStats } = useStats();

  const [status, setStatus] = useState<Status>("loading");
  const [round, setRound] = useState<Loaded | null>(null);
  const [result, setResult] = useState<RoundResult | null>(null);
  // true when the result came from a guess made here, so the reveal takes focus; false when a played daily opens on it
  const [justGuessed, setJustGuessed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [text, setText] = useState("");
  const [year, setYear] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const inFlight = useRef(false);
  const startedAt = useRef(0);

  useKeyboardFit();

  // The page takes the palette's paper and ink, so the globe sits on its own page colour (the prototype's way).
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--paper", PALETTES[palette].paper);
    root.style.setProperty("--ink", PALETTES[palette].ink);
    return () => {
      root.style.removeProperty("--paper");
      root.style.removeProperty("--ink");
    };
  }, [palette]);

  // Load the round: the puzzle, then its map and names together. Again on "Try again" and on a new random round.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // the date the daily is picked by: the reveal counts down to the midnight that ends it, even when the map
        // arrives, or the guess is made, after that midnight
        const day = kind === "daily" ? localDate() : null;
        const puzzle = day !== null ? await getDaily(day) : await newRandom();
        const { map, names } = await getPuzzleMap(puzzle.puzzleId);
        if (cancelled) return;
        const middle = Math.round((puzzle.range.min + puzzle.range.max) / 2);
        startedAt.current = performance.now();
        setRound({ puzzle, map, names, day });
        setResult(puzzle.result);
        setJustGuessed(false);
        // a played daily opens on its reveal, which shows the streak
        if (puzzle.kind === "daily" && puzzle.result) loadStats();
        setYear(middle);
        setText(String(middle));
        setStatus("ready");
      } catch (e) {
        if (!cancelled) setStatus(retiredOrNot(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [kind, attempt, loadStats]);

  // fresh numbers each time the sheet opens
  useEffect(() => {
    if (statsOpen) loadStats();
  }, [statsOpen, loadStats]);

  /** Starts the round again from nothing: "Try again", or the next random round. */
  const reload = useCallback(() => {
    setStatus("loading");
    setRound(null);
    setResult(null);
    setMessage(null);
    setPicked(null);
    setAttempt((n) => n + 1);
  }, []);

  const playRandom = useCallback(() => {
    if (kind === "random") reload();
    else router.push("/random");
  }, [kind, reload, router]);

  const range = round?.puzzle.range;
  const onText = (value: string) => {
    setText(value);
    setMessage(null);
    if (!range) return;
    const parsed = parseYear(value, range);
    if (parsed.ok) setYear(parsed.year);
  };
  const onYear = (value: number) => {
    setYear(value);
    setText(String(value));
    setMessage(null);
  };

  const onGuess = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // the ref stops a second tap that lands before the button is disabled; the server keeps only one guess anyway
    if (!round || result || inFlight.current) return;
    const parsed = parseYear(text, round.puzzle.range);
    if (!parsed.ok) {
      setMessage(parsed.message);
      return;
    }
    inFlight.current = true;
    setSending(true);
    setMessage(null);
    try {
      const tookMs = Math.min(MAX_TOOK_MS, Math.max(0, Math.round(performance.now() - startedAt.current)));
      // A daily takes a guess only for its own date (src/server/rounds.ts), so a daily opened before the player's
      // midnight and guessed after it still sends the date it was asked for. A random round sends today's.
      const date = round.day ?? localDate();
      const scored = await sendGuess({ puzzleId: round.puzzle.puzzleId, year: parsed.year, tookMs, localDate: date });
      setResult(scored);
      setJustGuessed(true);
      // fresh stats after each guess, open or not; nothing reads the ones from before it meanwhile
      resetStats();
      loadStats();
    } catch (e) {
      if (retiredOrNot(e) === "retired") {
        setRound(null);
        setStatus("retired");
      } else if (e instanceof ApiFailure && e.code === "bad_date" && round.puzzle.kind === "daily") {
        // The daily's own date, which the guess carries, is one the server no longer takes (a tab left open for
        // days): sending it again would be refused again, so the round offers today's daily instead.
        setRound(null);
        setStatus("ended");
      } else setMessage(CANT_REACH);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  const onPick = useCallback((index: number | null) => setPicked(index), []);
  const closeHelp = useCallback(() => {
    markSeen();
    setHelpAsked(false);
  }, [markSeen]);
  const closeStats = useCallback(() => setStatsOpen(false), []);

  const tapped = round && picked !== null ? round.names[picked] : null;
  const label = round ? (round.puzzle.number === null ? "Random year" : `Daily #${round.puzzle.number}`) : null;

  return (
    <main className={styles.round} data-one-screen="">
      <div className={styles.stage}>
        {status === "ready" && round ? (
          <div className={styles.globe}>
            <Globe map={round.map} names={round.names} view={round.puzzle.view} palette={palette} onPick={onPick} />
          </div>
        ) : null}

        <header className={styles.top}>
          <div className={styles.title}>
            <h1>
              <Link href="/" prefetch={false}>Globeyear</Link>
            </h1>
            {label ? <p>{label}</p> : null}
          </div>
          <div className={styles.tools}>
            <select
              className={styles.palette}
              aria-label="Colours"
              value={palette}
              onChange={(e) => { if (isPaletteName(e.target.value)) setPalette(e.target.value); }}
            >
              {Object.entries(PALETTE_LABELS).map(([name, title]) => (
                <option key={name} value={name}>{title}</option>
              ))}
            </select>
            <button type="button" className={styles.stats} aria-label="Stats" onClick={() => setStatsOpen(true)}>
              {/* three bars of a chart */}
              <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">
                <path d="M3 17h3v-6H3zm5.5 0h3V4h-3zm5.5 0h3V8.5h-3z" fill="currentColor" />
              </svg>
            </button>
            <button type="button" className={styles.help} aria-label="How to play" onClick={() => setHelpAsked(true)}>
              ?
            </button>
          </div>
        </header>

        {tapped ? (
          <p className={styles.tapped} role="status" data-testid="tapped">
            <b>{tapped.name ?? "Unclaimed land"}</b>
            {tapped.ruler ? <span> ruled by {tapped.ruler}</span> : null}
          </p>
        ) : null}

        {status === "loading" ? <p className={styles.note} role="status">Loading the map.</p> : null}
        {status === "failed" ? (
          <div className={styles.note}>
            <p>{CANT_REACH}</p>
            <button type="button" className={styles.action} onClick={reload}>Try again</button>
          </div>
        ) : null}
        {status === "ended" ? (
          <div className={styles.note}>
            <p>{ENDED}</p>
            <button type="button" className={styles.action} onClick={reload}>Play today&apos;s daily</button>
          </div>
        ) : null}
        {status === "retired" ? (
          <div className={styles.note}>
            <p>{RETIRED}</p>
            <button type="button" className={styles.action} onClick={playRandom}>Play a random year</button>
          </div>
        ) : null}
      </div>

      <div className={styles.slot}>
        {status === "ready" && round && !result ? (
          <form className={styles.bar} aria-label="Your guess" onSubmit={onGuess} noValidate>
            {message ? (
              <p id="year-message" className={styles.message} role="alert">
                {message}
              </p>
            ) : null}
            <YearPicker range={round.puzzle.range} text={text} year={year} onText={onText} onYear={onYear} messageId={message ? "year-message" : undefined} />
            <button type="submit" className={styles.guess} disabled={sending} aria-busy={sending}>
              Guess
            </button>
          </form>
        ) : null}
        {status === "ready" && result ? <p className={styles.after}>Turn the globe and tap a country to see its name.</p> : null}
      </div>

      {status === "ready" && round && result ? (
        <Reveal
          result={result}
          number={round.puzzle.number}
          puzzleId={round.puzzle.puzzleId}
          day={round.day}
          streak={stats ? stats.daily.current : null}
          onRandom={playRandom}
          focus={justGuessed}
        />
      ) : null}

      <HowToPlay open={!seen || helpAsked} onClose={closeHelp} />
      <Stats open={statsOpen} onClose={closeStats} stats={stats} failed={statsFailed} onRetry={loadStats} />
    </main>
  );
}
