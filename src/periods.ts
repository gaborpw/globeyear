// Loader for data/periods.csv: which polity held which atoms from when to when, each row with a cited source.
// Parses RFC 4180 CSV with our own small parser and checks every row, so a bad row fails the build with its line number.
import { z } from "zod";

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

const COLUMNS = ["polity", "name", "start", "end", "ruler", "atoms", "source", "source_kind", "note"];

type Rec = { line: number; fields: string[] };

/** Splits CSV text into records, each tagged with the 1-based physical line it starts on (a quoted field may span lines). */
function parseCsv(text: string): { records: Rec[]; problems: string[] } {
  const records: Rec[] = [];
  const problems: string[] = [];
  let fields: string[] = [];
  let field = "";
  let quoted = false; // the current field started with a quote
  let inQuotes = false;
  let line = 1;
  let startLine = 1;
  const endRecord = () => {
    fields.push(field);
    // A line with nothing on it is not a record.
    if (!(fields.length === 1 && fields[0] === "" && !quoted)) records.push({ line: startLine, fields });
    fields = [];
    field = "";
    quoted = false;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else {
        if (c === "\n") line++;
        field += c;
      }
    } else if (c === '"' && field === "" && !quoted) {
      inQuotes = true;
      quoted = true;
    } else if (c === ",") {
      fields.push(field);
      field = "";
      quoted = false;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRecord();
      line++;
      startLine = line;
    } else {
      field += c;
    }
  }
  if (inQuotes) problems.push(`line ${startLine}: columns (unterminated quote)`);
  else if (field !== "" || fields.length > 0) endRecord();
  return { records, problems };
}

function isRealDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === s;
}

const BANNED_HOSTS = ["wikipedia.org", "wikidata.org", "wikimedia.org"];

function isCitableUrl(s: string): boolean {
  let u: URL;
  try { u = new URL(s); } catch { return false; }
  if (u.protocol !== "https:") return false;
  const host = u.hostname.toLowerCase();
  return !BANNED_HOSTS.some((b) => host === b || host.endsWith("." + b));
}

const ATOM_ID = /^(A0:[A-Z0-9]{3}|A1:[A-Z0-9]{3}:[A-Za-z0-9-]+)$/;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const rowSchema = z
  .object({
    polity: z.string().regex(SLUG, "not a lowercase slug"),
    name: z.string().min(1, "empty"),
    start: z.string().refine(isRealDate, "not a YYYY-MM-DD date"),
    end: z.string().refine((s) => s === "" || isRealDate(s), "not a YYYY-MM-DD date"),
    ruler: z.string().refine((s) => s === "" || SLUG.test(s), "not a lowercase slug"),
    atoms: z
      .array(z.string().regex(ATOM_ID, "malformed atom id"))
      .min(1, "none listed")
      .refine((a) => new Set(a).size === a.length, "duplicate atom id"),
    source: z.string().refine(isCitableUrl, "must be an https URL, not Wikipedia, Wikidata or Wikimedia"),
    source_kind: z.enum(["primary", "official", "secondary"], "must be primary, official or secondary"),
    note: z.string(),
  })
  .superRefine((r, ctx) => {
    if (isRealDate(r.start) && r.end !== "" && isRealDate(r.end) && r.end < r.start) {
      ctx.addIssue({ code: "custom", path: ["end"], message: "before start" });
    }
  });

/** Parses and checks the periods CSV. Throws one Error listing every problem as `line N: field (detail)`. */
export function loadPeriods(csv: string): Period[] {
  const text = csv.charCodeAt(0) === 0xfeff ? csv.slice(1) : csv;
  const { records, problems } = parseCsv(text);
  const header = records[0];
  if (!header || header.line !== 1 || header.fields.length !== COLUMNS.length || header.fields.some((f, i) => f !== COLUMNS[i])) {
    throw new Error("line 1: header (expected exactly: " + COLUMNS.join(",") + ")");
  }

  const periods: Period[] = [];
  const lines: number[] = [];
  // Every polity named by a well-shaped row, valid or not, so one bad row does not make its dependents look orphaned.
  const allPolities = new Set<string>();
  for (const { line, fields } of records.slice(1)) {
    if (fields.length !== COLUMNS.length) {
      problems.push(`line ${line}: columns (expected ${COLUMNS.length}, got ${fields.length})`);
      continue;
    }
    const raw: Record<string, unknown> = Object.fromEntries(COLUMNS.map((c, i) => [c, fields[i]]));
    raw.atoms = fields[5] === "" ? [] : fields[5].split(";").map((a) => a.trim());
    allPolities.add(fields[0]);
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
    lines.push(line);
  }

  // A ruler must be some row's polity; checked after the loop so row order does not matter.
  periods.forEach((p, i) => {
    if (p.ruler !== null && !allPolities.has(p.ruler)) problems.push(`line ${lines[i]}: ruler (no row has this polity)`);
  });

  if (problems.length > 0) {
    problems.sort((a, b) => Number(/^line (\d+)/.exec(a)![1]) - Number(/^line (\d+)/.exec(b)![1]));
    throw new Error(problems.join("\n"));
  }
  return periods;
}
