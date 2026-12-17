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
// The header holds the theme button (ThemeButton.tsx: light or dark, in the palette menu's place since 10 December
// 2026), Stats (Stats.tsx, the player's own stats as a sheet), How to play and, while sign-in is on, the account button
// (AccountButton.tsx), which its page passes in. The round
// holds the stats (useStats): asked for when the sheet opens, after each guess, and when a played daily opens on its
// reveal, which shows the current streak from them (Task 10b).
//
// Each era plays here: `era` is the modern one on / and /random (and on its own /era/modern and /era/modern/random), an
// older one on /era/<era> (src/app/era/). When the data holds an older era, a Change era button under the title opens
// the era picker (Eras.tsx), and the line beside it
// names the page's era with its years ("Medieval (500–1491) · Daily #8"); without one the line reads "Daily #8". The
// year control, the reveal, the share text and the stats follow the era: BC years in the ancient one, and stats and
// share text of the era's own.
//
// A random year is always one tap away (Peter, 4 December 2026): in the same row under the title, a button starts a
// random round of the page's era, before the guess and after it (src/game/nextRound.ts). On the daily, "Play random"
// opens the era's random page and leaves the daily as it is, unanswered until it is guessed; on a random round, "Skip
// map" before a guess and "Play again" after one load a new random puzzle in place.
//
// The five-map daily (docs/five-map-daily.md; it ships dark, behind FIVE_MAP_FROM on the server). The daily asks
// GET /api/day first. On a one-map day (the switch unset, or a day before it) it then asks GET /api/daily and plays
// exactly as before. On a five-map day it plays the day's maps in order: the era line says "Daily #12 · Map 3 of 5",
// each map has its reveal with "Next map (4 of 5)" as its one button, the fifth's says "See your day", and the day
// card (DayCard.tsx) shows the five scores, their total and average, and Share. The next map's id comes in the guess's answer,
// and its map is fetched while the reveal is read. A reload, or a visit later that day, opens on the next unplayed
// map, or on the day card once all five are played. Every guess of the day carries the date it was started on, so a
// day started before midnight can still be finished after it. Nothing of a day is kept in the browser between visits:
// every visit asks the server. A round the server no longer has (not_found on its guess or its next map: the modern
// days from 10 December 2026 were drawn again once, played or not, by migration 0009) asks for the day again, which
// opens it as the server now has it, rather than saying the server cannot be reached.
//
// The All eras daily (docs/all-eras-daily.md, sections 4 to 6), the home page: `era` "all". It plays as a five-map day,
// each map of its own era: the era line reads "All eras · Daily #12 · Map 3 of 5 · Medieval (500–1491)" (the map's era
// and years on a line of their own on a phone, the years giving way on the narrowest), the slider and the typed year
// take that map's era's years only, the reveal writes its years, and the next map brings its own era and range. The
// day card labels each map with its era, and its share text marks each square with its era and links the home page.
// The Stats sheet is the All eras daily's own, How to play opens once more for everyone (a key of its own, with a line
// on where the Modern daily went), Play random opens All eras' own random sets, and the era picker marks All eras. When
// the data holds fewer than two eras, the All eras day is not_found and the page plays the Modern daily in its place.
//
// All eras random sets (Peter, 16 December 2026: "if you do the 5 non era specific it won't choose a random of the eras
// and default to modern"; docs/all-eras-daily.md, section 7), at /random: `kind` "random" with `era` "all". A set as
// below, its five maps drawn as an All eras day's are, each map naming its own era and range as on the All eras daily
// (the era line, the slider, the reveal), and the set card labelling each map with its era. Before the switch to sets,
// or with too few eras for All eras, the page plays the Modern random rounds in their place.
//
// Random sets (docs/five-map-daily.md, section 5, "Random sets"; Peter's answer C2). A random page asks
// GET /api/random/set first. Before the switch (`maps` 1) it plays one random map at a time, exactly as before. Once
// random play is in sets of five, it plays a set as a five-map day is played: "Random set · Map 3 of 5" on the era
// line, each map's reveal with "Next map (4 of 5)", the fifth's "See your set", and the set card (SetCard.tsx) with
// the five scores, their total and average, Share and Play again. It resumes the player's unfinished set of the era
// (a reload, or a later visit), and starts a new one when there is none (POST /api/random/set). The button under the
// title reads "New set" until the fifth map is guessed (a fresh set in place of the open one; "Skip map" goes, as
// skipping inside a set would let a player pick their maps), then "Play again".
//
// In the iPhone app (mobile/) a round outlives its day: the app sleeps for days and wakes where it was. The device names
// the date a daily opens on (getOpenDay), which is yesterday's while that day is part played, and is told how far each
// day gets. A day over but still on screen is labelled "Yesterday", and its day card offers today's maps. On waking, a
// day the device would no longer open gives way to the one it would, though never while a guess is on its way. On the
// site none of this happens.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { mapOf, nextMapLabel, DAY_MAPS } from "../game/day";
import { SEE_SET, SET_LABEL } from "../game/set";
import { ERA_NAMES, dailyName, randomPath } from "../game/eras";
import type { Daily, Era } from "../game/eras";
import { parseYear } from "../game/yearInput";
import { nextRoundLabel } from "../game/nextRound";
import { rangeText, yearText } from "../game/years";
import { ApiFailure, TOO_MANY, getDaily, getOpenDay, getPuzzleMap, getRandomSet, localDate, newRandom, newRandomSet, sendGuess } from "../lib/api";
import type { DayRound, EraRange, PlayedRound, PuzzleView, RoundResult } from "../lib/api";
import { device } from "../lib/device";
import { DayCard } from "./DayCard";
import { Eras } from "./Eras";
import { Globe } from "./Globe";
import type { PlayFile } from "./globe/draw";
import type { Names } from "./globe/labels";
import { HowToPlay, SEEN_ALL_KEY, SEEN_KEY, useSeenHowToPlay } from "./HowToPlay";
import { Reveal } from "./Reveal";
import { SetCard } from "./SetCard";
import { Stats, useStats } from "./Stats";
import { ThemeButton } from "./ThemeButton";
import { useTheme } from "./useTheme";
import { useToday } from "./useToday";
import { YearPicker } from "./YearPicker";
import styles from "./Round.module.css";

