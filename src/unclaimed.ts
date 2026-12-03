// Loader for data/unclaimed.json: the atoms nobody is ever given, and land with no recorded state on given dates before 1945.
// The permanent list (`atoms`, with a reason per atom in `why`) is never claimed in any year. A `noState` entry lists atoms that no state held
// from `start` to `end` (both days included): on those days they are unclaimed and drawn as neutral land, and on no other day.
// The rules are in docs/conventions.md ("Before 1945: who actually held the land").
import { z } from "zod";
import { PROVINCE_ATOM_ID, WHOLE_ATOM_ID } from "./atoms.ts";
import { isRealDate } from "./periods.ts";
import { EARLIEST_YEAR, SEAM_YEAR } from "./years.ts";

/** Atoms no state held from `start` to `end`, both days included, with the reason. */
export type NoState = { atoms: string[]; start: string; end: string; why: string };
export type Unclaimed = { atoms: string[]; noState: NoState[] };

const FIRST_DAY = `${EARLIEST_YEAR}-01-01`;
const LAST_DAY = `${SEAM_YEAR - 1}-12-31`;
const isAtomId = (s: string) => WHOLE_ATOM_ID.test(s) || PROVINCE_ATOM_ID.test(s);

const noStateSchema = z
  .object({
    atoms: z
      .array(z.string().refine(isAtomId, "malformed atom id"))
      .min(1, "none listed")
      .refine(a => new Set(a).size === a.length, "an atom is listed twice"),
    start: z.string().refine(isRealDate, "not a YYYY-MM-DD date").refine(s => s >= FIRST_DAY, `before ${FIRST_DAY}`),
    end: z.string().refine(isRealDate, "not a YYYY-MM-DD date").refine(s => s <= LAST_DAY, `after ${LAST_DAY}: no-state land is only for the years before ${SEAM_YEAR}`),
    why: z.string().trim().min(1, "no reason given"),
  })
  .strict()
  .superRefine((e, ctx) => {
    if (isRealDate(e.start) && isRealDate(e.end) && e.end < e.start) ctx.addIssue({ code: "custom", path: ["end"], message: "before start" });
  });

const fileSchema = z.object({
  atoms: z.array(z.string().refine(isAtomId, "malformed atom id")),
  why: z.record(z.string(), z.string()),
  noState: z.array(noStateSchema).optional(),
});

/** Checks data/unclaimed.json. Throws `unclaimed.json: <path>: <problem>` for the first problems found, naming the entry and field. */
export function loadUnclaimed(json: unknown): Unclaimed {
  const parsed = fileSchema.safeParse(json);
  if (!parsed.success) {
    const where = (path: PropertyKey[]) => path.map((p, i) => (typeof p === "number" ? `[${p}]` : i === 0 ? String(p) : `.${String(p)}`)).join("");
    throw new Error(parsed.error.issues.slice(0, 5).map(i => `unclaimed.json: ${where(i.path)}: ${i.message}`).join("\n"));
  }
  const { atoms, why } = parsed.data;
  // Every permanent atom says why it is never given to anyone.
  const silent = atoms.find(a => (why[a] ?? "").trim() === "");
  if (silent !== undefined) throw new Error(`unclaimed.json: why: ${silent} has no reason`);
  const noState = parsed.data.noState ?? [];
  const permanent = new Set(atoms);
  noState.forEach((e, i) => {
    const hit = e.atoms.find(a => permanent.has(a));
    if (hit !== undefined) throw new Error(`unclaimed.json: noState[${i}].atoms: ${hit} is in the permanent list, which is unclaimed in every year`);
  });
  // Two entries for one atom on overlapping days would say the same thing twice, and one of them is a mistake.
  for (let i = 0; i < noState.length; i++) {
    for (let j = i + 1; j < noState.length; j++) {
      const [a, b] = [noState[i], noState[j]];
      const shared = a.atoms.find(x => b.atoms.includes(x));
      if (shared !== undefined && a.start <= b.end && b.start <= a.end) {
        throw new Error(`unclaimed.json: noState[${i}] and noState[${j}] both list ${shared} on overlapping days`);
      }
    }
  }
  return { atoms, noState };
}

/** The atoms listed as having no recorded state on `date` (YYYY-MM-DD). */
export function noStateOn(entries: NoState[], date: string): Set<string> {
  const out = new Set<string>();
  for (const e of entries) if (e.start <= date && date <= e.end) for (const a of e.atoms) out.add(a);
  return out;
}
