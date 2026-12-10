// The five-map daily's stored schedule (ensureDaySchedule in src/server/five-map-schedule.ts; docs/five-map-daily.md,
// sections 2 and 3), each test in a database of its own. The generator's own rules are tested at length, without a
// database, in test/day-schedule.test.ts; these check what storing adds: whole cycles appended across calls, the open
// day finished by the next cycle, the history read back (the five-map days, and the one-map days before the switch),
// map ids read through the catalogue's aliases, FIVE_MAP_FROM, the lock, backfilling, and that stored data never stops it.
// Needs Postgres: `docker compose up -d --wait` in site/.
import { fileURLToPath } from "node:url";
import { asc, eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { Era, OlderEra } from "../../src/game/eras";
import { loadEra, spanFor } from "../../src/server/catalogue";
import type { Catalogue, MapEntry } from "../../src/server/catalogue";
import type { Db } from "../../src/server/db/client";
import { daily, dayRound, eraDaily } from "../../src/server/db/schema";
import { DAY_GAP, DAY_MAPS, MODERN_DAY_GAP, repeatWindow } from "../../src/server/day-schedule";
import { ensureDaySchedule } from "../../src/server/five-map-schedule";
import { MAX_SCHEDULE_GAP } from "../../src/server/schedule";
import { seeded } from "../seeded";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);
afterEach(() => {
  vi.unstubAllEnvs();
});

const FIXTURE = fileURLToPath(new URL("../fixtures/data", import.meta.url));
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const clues: string[] = [];
const idOf = (prefix: string, i: number) => `m${prefix}${(i + 1).toString(16).padStart(11, "0")}`;

/** A modern catalogue of `n` one-year maps from `first`, each its own id. */
function modernOf(n: number, first = 1945, prefix = "0"): Catalogue {
  const maps = range(n).map((i) => ({ id: idOf(prefix, i), startYear: first + i, endYear: first + i, clues }));
  return { era: "modern", firstYear: first, lastYear: first + n, maps };
}

/** An older era of `n` three-year spans, each its own map. */
function olderOf(era: OlderEra, n: number, first = 1492): Catalogue {
  const maps = range(n).map((i) => ({ id: idOf("a", i), startYear: first + 3 * i, endYear: first + 3 * i + 2, clues }));
  return { era, firstYear: first, lastYear: first + 3 * n - 1, maps };
}

type Row = typeof dayRound.$inferSelect;

async function rows(db: Db, era: Era): Promise<Row[]> {
  return db.select().from(dayRound).where(eq(dayRound.era, era)).orderBy(asc(dayRound.number), asc(dayRound.roundNo));
}

/** The stored rows by day, in order. */
function byDay(stored: Row[]): Row[][] {
  const days = new Map<number, Row[]>();
  for (const r of stored) days.set(r.number, [...(days.get(r.number) ?? []), r]);
  return [...days.values()];
}

/** A stored round's place: modern, its map id's in time order; an older era, its span's in time order. */
function placer(c: Catalogue): (r: { mapId: string; year: number }) => number {
  const spans = [...c.maps].sort((a, b) => a.startYear - b.startYear);
  if (c.era === "modern") {
    const ids = [...new Set(spans.map((s) => s.id))];
    return (r) => ids.indexOf(spanFor(c, r.mapId, r.year)?.id ?? "");
  }
  return (r) => spans.indexOf(spanFor(c, r.mapId, r.year) as MapEntry);
}

const keyOf = (c: Catalogue) => (r: { mapId: string; year: number }) => spanFor(c, r.mapId, r.year)?.id ?? r.mapId;

/**
 * What every stored schedule holds: days numbered from `first` with no hole, each day but the last all five rounds,
 * every year inside a span of its map and never 0, every view in range; no map twice in a day; no map again within R
 * days (`r`, else the catalogue's own); the 5-place gap inside a day, and against the day before when `across` (that gap
 * `acrossGap` when given: 46 modern maps keep 2 to 3 places against the day before, not 5).
 * `history` is days before the first, as map ids, for the R rule.
 */
