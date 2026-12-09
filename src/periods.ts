// Loader for data/periods.csv: which polity held which atoms from when to when, each row with a cited source.
// Parses RFC 4180 CSV with our own small parser and checks every row, so a bad row fails the build with its line number.
import { z } from "zod";
import { isAtomId } from "./atoms.ts";
import { EARLIEST_YEAR } from "./years.ts";

/** No row starts before this day: the table reaches back to 1 January of EARLIEST_YEAR at most. */
const EARLIEST_DAY = `${EARLIEST_YEAR}-01-01`;

export type Period = {
  polity: string;
  name: string;
  start: string;
  end: string | null;
  ruler: string | null;
  atoms: string[];
  source: string;
  sourceKind: "primary" | "official" | "secondary";
  note: string;
};

/**
 * Rulers that are not polities: a joint occupation by several powers, which holds no land of its own, so no row has it as its polity.
 * The value is the name the reveal gives it. Only the Allied Powers' occupations: Allied-held Italy in 1943 and 1944, and Germany, Austria and Japan after the Second World War.
 */
export const JOINT_RULERS: ReadonlyMap<string, string> = new Map([["allies", "Allied Powers"]]);

/** True for a row of occupied land: its note begins `occupied;`, after a leading `floor;` if it has one (docs/conventions.md, markers in `note`). */
export const isOccupied = (p: Pick<Period, "note">): boolean => /^(floor; )?occupied;/.test(p.note);

const COLUMNS = ["polity", "name", "start", "end", "ruler", "atoms", "source", "source_kind", "note"];

type Rec = { line: number; fields: string[]; bad: boolean };

/**
 * Splits CSV text into records, each tagged with the 1-based physical line it starts on (a quoted field may span lines).
 * Quoting is strict RFC 4180: a malformed record is reported once and flagged `bad`, never repaired.
 */
function parseCsv(text: string): { records: Rec[]; problems: string[] } {
  const records: Rec[] = [];
  const problems: string[] = [];
  let fields: string[] = [];
  let field = "";
  let quoted = false; // the current field started with a quote
  let inQuotes = false;
  let closed = false; // the quoted field's closing quote has been read
  let bad = false;
  let line = 1;
  let startLine = 1;
  const endRecord = () => {
    fields.push(field);
    // A line with nothing on it is not a record.
    if (!(fields.length === 1 && fields[0] === "" && !quoted)) records.push({ line: startLine, fields, bad });
    fields = [];
    field = "";
    quoted = false;
    closed = false;
    bad = false;
  };
  // One problem per record is enough; the rest of the record is still consumed so line numbers stay right.
  const flag = (detail: string) => {
    if (!bad) problems.push(`line ${startLine}: columns (${detail})`);
    bad = true;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else { inQuotes = false; closed = true; }
      } else {
        // A lone \r is a line break too (it is outside quotes), but \r\n counts once.
        if (c === "\n" || (c === "\r" && text[i + 1] !== "\n")) line++;
        field += c;
      }
    } else if (c === '"') {
      if (field === "" && !quoted) {
        inQuotes = true;
        quoted = true;
      } else if (closed) flag("text after closing quote");
      else flag("quote in unquoted field");
    } else if (c === ",") {
      fields.push(field);
      field = "";
      quoted = false;
      closed = false;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRecord();
      line++;
      startLine = line;
    } else if (closed) {
      flag("text after closing quote");
    } else {
      field += c;
    }
  }
  if (inQuotes) problems.push(`line ${startLine}: columns (unterminated quote)`);
  else if (field !== "" || fields.length > 0) endRecord();
  return { records, problems };
}

/** True for a real calendar day written YYYY-MM-DD. */
export function isRealDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === s;
}

// Omniatlas is reference only (docs/conventions.md, Peter 3 December 2026): it may be read, never cited.
const BANNED_HOSTS = ["wikipedia.org", "wikidata.org", "wikimedia.org", "omniatlas.com"];

/** True for an https page that may be cited: not Wikipedia, Wikidata, Wikimedia or Omniatlas. */
export function isCitableUrl(s: string): boolean {
  // Strict shape first: new URL() alone would accept "https:foo" and strings with spaces.
  if (!/^https:\/\/[^\s]+$/.test(s)) return false;
  let u: URL;
  try { u = new URL(s); } catch { return false; }
  if (u.protocol !== "https:") return false;
  // One trailing dot is the same host in DNS, so "wikipedia.org." must not slip past the ban.
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  return !BANNED_HOSTS.some((b) => host === b || host.endsWith("." + b));
}

