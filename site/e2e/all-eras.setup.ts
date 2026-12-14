// Before the browser tests: today's All eras day (docs/all-eras-daily.md), stored with an Ancient map in it, so the
// specs can check a map with BC years on the slider every run. The day is otherwise drawn at random on its first
// request, and a given era is missing from 15% of days. The draw itself is tested in test/all-eras-day.test.ts and
// test/db/all-eras-schedule.db.test.ts; this writes a day as ensureAllErasDay would, five rounds of the eras the data
// holds, at most two of one, from the data's own maps. It runs first (a project every other one depends on), against
// the database the servers share, which is a fresh one in CI. With no older era in the data it writes nothing: the home
// page then plays the Modern daily, and the All eras specs skip.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { expect, test as setup } from "@playwright/test";
import { localTarget } from "../test/db/target";

type Span = { id: string; startYear: number; endYear: number };
const DATA = join(process.cwd(), "data");
const indexOf = (file: string): Span[] => (JSON.parse(readFileSync(file, "utf8")) as { maps: Span[] }).maps;
/** An era's places: an older era's spans in time order, the modern era's maps (each id once) in time order. */
function placesOf(era: string): Span[] {
  const file = era === "modern" ? join(DATA, "index.json") : join(DATA, "eras", era, "index.json");
  if (!existsSync(file)) return [];
  const spans = indexOf(file).sort((a, b) => a.startYear - b.startYear);
  return era === "modern" ? spans.filter((s, i) => spans.findIndex((t) => t.id === s.id) === i) : spans;
}

/** The browser's own date, as the page asks for it: the tests' browsers keep this machine's time zone. */
function localDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

setup("today's All eras day holds an Ancient map", async ({ request }) => {
  const eras = ["classical-ancient", "modern", "medieval", "early-modern", "classical-ancient"];
  if (!existsSync(join(DATA, "eras", "classical-ancient", "index.json")) || !existsSync(join(DATA, "eras", "medieval", "index.json"))) return;
  const held = eras.filter((era) => placesOf(era).length > 0);
  // the day's number, from the Modern daily (which draws no All eras day)
  const daily = await request.get(`/api/daily?date=${localDate()}`);
  expect(daily.status()).toBe(200);
  const { number } = (await daily.json()) as { number: number };
  // places far apart in each era, as the draw's gaps keep them
  const picks: Record<string, number[]> = { "classical-ancient": [0.2, 0.75], modern: [0.4], medieval: [0.5], "early-modern": [0.3] };
  const used: Record<string, number> = {};
  const rows = held.map((era, k) => {
    const places = placesOf(era);
    const at = picks[era][used[era] ?? 0];
    used[era] = (used[era] ?? 0) + 1;
    const span = places[Math.floor(at * (places.length - 1))];
    const year = span.startYear === 0 ? 1 : span.startYear;
    return { number, round_no: k + 1, era, map_id: span.id, year, view_lon: 0, view_lat: 0 };
  });
  const sql = postgres(localTarget(process.env, "the browser tests").url, { max: 1, onnotice: () => {} });
  try {
    for (const r of rows) {
      await sql`insert into all_eras_round ${sql(r)} on conflict do nothing`;
    }
    const stored = await sql<{ era: string }[]>`select era from all_eras_round where number = ${number}`;
    expect(stored, "today's All eras day was drawn before this setup ran: run the browser tests on a fresh database").toContainEqual({ era: "classical-ancient" });
  } finally {
    await sql.end();
  }
});