function expectRules(
  stored: Row[],
  c: Catalogue,
  opts: { first: number; gap: number; across: boolean; acrossGap?: number; history?: string[][]; r?: number },
): Row[][] {
  const days = byDay(stored);
  expect(days.map((d) => d[0].number)).toEqual(range(days.length).map((i) => opts.first + i));
  days.forEach((d, i) => {
    const want = i < days.length - 1 ? DAY_MAPS : d.length;
    expect(d.map((r) => r.roundNo), `day ${d[0].number}`).toEqual(range(want).map((k) => k + 1));
  });
  for (const r of stored) {
    expect(spanFor(c, r.mapId, r.year), `day ${r.number}.${r.roundNo}: ${r.year} on ${r.mapId}`).toBeDefined();
    expect(r.year).not.toBe(0);
    expect(r.viewLon >= -180 && r.viewLon < 180 && r.viewLat >= -50 && r.viewLat <= 60, `${r.viewLon} ${r.viewLat}`).toBe(true);
  }
  const key = keyOf(c);
  const place = placer(c);
  const complete = days.filter((d) => d.length === DAY_MAPS);
  for (const d of complete) {
    expect(new Set(d.map(key)).size, `day ${d[0].number}`).toBe(DAY_MAPS);
    for (const a of d) for (const b of d) if (a !== b) expect(Math.abs(place(a) - place(b)), `day ${d[0].number}`).toBeGreaterThanOrEqual(opts.gap);
  }
  if (opts.across) {
    for (let i = 1; i < complete.length; i++) {
      for (const a of complete[i]) for (const b of complete[i - 1]) expect(Math.abs(place(a) - place(b)), `day ${a.number}`).toBeGreaterThanOrEqual(opts.acrossGap ?? opts.gap);
    }
  }
  const r = opts.r ?? repeatWindow(c.maps.length);
  const shown = [...(opts.history ?? []), ...days.map((d) => d.map(key))];
  const last = new Map<string, number>();
  shown.forEach((ids, d) => {
    for (const id of ids) {
      const seen = last.get(id);
      if (seen !== undefined && seen !== d) expect(d - seen, `${id} on days ${seen} and ${d} (counted from the history)`).toBeGreaterThan(r);
    }
    for (const id of ids) last.set(id, d);
  });
  return days;
}

/** Every run of n places from the first stored round is one cycle: each place once. */
function expectWholeCycles(stored: Row[], c: Catalogue, n: number): void {
  const place = placer(c);
  const stream = stored.map(place);
  for (let start = 0; start + n <= stream.length; start += n) {
    expect([...stream.slice(start, start + n)].sort((a, b) => a - b), `the cycle from round ${start + 1}`).toEqual(range(n));
  }
}

const MODERN = modernOf(46);
/**
 * The least gap 46 modern maps keep against the day before. The modern era asks for 8 places since 10 December 2026
 * (MODERN_DAY_GAP), inside a day and against the day before; 46 maps keep 5 or more inside a day (7 or 8 mostly), and
 * the generator steps the gap against the day before down to what is left, here 1 or 2 (it kept 2 or 3 at 5 places).
 * 105 maps, as the real catalogue has, keep 8 inside a day and, in these runs, 5 or more against the day before
 * ("each era's gap" below).
 */
const MODERN_ACROSS = 1;
const EARLY = olderOf("early-modern", 116);

