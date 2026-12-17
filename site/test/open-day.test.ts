// The day a daily opens on (getOpenDay, src/lib/api.ts): the player's own date on the site, and in the iPhone app the
// date the app names, which after midnight may be yesterday's (mobile/src/open-day.ts). And what the day card and the
// countdown say once the day shown is over.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DayCard } from "../src/components/DayCard";
import { nextPuzzleText } from "../src/game/countdown";
import { getOpenDay } from "../src/lib/api";
import { device, setDevice } from "../src/lib/device";

const web = device();
const TODAY = "2026-12-15";
const YESTERDAY = "2026-12-14";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 15, 8));
});
afterEach(() => {
  vi.useRealTimers();
  setDevice(web);
});

/** An All eras day with `played` of its five maps played. */
const dayWith = (played: number) => {
  const map = (round: number) => ({ round, puzzleId: `p${round}`, era: "modern", range: { min: 1880, max: 2020 } });
  return { maps: 5, number: 12, era: "all", played: Array.from({ length: played }, (_, i) => map(i + 1)), next: played < 5 ? map(played + 1) : null };
};

/** A device starting on `start` whose server refuses the dates in `refused` with `code`; keeps the paths asked for. */
function starting(start: string | null, refused: string[] = [], code = "bad_date", played = 3): string[] {
  const asked: string[] = [];
  setDevice({
    ...web,
    ...(start === null ? {} : { kind: "app" as const, startDate: () => start }),
    send: async (path) => {
      asked.push(path);
      return refused.some((date) => path.includes(date)) ? Response.json({ code }, { status: 400 }) : Response.json(dayWith(played));
    },
  });
  return asked;
}

test("the site asks for the player's own date", async () => {
  const asked = starting(null);
  expect((await getOpenDay("all")).date).toBe(TODAY);
  expect(asked).toEqual([`/api/day?date=${TODAY}&era=all`]);
});

test("the app asks for the date it names", async () => {
  const asked = starting(YESTERDAY);
  const open = await getOpenDay("all");
  expect(open.date).toBe(YESTERDAY);
  expect(open.day.number).toBe(12);
  expect(asked).toEqual([`/api/day?date=${YESTERDAY}&era=all`]);
});

test("a yesterday too old for the server gives way to today", async () => {
  const asked = starting(YESTERDAY, [YESTERDAY]);
  expect((await getOpenDay("all")).date).toBe(TODAY);
  expect(asked).toEqual([`/api/day?date=${YESTERDAY}&era=all`, `/api/day?date=${TODAY}&era=all`]);
});

test.each([0, 5])("a yesterday the server has %i maps played of gives way to today", async (played) => {
  const asked = starting(YESTERDAY, [], "", played);
  expect((await getOpenDay("all")).date).toBe(TODAY);
  expect(asked).toHaveLength(2);
});

test("today refused is refused, and any other failure is not a reason to leave yesterday", async () => {
  const today = starting(TODAY, [TODAY]);
  await expect(getOpenDay("all")).rejects.toMatchObject({ code: "bad_date" });
  expect(today).toHaveLength(1);
  const busy = starting(YESTERDAY, [YESTERDAY], "too_many");
  await expect(getOpenDay("all")).rejects.toMatchObject({ code: "too_many" });
  expect(busy).toHaveLength(1);
});

const round = (n: number) => ({
  round: n,
  puzzleId: `p${n}`,
  view: { lon: 0, lat: 0 },
  result: { guess: 1900, distance: 0, score: 100, span: { from: 1900, to: 1900 }, clues: [] },
});
const card = (onToday: (() => void) | null) =>
  renderToStaticMarkup(
    createElement(DayCard, {
      played: [1, 2, 3, 4, 5].map(round) as never,
      common: null,
      era: "modern",
      day: YESTERDAY,
      streak: 4,
      dailyAverage: 80,
      onRandom: () => {},
      onToday,
      justFinished: false,
    }),
  ).replace(/<[^>]*>/g, "|");

test("a finished day offers random play, and one finished after its midnight today's maps", () => {
  expect(card(null)).toContain("Play random");
  expect(card(null)).not.toContain("Play today");
  expect(card(null)).toContain("Come back tomorrow to keep your 4-day streak");
  const late = card(() => {});
  expect(late).toContain("Play today’s maps");
  expect(late).not.toContain("Play random");
  expect(late).toContain("Play today’s maps to keep your 4-day streak");
  expect(late).not.toContain("tomorrow");
});

test("only the site, which can be reloaded, says to reload", () => {
  const now = new Date(2026, 11, 15, 8);
  expect(nextPuzzleText(now, YESTERDAY)).toBe("The next puzzle is ready. Reload to play it.");
  expect(nextPuzzleText(now, YESTERDAY, false)).toBe("The next puzzle is ready.");
});
