// An older era's daily schedule in the database (ensureEraSchedule in src/server/schedule.ts), on the fixture's ancient
// era (12 maps, 60 BC to AD 59, one span across year 0) and medieval one (3 maps). Each test has a database of its own.
// Needs Postgres: `docker compose up -d --wait` in site/.
import { fileURLToPath } from "node:url";
import { asc, eq } from "drizzle-orm";
import { beforeAll, describe, expect, test } from "vitest";
import type { OlderEra } from "../../src/game/eras";
import { loadEra, spanFor } from "../../src/server/catalogue";
import type { Catalogue } from "../../src/server/catalogue";
import type { Db } from "../../src/server/db/client";
import { daily, eraDaily } from "../../src/server/db/schema";
import { MAX_SCHEDULE_GAP, ensureEraSchedule, gapFor } from "../../src/server/schedule";
import { seeded } from "../seeded";
import { requireDatabase, withDb } from "./helpers";

beforeAll(requireDatabase);

const FIXTURE = fileURLToPath(new URL("../fixtures/data", import.meta.url));
const ancient = loadEra("classical-ancient", FIXTURE)!;
const medieval = loadEra("medieval", FIXTURE)!;

async function rows(db: Db, era: OlderEra) {
  return db.select().from(eraDaily).where(eq(eraDaily.era, era)).orderBy(asc(eraDaily.number));
}

/** The place of a stored day's span in the era's list of spans in time order. */
const placeOf = (c: Catalogue, r: { mapId: string; year: number }) => {
  const spans = [...c.maps].sort((a, b) => a.startYear - b.startYear);
  return spans.indexOf(spanFor(c, r.mapId, r.year)!);
};

/** Days numbered from `first` with no gap, whole cycles of every span, two days running gapFor apart, years in their spans. */
function expectEraSchedule(stored: Awaited<ReturnType<typeof rows>>, c: Catalogue, first: number, days: number): void {
  const n = c.maps.length;
  expect(stored.map((r) => r.number)).toEqual(Array.from({ length: days }, (_, i) => first + i));
  for (const r of stored) {
    expect(spanFor(c, r.mapId, r.year), `day ${r.number}: ${r.year} on ${r.mapId}`).toBeDefined();
    expect(r.year).not.toBe(0);
  }
  const places = stored.map((r) => placeOf(c, r));
  for (let start = 0; start < places.length; start += n) {
    expect([...places.slice(start, start + n)].sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i));
  }
  for (let i = 1; i < places.length; i++) {
    expect(Math.abs(places[i] - places[i - 1]), `days ${stored[i - 1].number} and ${stored[i].number}`).toBeGreaterThanOrEqual(gapFor(n));
  }
}

describe("ensureEraSchedule", () => {
  test("the first call starts two days before the day asked for and writes a whole cycle, 5 maps apart day to day", async () => {
    await withDb(async (db) => {
      await ensureEraSchedule("classical-ancient", 10, { db, catalogue: ancient, rng: seeded(1) });
      expectEraSchedule(await rows(db, "classical-ancient"), ancient, 8, 12);
      // nothing in the modern schedule, nor in another era's
      expect(await db.select().from(daily)).toEqual([]);
      expect(await rows(db, "medieval")).toEqual([]);
    });
  });

  test("near the epoch it starts on day 1", async () => {
    await withDb(async (db) => {
      await ensureEraSchedule("medieval", 2, { db, catalogue: medieval, rng: seeded(2) });
      expectEraSchedule(await rows(db, "medieval"), medieval, 1, 3);
    });
  });

  test("later calls append whole cycles, and the gap holds across every join", async () => {
    await withDb(async (db) => {
      for (const [upTo, seed] of [[10, 1], [20, 2], [21, 3], [60, 4]]) {
        await ensureEraSchedule("classical-ancient", upTo, { db, catalogue: ancient, rng: seeded(seed) });
      }
      expectEraSchedule(await rows(db, "classical-ancient"), ancient, 8, 60);
    });
  });

  test("a day already scheduled changes nothing", async () => {
    await withDb(async (db) => {
      await ensureEraSchedule("classical-ancient", 10, { db, catalogue: ancient, rng: seeded(5) });
      const before = await rows(db, "classical-ancient");
      await ensureEraSchedule("classical-ancient", 19, { db, catalogue: ancient, rng: seeded(6) });
      await ensureEraSchedule("classical-ancient", 8, { db, catalogue: ancient, rng: seeded(6) });
      expect(await rows(db, "classical-ancient")).toEqual(before);
    });
  });

  test("many calls at once append one after another", async () => {
    await withDb(async (db) => {
      await Promise.all([10, 11, 25, 30, 12].map((upTo, i) => ensureEraSchedule("classical-ancient", upTo, { db, catalogue: ancient, rng: seeded(i + 1) })));
      const stored = await rows(db, "classical-ancient");
      expect(stored.at(-1)!.number).toBeGreaterThanOrEqual(30);
      expectEraSchedule(stored, ancient, stored[0].number, stored.length);
    });
  });

  test("refuses a day too far past the last stored one, writing nothing", async () => {
    await withDb(async (db) => {
      await ensureEraSchedule("medieval", 5, { db, catalogue: medieval, rng: seeded(1) });
      const before = await rows(db, "medieval");
      const error = await ensureEraSchedule("medieval", before.at(-1)!.number + MAX_SCHEDULE_GAP + 1, { db, catalogue: medieval }).catch((e: unknown) => e);
      expect(error).toMatchObject({ code: "schedule_too_far" });
      expect(await rows(db, "medieval")).toEqual(before);
    });
  });

  test("refuses another era's catalogue", async () => {
    await withDb(async (db) => {
      await expect(ensureEraSchedule("medieval", 5, { db, catalogue: ancient })).rejects.toThrow("the catalogue is not this era's");
    });
  });
});