export const CANT_REACH = "Can't reach Globeyear. Check your connection and try again.";
const RETIRED = "This puzzle was retired.";
const ENDED = "This daily has ended.";
const NO_ERA = "This era is not here yet.";
/** "Next map" while the next map is on its way (Peter's phone test, 5 December 2026: a quick tap met nothing). */
export const LOADING_NEXT = "Loading the next map…";
/** How long Guess takes no tap after "Next map" has put the next map on screen. */
export const SETTLE_MS = 400;

/** The longest a round may take, as the API takes it (MAX_TOOK_MS in src/server/rounds.ts): one day. */
const MAX_TOOK_MS = 86_400_000;

/**
 * A round once loaded; `day` is the local date a daily was asked for with (the countdown's, and on a five-map day the
 * date every guess of the day carries), null for a random one. `mapNo` is the map's place in a five-map day or a random
 * set, 1 to 5, and null on a one-map daily or a single random round.
 */
type Loaded = { puzzle: PuzzleView; map: PlayFile; names: Names; day: string | null; mapNo: number | null };
/**
 * A five-map day, or a random set, as far as this player has played it: the maps guessed, with results, and the next
 * one, if any. `common` (a finished day's, DayView's) orders the day's share text; null otherwise.
 */
type FiveDay = { played: PlayedRound[]; next: DayRound | null; common?: number[] | null };
/** "busy": the API refused the puzzle as too many requests (too_many), and the page says so in the API's words. */
type Status = "loading" | "ready" | "retired" | "ended" | "absent" | "busy" | "failed";

const codeOf = (e: unknown) => (e instanceof ApiFailure ? e.code : null);
const retiredOrNot = (e: unknown): Status => {
  const code = codeOf(e);
  return code === "puzzle_retired" ? "retired" : code === "not_found" ? "absent" : code === "too_many" ? "busy" : "failed";
};

/**
 * A round of a five-map day or a random set as the round plays it: the day's (or set's) own fields, the round's id and
 * view, its result if any. A round of the All eras daily names its own era and range (DayRound), which it takes; any
 * other round is of its day's era. An All eras round without its era is no answer.
 */
