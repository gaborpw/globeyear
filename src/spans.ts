// Distinct maps: runs of years whose world looks the same at globe scale. A run is the game's answer span.
// A map is fingerprinted by who holds each visible atom (polity and ruler, never names), so a rename never splits a span.
import { createHash } from "node:crypto";
import type { Atom } from "./atoms.ts";
import type { Period } from "./periods.ts";
import type { Holder } from "./world.ts";
import { worldAt } from "./world.ts";

/** An atom smaller than this is left out of the fingerprint, whoever holds it: a change that small cannot be seen on a globe, so it must not split a span. */
export const MIN_VISIBLE_KM2 = 3000;

export type MapSpan = { id: string; startYear: number; endYear: number };

/**
 * The text that identifies a map: `<atomId>=<polity>|<ruler>` for each held atom of at least MIN_VISIBLE_KM2, sorted by atom id
 * (plain string order, not locale) and joined by `;`. The format is pinned because map ids are hashed from it and must not drift.
 * Throws for a held atom that is not in `atoms`, so a data error never drops land silently.
 */
export function fingerprint(world: Map<string, Holder>, atoms: Atom[]): string {
  const area = new Map(atoms.map(a => [a.id, a.areaKm2]));
  const parts: string[] = [];
  for (const [id, holder] of world) {
    const km2 = area.get(id);
    if (km2 === undefined) throw new Error(`atom ${id} is held but not in the atom list`);
    if (km2 < MIN_VISIBLE_KM2) continue;
    parts.push(`${id}=${holder.polity}|${holder.ruler ?? ""}`);
  }
  return parts.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).join(";");
}

const idOf = (text: string) => "m" + createHash("sha256").update(text, "utf8").digest("hex").slice(0, 12);

/** Runs of consecutive years from `from` to `to` (inclusive) that share a fingerprint, each world read on 31 December. A map that returns later is a new span with the same id. */
export function distinctMaps(periods: Period[], atoms: Atom[], from: number, to: number): MapSpan[] {
  if (from > to) throw new Error(`from ${from} is after to ${to}`);
  const spans: MapSpan[] = [];
  let last = "";
  for (let year = from; year <= to; year++) {
    const text = fingerprint(worldAt(periods, `${year}-12-31`), atoms);
    const prev = spans.at(-1);
    if (prev && text === last) prev.endYear = year;
    else spans.push({ id: idOf(text), startYear: year, endYear: year });
    last = text;
  }
  return spans;
}
