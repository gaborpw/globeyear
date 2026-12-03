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
 * The atoms of data release v0.1.0 (data/fingerprint-atoms.json), split by whether they were at least MIN_VISIBLE_KM2. Map ids are hashed from
 * who holds each of these, and the site's daily schedule stores the ids, so cutting an atom into smaller pieces later must not change them.
 */
export type Pins = { visible: string[]; hidden: string[] };

const sets = new WeakMap<Pins, { visible: Set<string>; all: Set<string> }>();
/** The pins as sets, made once per Pins object. */
function setsOf(pins: Pins): { visible: Set<string>; all: Set<string> } {
  let s = sets.get(pins);
  if (!s) sets.set(pins, (s = { visible: new Set(pins.visible), all: new Set([...pins.visible, ...pins.hidden]) }));
  return s;
}

/**
 * The pinned atom a current atom is part of: itself if pinned; for a piece cut from a pinned atom (`<pinned id>~<n>`), that atom; for a
 * province of a country that was pinned whole (`A1:XXX:...` with `A0:XXX` pinned), the country. Anything else stands for itself.
 */
export function unitOf(id: string, pins: Pins): string {
  const { all } = setsOf(pins);
  const pinned = (x: string) => all.has(x);
  if (pinned(id)) return id;
  const tilde = id.indexOf("~");
  if (tilde > 0) return unitOf(id.slice(0, tilde), pins);
  const province = /^A1:([A-Z0-9]{3}):/.exec(id);
  if (province && pinned(`A0:${province[1]}`)) return `A0:${province[1]}`;
  return id;
}

/**
 * The text that identifies a map: `<atomId>=<polity>|<ruler>` for each held atom of at least MIN_VISIBLE_KM2, sorted by atom id
 * (plain string order, not locale) and joined by `;`. The format is pinned because map ids are hashed from it and must not drift.
 * Throws for a held atom that is not in `atoms`, so a data error never drops land silently.
 *
 * With `pins`, atoms are first gathered into the pinned atoms they are part of. A pinned atom whose pieces all have one holder is written
 * once, under its pinned id, and is visible if the pin says so; so the text, and the map id, are what the release gave before any cut.
 * A pinned atom whose pieces have different holders is written piece by piece, each by its own area. Unpinned atoms stand for themselves.
 */
export function fingerprint(world: Map<string, Holder>, atoms: Atom[], pins?: Pins): string {
  const area = new Map(atoms.map(a => [a.id, a.areaKm2]));
  const units = new Map<string, Array<{ id: string; km2: number; holder: string }>>();
  for (const [id, holder] of world) {
    const km2 = area.get(id);
    if (km2 === undefined) throw new Error(`atom ${id} is held but not in the atom list`);
    const unit = pins ? unitOf(id, pins) : id;
    let list = units.get(unit);
    if (!list) units.set(unit, (list = []));
    list.push({ id, km2, holder: `${holder.polity}|${holder.ruler ?? ""}` });
  }
  const parts: string[] = [];
  for (const [unit, pieces] of units) {
    const one = pieces.every(p => p.holder === pieces[0].holder);
    if (pins && one && setsOf(pins).all.has(unit)) {
      if (setsOf(pins).visible.has(unit)) parts.push(`${unit}=${pieces[0].holder}`);
      continue;
    }
    for (const p of pieces) if (p.km2 >= MIN_VISIBLE_KM2) parts.push(`${p.id}=${p.holder}`);
  }
  return parts.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).join(";");
}

const idOf = (text: string) => "m" + createHash("sha256").update(text, "utf8").digest("hex").slice(0, 12);

/** Runs of consecutive years from `from` to `to` (inclusive) that share a fingerprint, each world read on 31 December. A map that returns later is a new span with the same id. */
export function distinctMaps(periods: Period[], atoms: Atom[], from: number, to: number, pins?: Pins): MapSpan[] {
  if (from > to) throw new Error(`from ${from} is after to ${to}`);
  const spans: MapSpan[] = [];
  let last = "";
  for (let year = from; year <= to; year++) {
    const text = fingerprint(worldAt(periods, `${year}-12-31`), atoms, pins);
    const prev = spans.at(-1);
    if (prev && text === last) prev.endYear = year;
    else spans.push({ id: idOf(text), startYear: year, endYear: year });
    last = text;
  }
  return spans;
}