function puzzleOf(
  day: { kind: PuzzleView["kind"]; era: Daily; number: number | null; range: { min: number; max: number }; eras: EraRange[] },
  r: DayRound,
  result: RoundResult | null,
): PuzzleView {
  const era = r.era ?? (day.era === "all" ? null : day.era);
  if (era === null) throw new ApiFailure(null);
  return { puzzleId: r.puzzleId, kind: day.kind, era, number: day.number, range: r.range ?? day.range, eras: day.eras, view: r.view, result };
}

/** The scores of `played` added up. */
const scoreOf = (played: PlayedRound[]) => played.reduce((sum, p) => sum + p.result.score, 0);

/** A guess's answer without the next round, as the reveal and the day's played rounds keep it. */
function resultOnly({ guess, distance, score, span, clues }: RoundResult): RoundResult {
  return { guess, distance, score, span, clues };
}

/**
 * Guess before a year is picked: what it says (on a press, and to a screen reader as the reason it is unavailable).
 * A round starts with no year (YearPicker.tsx), so Guess pressed without looking sends nothing.
 */
export const PICK_A_YEAR = "Pick a year first: slide or type one.";

/** Where the slider rests before a year is picked: the middle of the range, never year 0, which does not exist. */
function middleOf(range: { min: number; max: number }): number {
  const middle = Math.round((range.min + range.max) / 2);
  return middle === 0 ? 1 : middle;
}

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

/**
 * `account` is the header's account button (AccountSlot in AccountButton.tsx), which its page passes in: it is drawn by
 * the server for each request, and the round only gives it its place, after How to play. `dayOffer` is the iPhone app's
 * offer of a daily reminder, for the All eras daily's day card; the site has none.
 */