describe("FIVE_MAP_FROM", () => {
  test("off: every day stays one map, and nothing is written", async () => {
    await withDb(async (db) => {
      expect(await ensureDaySchedule("modern", 30, { db, catalogue: MODERN, rng: seeded(1), from: null })).toBe(false);
      // read from the environment when left out, as the server does
      vi.stubEnv("FIVE_MAP_FROM", "off");
      expect(await ensureDaySchedule("modern", 30, { db, catalogue: MODERN, rng: seeded(1) })).toBe(false);
      expect(await ensureDaySchedule("early-modern", 30, { db, catalogue: EARLY, rng: seeded(1) })).toBe(false);
      expect(await db.select().from(dayRound)).toEqual([]);
      expect(await db.select().from(daily)).toEqual([]);
    });
  });

  test("unset in the environment, every day from DAILY_EPOCH's is a five-map day", async () => {
    await withDb(async (db) => {
      vi.stubEnv("DAILY_EPOCH", "2027-01-01");
      vi.stubEnv("FIVE_MAP_FROM", "");
      expect(await ensureDaySchedule("modern", 1, { db, catalogue: MODERN, rng: seeded(1) })).toBe(true);
      expect(await ensureDaySchedule("modern", 30, { db, catalogue: MODERN, rng: seeded(1) })).toBe(true);
      expect((await rows(db, "modern"))[0].number).toBe(1);
    });
  });

  test("set in the environment, it numbers the switch day from DAILY_EPOCH", async () => {
    await withDb(async (db) => {
      vi.stubEnv("DAILY_EPOCH", "2027-01-01");
      vi.stubEnv("FIVE_MAP_FROM", "2027-01-10");
      expect(await ensureDaySchedule("modern", 9, { db, catalogue: MODERN, rng: seeded(1) })).toBe(false);
      expect(await db.select().from(dayRound)).toEqual([]);
      expect(await ensureDaySchedule("modern", 11, { db, catalogue: MODERN, rng: seeded(1) })).toBe(true);
      expect((await rows(db, "modern"))[0].number).toBe(10);
    });
  });

  test("a day before the switch is one map: nothing is written, before or after the schedule has started", async () => {
    await withDb(async (db) => {
      const deps = { db, catalogue: MODERN, rng: seeded(2), from: 10 };
      expect(await ensureDaySchedule("modern", 9, deps)).toBe(false);
      expect(await rows(db, "modern")).toEqual([]);
      expect(await ensureDaySchedule("modern", 10, deps)).toBe(true);
      const before = await rows(db, "modern");
      expect(before[0].number).toBe(10);
      expect(await ensureDaySchedule("modern", 9, deps)).toBe(false);
      expect(await rows(db, "modern")).toEqual(before);
    });
  });
});

