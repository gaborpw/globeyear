// The shapes of the compiled map files (index.json and each map's reveal file), checked with Zod.
// Shared by the server's catalogue (src/server/catalogue.ts) and the data step (scripts/sync-data.ts).
// This file reads nothing and holds no data, so it does not import "server-only": the data step runs under plain
// Node, where that package throws on import. Anything that reads the map files lives in catalogue.ts, which does.
// It imports only packages, never another file of ours, so Node's built-in TypeScript support can load it as it is
// (which is also why the eras' names are written out here rather than imported from src/game/eras.ts).
//
// The modern index is data/index.json; an older era's is data/eras/<era>/index.json, in the same shape, and also names
// its source and credit, which are not kept. Years before AD 1 are negative and there is no year 0, so no year may be 0.
// An index may carry `aliases` (data releases from the one after v0.2.0): an id of an earlier release that this one no
// longer draws at some years, and the id it draws there now (src/aliases.ts at the repository root). A release without
// them has none; spanFor (src/server/catalogue.ts) follows them.
import { z } from "zod";

/** A map id: "m" and twelve lower-case hex digits. Nothing else may reach a file path. */
export const MAP_ID = /^m[0-9a-f]{12}$/;

export function isMapId(id: unknown): id is string {
  return typeof id === "string" && MAP_ID.test(id);
}

/** The modern era and the three older ones, as src/game/eras.ts names them. */
export const CATALOGUE_ERAS = ["modern", "classical-ancient", "medieval", "early-modern"] as const;
export type CatalogueEra = (typeof CATALOGUE_ERAS)[number];

export type MapEntry = { id: string; startYear: number; endYear: number; clues: string[] };
/** `id`, at the years `startYear` to `endYear` (both included), is the map `to` now: a map an earlier release called `id`. */
export type Alias = { id: string; startYear: number; endYear: number; to: string };
export type Catalogue = { era: CatalogueEra; firstYear: number; lastYear: number; maps: MapEntry[]; aliases?: Alias[] };
/** One name per shape; `occupied: true` only on occupied land, whose ruler is its occupier (data releases before it carry no such mark). */
export type Reveal = { names: Array<{ name: string | null; ruler: string | null; occupied?: true }> };

const year = z.number().int();

const entrySchema = z.object({
  id: z.string().regex(MAP_ID, "bad map id"),
  startYear: year,
  endYear: year,
  clues: z.array(z.string()),
});

const aliasSchema = z.object({
  id: z.string().regex(MAP_ID, "bad map id"),
  startYear: year,
  endYear: year,
  to: z.string().regex(MAP_ID, "bad map id"),
});

const catalogueSchema = (era: CatalogueEra) =>
  z
    .object({
      era: z.literal(era),
      firstYear: year,
      lastYear: year,
      maps: z.array(entrySchema).min(1, "at least one map is needed"),
      aliases: z.array(aliasSchema).optional(),
    })
    .superRefine((c, ctx) => {
      const noZero = (value: number, path: Array<string | number>) => {
        if (value === 0) ctx.addIssue({ code: "custom", path, message: "there is no year 0" });
      };
      noZero(c.firstYear, ["firstYear"]);
      noZero(c.lastYear, ["lastYear"]);
      c.maps.forEach((m, i) => {
        noZero(m.startYear, ["maps", i, "startYear"]);
        noZero(m.endYear, ["maps", i, "endYear"]);
      });
      if (c.firstYear > c.lastYear) ctx.addIssue({ code: "custom", path: ["firstYear"], message: "firstYear is after lastYear" });
      c.maps.forEach((m, i) => {
        if (m.startYear > m.endYear) ctx.addIssue({ code: "custom", path: ["maps", i, "startYear"], message: "startYear is after endYear" });
        if (m.startYear < c.firstYear || m.endYear > c.lastYear) {
          ctx.addIssue({ code: "custom", path: ["maps", i], message: "the span is not inside firstYear..lastYear" });
        }
      });
      // An alias leads only to a map drawn at every one of its years, only where its own id is not drawn, and one id's
      // aliases never share a year, so a stored id and year resolve to exactly one entry.
      const covers = (m: { startYear: number; endYear: number }, a: Alias) => m.startYear <= a.startYear && a.endYear <= m.endYear;
      const meets = (m: { startYear: number; endYear: number }, a: Alias) => m.startYear <= a.endYear && a.startYear <= m.endYear;
      c.aliases?.forEach((a, i) => {
        const at = (message: string, path: Array<string | number> = []) => ctx.addIssue({ code: "custom", path: ["aliases", i, ...path], message });
        noZero(a.startYear, ["aliases", i, "startYear"]);
        noZero(a.endYear, ["aliases", i, "endYear"]);
        if (a.startYear > a.endYear) at("startYear is after endYear", ["startYear"]);
        if (a.startYear < c.firstYear || a.endYear > c.lastYear) at("the alias is not inside firstYear..lastYear");
        if (!c.maps.some((m) => m.id === a.to && covers(m, a))) at("its map is not drawn at all its years");
        if (c.maps.some((m) => m.id === a.id && meets(m, a))) at("the id has a span there");
        if (c.aliases!.some((b, j) => j < i && b.id === a.id && meets(b, a))) at("overlaps another alias of the same id");
      });
    });

const revealSchema = z.object({
  names: z.array(z.object({ name: z.string().nullable(), ruler: z.string().nullable(), occupied: z.literal(true).optional() })),
});

/** Where each problem is and what it is, never the values themselves: `maps[1].endYear: Invalid input: ...`. */
function describe(error: z.ZodError, label: string): string {
  const where = (path: PropertyKey[]) =>
    path.map((p, i) => (typeof p === "number" ? `[${p}]` : i === 0 ? String(p) : `.${String(p)}`)).join("") || "(top level)";
  const lines = error.issues.slice(0, 5).map((issue) => `${where(issue.path)}: ${issue.message}`);
  if (error.issues.length > 5) lines.push(`and ${error.issues.length - 5} more`);
  return `${label} is not valid: ${lines.join("; ")}`;
}

/** JSON text to a value. The parser's own message can quote the text, so the error names only the file. */
export function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} is not valid JSON`);
  }
}

/** The index of `era` (the modern one unless named), checked; any other key it holds (an era's source, credit) is left out. */
export function parseCatalogue(value: unknown, label: string, era: CatalogueEra = "modern"): Catalogue {
  const result = catalogueSchema(era).safeParse(value);
  if (!result.success) throw new Error(describe(result.error, label));
  return result.data;
}

export function parseReveal(value: unknown, label: string): Reveal {
  const result = revealSchema.safeParse(value);
  if (!result.success) throw new Error(describe(result.error, label));
  return result.data;
}