export function Round({ kind, era: asked = "modern", account = null, dayOffer = null }: { kind: "daily" | "random"; era?: Daily; account?: ReactNode; dayOffer?: ReactNode }) {
  const router = useRouter();
  const [theme] = useTheme();
  // the daily this page plays: the one asked for, or the Modern daily in place of the All eras daily when the data holds
  // too few eras for it (its day is not_found)
  const [era, setEra] = useState<Daily>(asked);
  /** The page's own era for what All eras has none of (a one-map daily, single random rounds): the Modern era's. */
  const pageEra: Era = era === "all" ? "modern" : era;
  const [seen, markSeen] = useSeenHowToPlay(era === "all" ? SEEN_ALL_KEY : SEEN_KEY);
  const [helpAsked, setHelpAsked] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [erasOpen, setErasOpen] = useState(false);
  const { stats, failed: statsFailed, load: loadStats, reset: resetStats } = useStats(era);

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
  // the five-map day being played (null on a one-map daily and a random round), whether its day card is up in the
  // reveal's place, and whether the next map is on its way after "Next map"
  const [fiveDay, setFiveDay] = useState<FiveDay | null>(null);
  const [dayShown, setDayShown] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  // true for SETTLE_MS after "Next map" has put the next map on screen: Guess takes no tap yet, so taps meant for the
  // loading button under the same spot, or made before the map showed, never send a year the player did not aim
  const [settling, setSettling] = useState(false);
  // the next map of the day and its names, asked for as soon as the guess's answer names it
  const nextMap = useRef<{ puzzleId: string; files: Promise<{ map: PlayFile; names: Names }> } | null>(null);
  const inFlight = useRef(false);
  // set by "New set" and "Play again" in a random set: the next load starts a fresh set rather than resume the open one
  const freshSet = useRef(false);
  // the puzzle on screen, so a guess's answer that arrives after the round has moved on is dropped
  const current = useRef<string | null>(null);
  const startedAt = useRef(0);
  // the app only: it came back to the screen while a round was loading, maybe into another day than the one asked for
  const wokeLoading = useRef(false);

  useKeyboardFit();

  /** Starts the round again from nothing: "Try again", or the next random round. */
  const reload = useCallback(() => {
    current.current = null;
    setStatus("loading");
    setRound(null);
    setResult(null);
    setMessage(null);
    setPicked(null);
    setFiveDay(null);
    setDayShown(false);
    setSettling(false);
    nextMap.current = null;
    setAttempt((n) => n + 1);
  }, []);

  // Load the round: the puzzle, then its map and names together. Again on "Try again" and on a new random round.
  useEffect(() => {
    let cancelled = false;
    wokeLoading.current = false;
    (async () => {
      try {
        // the date the daily is picked by: the reveal counts down to the midnight that ends it, even when the map
        // arrives, or the guess is made, after that midnight
        // a daily asks for its day first: five maps from FIVE_MAP_FROM's day on, else one, played as it always was
        const opened = kind === "daily" ? await getOpenDay(era) : null;
        const day = opened?.date ?? null;
        const fives = opened?.day ?? null;
        let puzzle: PuzzleView;
        let five: FiveDay | null = null;
        let mapNo: number | null = null;
        if (fives !== null && fives.maps === DAY_MAPS) {
          // the next unplayed map, or the last one once the day is finished (getDay never answers neither)
          const last = fives.played.at(-1) ?? null;
          const shown: DayRound | null = fives.next ?? last;
          if (shown === null) throw new ApiFailure(null);
          puzzle = puzzleOf({ ...fives, kind: "daily" }, shown, fives.next === null ? (last?.result ?? null) : null);
          five = { played: fives.played, next: fives.next, common: fives.common };
          mapNo = shown.round;
        } else if (day !== null) puzzle = await getDaily(day, pageEra);
        else {
          // a random page asks whether random play is in sets: once it is, it resumes the open set or starts one
          // All eras has random sets of its own (era "all"); single random rounds, before the switch, are Modern's
          const sets = await getRandomSet(era);
          const fresh = freshSet.current;
          freshSet.current = false;
          if (sets.maps === DAY_MAPS) {
            const set = (!fresh ? sets.set : null) ?? (await newRandomSet(era));
            puzzle = puzzleOf({ kind: "random", era: set.era, number: null, range: set.range, eras: set.eras }, set.next, null);
            five = { played: set.played, next: set.next };
            mapNo = set.next.round;
          } else puzzle = await newRandom(pageEra);
        }
        const { map, names } = await getPuzzleMap(puzzle.puzzleId);
        if (cancelled) return;
        const middle = middleOf(puzzle.range);
        // The same puzzle again: the page shown again on going back to it (Next.js keeps it), which asks for its puzzle
        // again while the round stays on screen. A year typed meanwhile is kept, not wiped as the answer comes.
        const again = current.current === puzzle.puzzleId;
        startedAt.current = performance.now();
        current.current = puzzle.puzzleId;
        nextMap.current = null;
        setRound({ puzzle, map, names, day, mapNo });
        setFiveDay(five);
        // a finished five-map day opens on its day card
        setDayShown(five !== null && five.next === null);
        setResult(puzzle.result);
        setJustGuessed(false);
        if (day !== null) {
          const done = five !== null ? five.next === null : puzzle.result !== null;
          const score = five !== null ? scoreOf(five.played) : (puzzle.result?.score ?? 0);
          device().dayProgress({ era, date: day, played: five !== null ? five.played.length : Number(done), total: five !== null ? DAY_MAPS : 1, score, done });
          // asked after the line above, which tells the device what is played of this day: a day begun still opens
          if (wokeLoading.current && device().startDate(era) !== day) {
            reload();
            return;
          }
        }
        // a played daily opens on its reveal (or a finished day on its card), which shows the streak
        if (puzzle.kind === "daily" && puzzle.result) loadStats();
        if (!again) {
          setYear(middle);
          setText("");
        }
        setStatus("ready");
      } catch (e) {
        // All eras' not_found is the data holding too few eras for it: the Modern daily (or random sets) play in its place
        if (era === "all" && codeOf(e) === "not_found") {
          if (!cancelled) setEra("modern");
          return;
        }
        // an older era's not_found is the data lacking the era; anything else not found is a failure, as before
        const status = retiredOrNot(e);
        if (!cancelled) setStatus(status === "absent" && era === "modern" ? "failed" : status);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [kind, era, pageEra, attempt, loadStats, reload]);

  // fresh numbers each time the sheet opens
  useEffect(() => {
    if (statsOpen) loadStats();
  }, [statsOpen, loadStats]);

  // the app only (useToday): a daily on screen after the midnight that ended it
  const today = useToday();
  const late = today !== null && round !== null && round.day !== null && round.day !== today;
  useEffect(
    () =>
      device().onWake(() => {
        if (kind !== "daily" || inFlight.current) return;
        if (round === null) {
          wokeLoading.current = true; // the load looks at the day itself once it is in
          return;
        }
        if (device().startDate(era) !== round.day) reload();
      }),
    [kind, era, round, reload],
  );

  // a random set being played (null on the daily and on a single random round)
  const inSet = kind === "random" && fiveDay !== null;

  /**
   * The daily goes to the era's random page (All eras' own, /random, from the All eras daily) and stays unanswered; a
   * random round loads the next puzzle in place, and in a random set a fresh set, in place of the open one.
   */
  const playRandom = useCallback(() => {
    if (kind === "random") {
      if (inSet) freshSet.current = true;
      reload();
    } else router.push(randomPath(era));
  }, [kind, era, inSet, reload, router]);

  const range = round?.puzzle.range;
  // a year is picked once the box holds anything: the slider fills it, and so does typing; the box's text is the guess
  const hasYear = text.trim() !== "";
  const onText = (value: string) => {
    setText(value);
    setMessage(null);
    if (!range) return;
    const parsed = parseYear(value, range);
    if (parsed.ok) setYear(parsed.year);
  };
  const onYear = (value: number) => {
    device().haptic("tick");
    setYear(value);
    setText(yearText(value, (range?.min ?? 0) < 0));
    setMessage(null);
  };

  const onGuess = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // the ref stops a second tap that lands before the button is disabled; the server keeps only one guess anyway
    if (!round || result || inFlight.current || settling) return;
    if (!hasYear) {
      setMessage(PICK_A_YEAR);
      return;
    }
    const parsed = parseYear(text, round.puzzle.range);
    if (!parsed.ok) {
      setMessage(parsed.message);
      return;
    }
    inFlight.current = true;
    device().haptic("guess");
    setSending(true);
    setMessage(null);
    try {
      const tookMs = Math.min(MAX_TOOK_MS, Math.max(0, Math.round(performance.now() - startedAt.current)));
      // A daily takes a guess only for its own date (src/server/rounds.ts), so a daily opened before the player's
      // midnight and guessed after it still sends the date it was asked for. A random round sends today's.
      const date = round.day ?? localDate();
      const scored = await sendGuess({ puzzleId: round.puzzle.puzzleId, year: parsed.year, tookMs, localDate: date });
      if (current.current !== round.puzzle.puzzleId) return;
      const stored = resultOnly(scored);
      const next = scored.next ?? null;
      if (fiveDay !== null && round.mapNo !== null) {
        // on the All eras daily a played map keeps its era and range, as the day's answer gives them (the day card's labels)
        const own = era === "all" ? { era: round.puzzle.era, range: round.puzzle.range } : {};
        const played: PlayedRound = { round: round.mapNo, puzzleId: round.puzzle.puzzleId, view: round.puzzle.view, ...own, result: stored };
        setFiveDay({ played: [...fiveDay.played, played], next, common: scored.common ?? null });
        if (next !== null) {
          // fetched while the reveal is read, so "Next map" shows it at once; a failure is met when it is pressed
          const files = getPuzzleMap(next.puzzleId);
          files.catch(() => {});
          nextMap.current = { puzzleId: next.puzzleId, files };
        }
      }
      if (round.day !== null) {
        const [played, total] = fiveDay !== null ? [fiveDay.played.length + 1, DAY_MAPS] : [1, 1];
        device().dayProgress({ era, date: round.day, played, total, score: scoreOf(fiveDay?.played ?? []) + stored.score, done: next === null });
      }
      if (stored.score === 100) device().haptic("perfect");
      setResult(stored);
      setJustGuessed(true);
      // fresh stats after each guess, open or not; nothing reads the ones from before it meanwhile. On a five-map day
      // only the last map's guess changes them (a day counts once all five are played).
      if (fiveDay === null || next === null) {
        resetStats();
        loadStats();
      }
    } catch (e) {
      if (current.current !== round.puzzle.puzzleId) return;
      if ((inSet || (round.puzzle.kind === "daily" && fiveDay !== null)) && codeOf(e) === "not_found") {
        // a newer set replaced this one (in another tab), or the day was drawn again and this round is gone: it takes
        // no more guesses, so open the set now open, or the day as the server now has it
        reload();
      } else if (retiredOrNot(e) === "retired") {
        setRound(null);
        setStatus("retired");
      } else if (e instanceof ApiFailure && e.code === "bad_date" && round.puzzle.kind === "daily") {
        // The daily's own date, which the guess carries, is one the server no longer takes (a tab left open for
        // days): sending it again would be refused again, so the round offers today's daily instead.
        setRound(null);
        setStatus("ended");
      } else setMessage(codeOf(e) === "too_many" ? TOO_MANY : CANT_REACH);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  // Guess takes taps again SETTLE_MS after the next map is in. The new globe's effects (which make its map ready to
  // draw, the costly part) run before this one, so the time starts once the page can answer a tap again: a tap made
  // while it could not, and delivered late, still meets a Guess that takes none.
  useEffect(() => {
    if (!settling) return;
    const timer = window.setTimeout(() => setSettling(false), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [settling]);

  /** "Next map": the day's next map in place of this one, its year to guess. */
  const goNext = async () => {
    const next = fiveDay?.next;
    if (!round || !next || advancing) return;
    setAdvancing(true);
    try {
      const prefetched = nextMap.current?.puzzleId === next.puzzleId ? nextMap.current.files : null;
      // a fetch that failed while the reveal was read is tried once more now
      const { map, names } = await (prefetched ?? getPuzzleMap(next.puzzleId)).catch(() => getPuzzleMap(next.puzzleId));
      if (current.current !== round.puzzle.puzzleId) return;
      nextMap.current = null;
      // the next map's own era and range on the All eras daily (its slider starts in the middle of its own era)
      const puzzle = puzzleOf(round.puzzle, next, null);
      const middle = middleOf(puzzle.range);
      startedAt.current = performance.now();
      current.current = next.puzzleId;
      setRound({ puzzle, map, names, day: round.day, mapNo: next.round });
      setSettling(true);
      setResult(null);
      setJustGuessed(false);
      setPicked(null);
      setMessage(null);
      setYear(middle);
      setText("");
    } catch (e) {
      if (current.current !== round.puzzle.puzzleId) return;
      if (codeOf(e) === "not_found") {
        // the next map's round is gone (the day was drawn again): ask for the day as the server now has it
        reload();
        return;
      }
      // "Try again" asks for the day again, which opens on this same next map
      current.current = null;
      setRound(null);
      setStatus(retiredOrNot(e));
    } finally {
      setAdvancing(false);
    }
  };

  const onPick = useCallback((index: number | null) => setPicked(index), []);
  const closeHelp = useCallback(() => {
    markSeen();
    setHelpAsked(false);
  }, [markSeen]);
  const closeStats = useCallback(() => setStatsOpen(false), []);
  const closeEras = useCallback(() => setErasOpen(false), []);

  const tapped = round && picked !== null ? round.names[picked] : null;
  const label = round ? (round.puzzle.number !== null ? (late ? "Yesterday" : `Daily #${round.puzzle.number}`) : inSet ? SET_LABEL : "Random year") : null;
  // on a five-map day or in a random set, the map being played (or the last one, under the day or set card)
  const progress = round?.mapNo != null ? mapOf(round.mapNo) : null;
  // the era picker is offered once the data is known to hold an older era
  const eras = round?.puzzle.eras ?? [];
  const picker = eras.length > 1;
  // land with no name: nobody's in the modern maps; in an older era's, land where Cliopatria records no state
  const unnamed = (round?.puzzle.era ?? pageEra) === "modern" ? "Unclaimed land" : "No state recorded here";
  // the era's years, "500–1491", once the puzzle has said them; the line gives them after the era's name
  const eraYears = round ? rangeText(round.puzzle.range) : null;

  // Where the row under the title ends, below the stage's top, as --row-end on the round (Round.module.css). On a tall
  // screen the header is laid over the globe, and the zoom buttons, the tapped name, the reveal's top and the band the
  // globe keeps below follow --zoom-top, which keeps below that end: a line that takes more lines than the stylesheet
  // allows for, in a font wider than Apple's (Linux's, an Android phone's), moves them down instead of running into
  // them. Measured again whenever the row or the stage changes size.
  const mainRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const main = mainRef.current, stage = stageRef.current, row = rowRef.current;
    if (!main || !stage || !row || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const end = row.getBoundingClientRect().bottom - stage.getBoundingClientRect().top;
      main.style.setProperty("--row-end", `${Math.ceil(end)}px`);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  return (
    <main ref={mainRef} className={era === "all" ? `${styles.round} ${styles.allEras}` : styles.round} data-one-screen="">
      <div ref={stageRef} className={styles.stage}>
        {status === "ready" && round ? (
          <div className={styles.globe}>
            {/* keyed by the puzzle, so the next map of a day starts a globe of its own */}
            <Globe key={round.puzzle.puzzleId} map={round.map} names={round.names} view={round.puzzle.view} theme={theme} onPick={onPick} />
            {/* in the globe's box, so on a wide screen, where the header has a band of its own, it sits just under it */}
            {tapped ? (
              <p className={styles.tapped} role="status" data-testid="tapped">
                <b>{tapped.name ?? unnamed}</b>
                {tapped.ruler ? <span> {tapped.occupied ? "occupied by" : "ruled by"} {tapped.ruler}</span> : null}
              </p>
            ) : null}
          </div>
        ) : null}

        <header className={styles.top}>
          <div className={styles.title}>
            <h1>
              <Link href="/" prefetch={false}>Globeyear</Link>
            </h1>
          </div>
          <div className={styles.tools}>
            <ThemeButton className={styles.theme} />
            <button type="button" className={styles.stats} aria-label="Stats" onClick={() => setStatsOpen(true)}>
              {/* three bars of a chart */}
              <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">
                <path d="M3 17h3v-6H3zm5.5 0h3V4h-3zm5.5 0h3V8.5h-3z" fill="currentColor" />
              </svg>
            </button>
            <button type="button" className={styles.help} aria-label="How to play" onClick={() => setHelpAsked(true)}>
              ?
            </button>
            {account}
          </div>
          {/* Under the title, out of the header's row, so the tools keep their room on a phone (Round.module.css). */}
          <div ref={rowRef} className={styles.row}>
            {picker ? (
              <button type="button" className={styles.pill} aria-haspopup="dialog" onClick={() => setErasOpen(true)}>
                Change era
              </button>
            ) : null}
            {status === "ready" && round ? (
              // waits while a guess is being sent, so its answer is never shown on the next puzzle
              <button type="button" className={styles.pill} disabled={sending} onClick={playRandom}>
                {/* in a set, "Play again" once its fifth map is guessed, "New set" until then */}
                {nextRoundLabel(kind, inSet ? result !== null && fiveDay?.next === null : result !== null, inSet)}
              </button>
            ) : null}
            {label ? (
              <p data-testid="era-line">
                {/* on a narrow phone the line breaks after the era's name, never inside "Daily #8" */}
                {/* the years give way on the narrowest phones (Round.module.css); the era picker still names them */}
                {/* "Map 1 of 5" is set apart, in ink and bolder, on a line of its own on a phone (Round.module.css) */}
                {/* on the All eras daily the map's own era and years follow it, on a line of their own on a phone too */}
                {era === "all" ? (
                  <>
                    {dailyName("all")} · <span className={styles.keep}>{label}</span>
                    {progress ? <><span className={styles.sep}> · </span><span className={styles.progress} data-testid="day-progress">{progress}</span></> : null}
                    {round ? (
                      <>
                        <span className={styles.sep}> · </span>
                        <span className={styles.mapEra} data-testid="map-era">
                          {ERA_NAMES[round.puzzle.era]}
                          {/* "Medieval (500–1491)" on one line; on a phone the years on a line of their own, no brackets */}
                          {/* where a phone's font leaves no room for them on one line they break after the dash only:
                              "1000 BC–" over "AD 499" */}
                          <span className={styles.eraYears} data-testid="map-era-years">
                            <span className={styles.paren}> (</span>
                            {rangeText(round.puzzle.range).replaceAll(" ", "\u00a0")}
                            <span className={styles.paren}>)</span>
                          </span>
                        </span>
                      </>
                    ) : null}
                  </>
                ) : picker || era !== "modern" ? (
                  <>
                    {ERA_NAMES[era]}
                    {eraYears ? <span className={styles.years}> ({eraYears})</span> : null} · <span className={styles.keep}>{label}</span>
                    {progress ? <><span className={styles.sep}> · </span><span className={styles.progress} data-testid="day-progress">{progress}</span></> : null}
                  </>
                ) : progress ? (
                  <>
                    <span className={styles.keep}>{label}</span><span className={styles.sep}> · </span><span className={styles.progress} data-testid="day-progress">{progress}</span>
                  </>
                ) : label}
              </p>
            ) : null}
          </div>
        </header>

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
        {status === "absent" ? (
          <div className={styles.note}>
            <p>{NO_ERA}</p>
            <Link href="/" prefetch={false} className={styles.action}>Play today&apos;s daily</Link>
          </div>
        ) : null}
        {status === "busy" ? (
          <div className={styles.note}>
            <p>{TOO_MANY}</p>
            <button type="button" className={styles.action} onClick={reload}>Try again</button>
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
            {/* Unavailable until a year is picked, but aria-disabled rather than disabled: it stays in the tab order and
                says why to a screen reader, and a press (or Enter in the box) shows the same words over the bar. */}
            <button
              type="submit"
              className={styles.guess}
              disabled={sending || settling}
              aria-disabled={hasYear ? undefined : true}
              aria-describedby={hasYear ? undefined : "guess-why"}
              aria-busy={sending}
            >
              Guess
            </button>
            {hasYear ? null : <span id="guess-why" className={styles.hidden}>{PICK_A_YEAR}</span>}
          </form>
        ) : null}
        {status === "ready" && result ? <p className={styles.after}>Turn the globe and tap a country to see its name.</p> : null}
      </div>

      {status === "ready" && round && result && inSet && dayShown ? (
        <SetCard played={fiveDay.played} era={era} onAgain={playRandom} justFinished={justGuessed} />
      ) : status === "ready" && round && result && fiveDay !== null && dayShown && round.day !== null && round.puzzle.number !== null ? (
        <DayCard
          played={fiveDay.played}
          common={fiveDay.common ?? null}
          era={era}
          day={round.day}
          streak={stats ? stats.daily.current : null}
          dailyAverage={stats ? stats.daily.average : null}
          onRandom={playRandom}
          onToday={late ? reload : null}
          offer={era === "all" ? dayOffer : null}
          justFinished={justGuessed}
        />
      ) : status === "ready" && round && result ? (
        <Reveal
          result={result}
          era={round.puzzle.era}
          range={round.puzzle.range}
          bc={round.puzzle.range.min < 0}
          number={round.puzzle.number}
          puzzleId={round.puzzle.puzzleId}
          day={round.day}
          streak={stats ? stats.daily.current : null}
          onRandom={playRandom}
          onToday={late ? reload : null}
          focus={justGuessed}
          step={
            fiveDay !== null && round.mapNo !== null
              ? fiveDay.next !== null
                ? // while the next map loads the button says so, where Guess will be, so a tap there is not met by nothing
                  { label: advancing ? LOADING_NEXT : nextMapLabel(round.mapNo), onClick: () => void goNext(), busy: advancing }
                : { label: inSet ? SEE_SET : "See your day", onClick: () => setDayShown(true), busy: false }
              : null
          }
        />
      ) : null}

      {/* On a first visit it opens once the round has loaded, not before: until the day (or the set) has answered, the
          page cannot know it is five maps, and the sheet showed the one-map text (Peter's phone test, 5 December 2026).
          Nor over a round that failed to load: "Try again" would close it, and it would give the one-map text. */}
      <HowToPlay open={(!seen && status === "ready") || helpAsked} onClose={closeHelp} olderEras={picker} fiveMaps={fiveDay !== null} allEras={era === "all"} />
      <Stats open={statsOpen} onClose={closeStats} stats={stats} failed={statsFailed} onRetry={loadStats} era={era} range={round?.puzzle.range} fiveMaps={fiveDay !== null} />
      {picker ? <Eras open={erasOpen} onClose={closeEras} eras={eras} era={era} kind={kind} /> : null}
    </main>
  );
}