describe("ensureDaySchedule", () => {
  test("the first call starts at the day asked for less two, or the switch day when later, and writes whole cycles", async () => {
    await withDb(async (db) => {
      expect(await ensureDaySchedule("modern", 20, { db, catalogue: MODERN, rng: seeded(1), from: 1 })).toBe(true);
      const stored = await rows(db, "modern");
      // one cycle of 46: 9 whole days and one round of the open day (18 to 27)
      expect(stored).toHaveLength(46);
      expectRules(stored, MODERN, { first: 18, gap: DAY_GAP, across: true, acrossGap: MODERN_ACROSS });
      expectWholeCycles(stored, MODERN, 46);

      await ensureDaySchedule("early-modern", 20, { db, catalogue: EARLY, rng: seeded(1), from: 19 });
      expect((await rows(db, "early-modern"))[0].number).toBe(19);
    });
  });

  test("modern, call after call: five maps a day at least 5 places apart, R = 4, whole cycles, the open day finished by the next", async () => {
    await withDb(async (db) => {
      let day = 3;
      for (const seed of range(25)) {
        day += 1 + (seed % 9);
        await ensureDaySchedule("modern", day, { db, catalogue: MODERN, rng: seeded(seed), from: 1 });
        const days = byDay(await rows(db, "modern"));
        expect(days.find((d) => d[0].number === day)).toHaveLength(DAY_MAPS);
      }
      const stored = await rows(db, "modern");
      expect(repeatWindow(46)).toBe(4);
      const days = expectRules(stored, MODERN, { first: 2, gap: DAY_GAP, across: true, acrossGap: MODERN_ACROSS });
      expect(days.length).toBeGreaterThan(100);
      expectWholeCycles(stored, MODERN, 46);
    });
  });

  test("an older era, call after call: also 5 places from every map of the day before, R = 11", async () => {
    await withDb(async (db) => {
      for (const [upTo, seed] of [[10, 1], [11, 2], [40, 3], [41, 4], [90, 5]]) {
        await ensureDaySchedule("early-modern", upTo, { db, catalogue: EARLY, rng: seeded(seed), from: 1, dataDir: FIXTURE });
      }
      const stored = await rows(db, "early-modern");
      expect(repeatWindow(116)).toBe(11);
      expectRules(stored, EARLY, { first: 8, gap: DAY_GAP, across: true });
      expectWholeCycles(stored, EARLY, 116);
      // only this era's schedule is written
      expect(await rows(db, "modern")).toEqual([]);
      expect(await db.select().from(eraDaily)).toEqual([]);
    });
  });

  test("the fixture's ancient era opens near its largest polity, and its 12 maps step the gaps down rather than stop", async () => {
    const ancient = loadEra("classical-ancient", FIXTURE)!;
    await withDb(async (db) => {
      for (const [upTo, seed] of [[5, 1], [30, 2]]) {
        await ensureDaySchedule("classical-ancient", upTo, { db, catalogue: ancient, rng: seeded(seed), from: 1, dataDir: FIXTURE });
      }
      const stored = await rows(db, "classical-ancient");
      expectRules(stored, ancient, { first: 3, gap: 0, across: false });
      expectWholeCycles(stored, ancient, 12);
    });
  });

  test("a day already complete changes nothing", async () => {
    await withDb(async (db) => {
      await ensureDaySchedule("modern", 10, { db, catalogue: MODERN, rng: seeded(5), from: 1 });
      const before = await rows(db, "modern");
      for (const upTo of [8, 10, 16]) expect(await ensureDaySchedule("modern", upTo, { db, catalogue: MODERN, rng: seeded(6), from: 1 })).toBe(true);
      expect(await rows(db, "modern")).toEqual(before);
    });
  });

  test("the open day is finished by the next call, its stored rounds kept", async () => {
    await withDb(async (db) => {
      await ensureDaySchedule("modern", 3, { db, catalogue: MODERN, rng: seeded(7), from: 1 });
      const before = await rows(db, "modern");
      const open = byDay(before).at(-1)!;
      expect(open.length).toBeLessThan(DAY_MAPS); // 46 rounds from day 1: day 10 holds one
      await ensureDaySchedule("modern", open[0].number, { db, catalogue: MODERN, rng: seeded(8), from: 1 });
      const after = await rows(db, "modern");
      expect(after.slice(0, before.length)).toEqual(before);
      expectRules(after, MODERN, { first: 1, gap: DAY_GAP, across: true, acrossGap: MODERN_ACROSS });
      expectWholeCycles(after, MODERN, 46);
    });
  });

  test("the same random numbers write the same schedule", async () => {
    const write = () =>
      withDb(async (db) => {
        for (const [upTo, seed] of [[4, 1], [9, 2], [30, 3]]) {
          await ensureDaySchedule("modern", upTo, { db, catalogue: MODERN, rng: seeded(seed), from: 1 });
          await ensureDaySchedule("early-modern", upTo, { db, catalogue: EARLY, rng: seeded(seed), from: 1, dataDir: FIXTURE });
        }
        return db.select().from(dayRound).orderBy(asc(dayRound.era), asc(dayRound.number), asc(dayRound.roundNo));
      });
    const [a, b] = [await write(), await write()];
    expect(a.length).toBeGreaterThan(200);
    expect(b).toEqual(a);
  });

  test("many calls at once, for different days and eras, append one after another", async () => {
    await withDb(async (db) => {
      const asked = [10, 11, 40, 12, 25, 60, 13];
      await Promise.all([
        ...asked.map((upTo, i) => ensureDaySchedule("modern", upTo, { db, catalogue: MODERN, rng: seeded(i + 1), from: 1 })),
        ...asked.map((upTo, i) => ensureDaySchedule("early-modern", upTo, { db, catalogue: EARLY, rng: seeded(i + 1), from: 1, dataDir: FIXTURE })),
      ]);
      for (const [era, c, across, acrossGap] of [["modern", MODERN, true, MODERN_ACROSS], ["early-modern", EARLY, true, DAY_GAP]] as const) {
        const stored = await rows(db, era);
        const days = expectRules(stored, c, { first: stored[0].number, gap: DAY_GAP, across, acrossGap });
        // every day asked for is complete, whichever request took the lock first
        for (const day of asked) expect(days.find((d) => d[0].number === day), `${era} day ${day}`).toHaveLength(DAY_MAPS);
      }
    });
  });

  test("a day before the first stored one is filled in backwards, keeping the rules against the days after it", async () => {
    await withDb(async (db) => {
      const deps = (seed: number) => ({ db, catalogue: EARLY, rng: seeded(seed), from: 50, dataDir: FIXTURE });
      // a request for day 103 started the schedule (at 101) before one for day 100, admitted the day before, got the lock
      await ensureDaySchedule("early-modern", 103, deps(1));
      const before = await rows(db, "early-modern");
      expect(before[0].number).toBe(101);
      expect(await ensureDaySchedule("early-modern", 100, deps(2))).toBe(true);
      const after = await rows(db, "early-modern");
      expect(after[0].number).toBe(100);
      expect(after.slice(DAY_MAPS)).toEqual(before);
      expectRules(after, EARLY, { first: 100, gap: DAY_GAP, across: true });
      // far back, across more than a cycle (116 places, about 23 days), down to the switch day and never before it
      expect(await ensureDaySchedule("early-modern", 50, deps(3))).toBe(true);
      expect(await ensureDaySchedule("early-modern", 49, deps(4))).toBe(false);
      const far = await rows(db, "early-modern");
      expect(far.slice(-before.length)).toEqual(before);
      expectRules(far, EARLY, { first: 50, gap: DAY_GAP, across: true });
    });
  });

  test(`refuses a day more than ${MAX_SCHEDULE_GAP} days from the stored ones, either way, writing nothing`, async () => {
    await withDb(async (db) => {
      const deps = { db, catalogue: MODERN, rng: seeded(1), from: 1 };
      await ensureDaySchedule("modern", 400, deps);
      const before = await rows(db, "modern");
      const last = before.at(-1)!.number;
      for (const upTo of [last + MAX_SCHEDULE_GAP + 1, before[0].number - MAX_SCHEDULE_GAP - 1]) {
        const error = await ensureDaySchedule("modern", upTo, deps).catch((e: unknown) => e);
        expect(error, `day ${upTo}`).toMatchObject({ code: "schedule_too_far" });
      }
      expect(await rows(db, "modern")).toEqual(before);
    });
  });

  test("refuses another era's catalogue, and a day that is not a whole number from 1", async () => {
    await withDb(async (db) => {
      await expect(ensureDaySchedule("medieval", 5, { db, catalogue: EARLY, from: 1 })).rejects.toThrow("the catalogue is not this era's");
      await expect(ensureDaySchedule("modern", 0, { db, catalogue: MODERN, from: 1 })).rejects.toThrow("upTo must be a whole number from 1");
    });
  });
});