// The atom id patterns have one home, src/atoms.ts, which builds the ids (isAtomId).
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const rowSchema = z
  .object({
    polity: z.string().regex(SLUG, "not a lowercase slug"),
    name: z.string().min(1, "empty"),
    start: z.string().refine(isRealDate, "not a YYYY-MM-DD date"),
    end: z.string().refine((s) => s === "" || isRealDate(s), "not a YYYY-MM-DD date"),
    ruler: z.string().refine((s) => s === "" || SLUG.test(s), "not a lowercase slug"),
    atoms: z
      .array(z.string().refine(isAtomId, "malformed atom id"))
      .min(1, "none listed")
      .refine((a) => new Set(a).size === a.length, "duplicate atom id"),
    source: z.string().refine(isCitableUrl, "must be an https URL, not Wikipedia, Wikidata, Wikimedia or Omniatlas"),
    source_kind: z.enum(["primary", "official", "secondary"], "must be primary, official or secondary"),
    note: z.string(),
  })
  .superRefine((r, ctx) => {
    if (isRealDate(r.start) && r.start < EARLIEST_DAY) {
      ctx.addIssue({ code: "custom", path: ["start"], message: `before ${EARLIEST_DAY}, the table's earliest day` });
    }
    if (isRealDate(r.start) && r.end !== "" && isRealDate(r.end) && r.end < r.start) {
      ctx.addIssue({ code: "custom", path: ["end"], message: "before start" });
    }
  });

/** Parses and checks the periods CSV. Throws one Error listing every problem as `line N: field (detail)`. */
export function loadPeriods(csv: string): Period[] {
  const text = csv.charCodeAt(0) === 0xfeff ? csv.slice(1) : csv;
  const { records, problems } = parseCsv(text);
  const header = records[0];
  if (!header || header.bad || header.line !== 1 || header.fields.length !== COLUMNS.length || header.fields.some((f, i) => f !== COLUMNS[i])) {
    throw new Error("line 1: header (expected exactly: " + COLUMNS.join(",") + ")");
  }

  const periods: Period[] = [];
  // Every polity named by a nine-column row, valid or not, so one bad row does not make its dependents look orphaned.
  const allPolities = new Set<string>();
  const rulers: { line: number; ruler: string }[] = [];
  for (const { line, fields, bad } of records.slice(1)) {
    if (bad) continue; // already reported by the parser
    if (fields.length !== COLUMNS.length) {
      problems.push(`line ${line}: columns (expected ${COLUMNS.length}, got ${fields.length})`);
      continue;
    }
    const raw: Record<string, unknown> = Object.fromEntries(COLUMNS.map((c, i) => [c, fields[i]]));
    raw.atoms = fields[5] === "" ? [] : fields[5].split(";").map((a) => a.trim());
    raw.source = fields[6].trim();
    allPolities.add(fields[0]);
    if (SLUG.test(fields[4])) rulers.push({ line, ruler: fields[4] });
    const parsed = rowSchema.safeParse(raw);
    if (!parsed.success) {
      const seen = new Set<string>();
      for (const issue of parsed.error.issues) {
        const msg = `line ${line}: ${String(issue.path[0] ?? "row")} (${issue.message})`;
        if (!seen.has(msg)) { seen.add(msg); problems.push(msg); }
      }
      continue;
    }
    const r = parsed.data;
    const occupied = isOccupied({ note: r.note });
    if (JOINT_RULERS.has(r.polity)) problems.push(`line ${line}: polity (${r.polity} is a joint occupier, not a polity)`);
    if (occupied && r.ruler === "") problems.push(`line ${line}: ruler (occupied land needs its occupier as ruler)`);
    if (JOINT_RULERS.has(r.ruler) && !occupied) problems.push(`line ${line}: ruler (${r.ruler} rules only occupied land)`);
    periods.push({
      polity: r.polity,
      name: r.name,
      start: r.start,
      end: r.end === "" ? null : r.end,
      ruler: r.ruler === "" ? null : r.ruler,
      atoms: r.atoms,
      source: r.source,
      sourceKind: r.source_kind,
      note: r.note,
    });
  }

  // A ruler must be some row's polity; checked after the loop, and on rows with other problems too, so row order does not matter.
  for (const { line, ruler } of rulers) {
    if (!allPolities.has(ruler) && !JOINT_RULERS.has(ruler)) problems.push(`line ${line}: ruler (no row has this polity)`);
  }

  if (problems.length > 0) {
    // By line, then by field name for two problems on one line.
    problems.sort((a, b) => Number(/^line (\d+)/.exec(a)![1]) - Number(/^line (\d+)/.exec(b)![1]) || (a < b ? -1 : a > b ? 1 : 0));
    throw new Error(problems.join("\n"));
  }
  return periods;
}