describe("each era's gap (Peter, 10 December 2026: \"Do 8 apart\")", () => {
  test("the modern era's stored days are 8 places apart inside a day, an older era's 5, both kept against the day before", async () => {
    // 105 modern maps, as data release v0.4.0 has from 1880; 116 early modern spans
    const modern = modernOf(105, 1880);
    await withDb(async (db) => {
      for (const [upTo, seed] of [[30, 1], [70, 2]]) {
        await ensureDaySchedule("modern", upTo, { db, catalogue: modern, rng: seeded(seed), from: 1 });
        await ensureDaySchedule("early-modern", upTo, { db, catalogue: EARLY, rng: seeded(seed), from: 1, dataDir: FIXTURE });
      }
      // the first call starts two days before the day asked for, 28; three cycles of 105 places make 63 days
      const days = expectRules(await rows(db, "modern"), modern, { first: 28, gap: MODERN_DAY_GAP, across: true, acrossGap: DAY_GAP });
      expect(days).toHaveLength(63);
      expectWholeCycles(await rows(db, "modern"), modern, 105);

      const early = expectRules(await rows(db, "early-modern"), EARLY, { first: 28, gap: DAY_GAP, across: true });
      // the older era is not held to 8: some day of it has two maps closer than that
      const place = placer(EARLY);
      const closest = Math.min(...early.filter((d) => d.length === DAY_MAPS).flatMap((d) => d.flatMap((a) => d.filter((b) => b !== a).map((b) => Math.abs(place(a) - place(b))))));
      expect(closest).toBeLessThan(MODERN_DAY_GAP);
    });
  });
});

describe("the days before", () => {
  test("modern: the first cycle keeps away from the last R one-map days", async () => {
    await withDb(async (db) => {
      const history = range(9).map((i) => MODERN.maps[(i * 7) % 46]);
      await db.insert(daily).values(history.map((m, i) => ({ number: i + 1, mapId: m.id, year: m.startYear, viewLon: 0, viewLat: 0 })));
      for (const seed of range(12)) {
        await db.delete(dayRound);
        await ensureDaySchedule("modern", 10, { db, catalogue: MODERN, rng: seeded(seed), from: 10 });
        expectRules(await rows(db, "modern"), MODERN, { first: 10, gap: DAY_GAP, across: true, acrossGap: MODERN_ACROSS, history: history.map((m) => [m.id]) });
      }
    });
  });

  test("an older era: the first cycle keeps away from its last R one-map days, and 5 places from the last one", async () => {
    await withDb(async (db) => {
      const history = range(20).map((i) => EARLY.maps[(i * 37) % 116]);
      await db.insert(eraDaily).values(history.map((m, i) => ({ era: "early-modern" as const, number: i + 1, mapId: m.id, year: m.startYear, viewLon: 0, viewLat: 0 })));
      const last = EARLY.maps.indexOf(history.at(-1)!);
      for (const seed of range(12)) {
        await db.delete(dayRound);
        await ensureDaySchedule("early-modern", 21, { db, catalogue: EARLY, rng: seeded(seed), from: 21, dataDir: FIXTURE });
        const stored = await rows(db, "early-modern");
        expectRules(stored, EARLY, { first: 21, gap: DAY_GAP, across: true, history: history.map((m) => [m.id]) });
        for (const r of stored.filter((x) => x.number === 21)) expect(Math.abs(placer(EARLY)(r) - last)).toBeGreaterThanOrEqual(DAY_GAP);
      }
    });
  });

  test("a map a release renamed still counts as shown: in a one-map day, and in the open day", async () => {
    // twelve maps (R = 1); the release renamed B to E at B's years and kept an alias
    const before = modernOf(12);
    const B = before.maps[4].id;
    const E = idOf("e", 0);
    const after: Catalogue = {
      ...before,
      maps: before.maps.map((m) => (m.id === B ? { ...m, id: E } : m)),
      aliases: [{ id: B, startYear: before.maps[4].startYear, endYear: before.maps[4].endYear, to: E }],
    };
    await withDb(async (db) => {
      await db.insert(daily).values({ number: 9, mapId: B, year: before.maps[4].startYear, viewLon: 0, viewLat: 0 });
      for (const seed of range(20)) {
        await db.delete(dayRound);
        await ensureDaySchedule("modern", 10, { db, catalogue: after, rng: seeded(seed), from: 10 });
        const day10 = (await rows(db, "modern")).filter((r) => r.number === 10);
        expect(day10.map((r) => r.mapId), `seed ${seed}`).not.toContain(E);
      }
      // an open day whose first round shows B: the next cycle finishes it without E
      for (const seed of range(20)) {
        await db.delete(dayRound);
        await db.insert(dayRound).values({ era: "modern", number: 11, roundNo: 1, mapId: B, year: before.maps[4].startYear, viewLon: 0, viewLat: 0 });
        await ensureDaySchedule("modern", 11, { db, catalogue: after, rng: seeded(seed), from: 10 });
        const day11 = (await rows(db, "modern")).filter((r) => r.number === 11);
        expect(day11.map((r) => r.roundNo)).toEqual([1, 2, 3, 4, 5]);
        expect(day11.slice(1).map((r) => r.mapId), `seed ${seed}`).not.toContain(E);
      }
    });
  });
});

describe("never stops for the data", () => {
  test("0 maps is refused; 1 to 12, modern and older, go on cycle after cycle, every day five rounds", async () => {
    await withDb(async (db) => {
      await expect(ensureDaySchedule("modern", 5, { db, catalogue: modernOf(0), from: 1 })).rejects.toThrow("the catalogue has no maps");
      for (const n of range(12).map((i) => i + 1)) {
        await db.delete(dayRound);
        for (const [era, c] of [["modern", modernOf(n)], ["medieval", olderOf("medieval", n, 500)]] as const) {
          for (const [upTo, seed] of [[3, n], [4, n + 1], [20, n + 2]]) {
            expect(await ensureDaySchedule(era, upTo, { db, catalogue: c, rng: seeded(seed), from: 1, dataDir: FIXTURE })).toBe(true);
          }
          const days = byDay(await rows(db, era));
          expect(days.find((d) => d[0].number === 20), `${era}, ${n} maps`).toHaveLength(DAY_MAPS);
          // from five maps no map is twice in a day
          if (n >= DAY_MAPS) for (const d of days.slice(0, -1)) expect(new Set(d.map((r) => r.mapId)).size).toBe(DAY_MAPS);
        }
      }
    });
  });

  test("stored rounds of maps the data no longer has, and an open day with a hole, are passed over", async () => {
    await withDb(async (db) => {
      const gone = (number: number, roundNo: number) => ({ era: "modern" as const, number, roundNo, mapId: idOf("f", roundNo), year: 1700, viewLon: 0, viewLat: 0 });
      // a whole day of maps gone, then an open day of rounds 1, 2 and 4 (no code of ours leaves a hole; data might)
      await db.insert(dayRound).values([...[1, 2, 3, 4, 5].map((r) => gone(5, r)), gone(6, 1), gone(6, 2), gone(6, 4)]);
      await db.insert(daily).values({ number: 4, mapId: idOf("f", 9), year: 1700, viewLon: 0, viewLat: 0 });
      expect(await ensureDaySchedule("modern", 6, { db, catalogue: MODERN, rng: seeded(1), from: 4 })).toBe(true);
      const day6 = (await rows(db, "modern")).filter((r) => r.number === 6);
      expect(day6.map((r) => r.roundNo)).toEqual([1, 2, 4, 5]);
      expect(await ensureDaySchedule("modern", 30, { db, catalogue: MODERN, rng: seeded(2), from: 4 })).toBe(true);
      const stored = (await rows(db, "modern")).filter((r) => r.number > 6);
      expectRules(stored, MODERN, { first: 7, gap: DAY_GAP, across: true, acrossGap: MODERN_ACROSS });
    });
  });

  test("a catalogue that grows from 46 to 80 goes on, the new maps joining at the next cycle", async () => {
    const grown: Catalogue = { ...MODERN, firstYear: 1911, maps: [...modernOf(34, 1911, "b").maps, ...MODERN.maps] };
    await withDb(async (db) => {
      for (const [upTo, seed] of [[10, 1], [20, 2]]) await ensureDaySchedule("modern", upTo, { db, catalogue: MODERN, rng: seeded(seed), from: 1 });
      const before = await rows(db, "modern");
      for (const [upTo, seed] of [[21, 3], [80, 4]]) await ensureDaySchedule("modern", upTo, { db, catalogue: grown, rng: seeded(seed), from: 1 });
      const after = await rows(db, "modern");
      expect(after.slice(0, before.length)).toEqual(before);
      // R = 4 across the join (the old cycles' own), and the new maps come in
      expectRules(after, grown, { first: 8, gap: 0, across: false, r: 4 });
      expect(after.some((r) => r.mapId.startsWith("mb"))).toBe(true);
      // from the first cycle wholly in the grown catalogue, five maps a day 5 places apart
      const later = after.filter((r) => r.number > 40);
      for (const d of byDay(later).slice(0, -1)) {
        const place = placer(grown);
        for (const a of d) for (const b of d) if (a !== b) expect(Math.abs(place(a) - place(b))).toBeGreaterThanOrEqual(DAY_GAP);
      }
    });
  });
});
