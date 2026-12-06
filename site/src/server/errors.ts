// The one error shape of the game API: `{ error, code, requestId }`. `error` is a plain sentence for people, `code`
// says what went wrong for the page's code, and `requestId` is a fresh random id that is also in the server's log
// line for that error, so a report from a player can be matched to the log.
//
// Logs are one JSON line each and hold no values from the request: never a cookie, a player id, a body or a header.
// `internal` logs where the failure happened and each error's name, code and constraint, walking the chain of causes,
// but never an error's message: Drizzle writes a failed statement's parameters into its message ("Failed query: ...
// params: ..."), and those can hold a player id.
import "server-only";

/**
 * The Cache-Control of every answer of the game API, errors included: only the browser that asked may keep it
 * (private), and not even that browser stores it (no-store). The answers are per player and per moment, so no cache
 * anywhere may hand one to someone else or replay it. Lives here, the module the others build on; http.ts passes it on.
 */
export const NO_STORE = "private, no-store";

export type ErrorCode = "bad_request" | "bad_date" | "wrong_code" | "signed_out" | "not_found" | "puzzle_retired" | "too_many" | "internal";

/** The HTTP status of each code. */
export const STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  bad_date: 400,
  wrong_code: 400,
  signed_out: 401,
  not_found: 404,
  puzzle_retired: 410,
  too_many: 429,
  internal: 500,
};

/** The sentence people see for each code. */
export const MESSAGES: Record<ErrorCode, string> = {
  bad_request: "That request could not be understood.",
  bad_date: "That date has no puzzle here. Check the date on your device and try again.",
  wrong_code: "That code is wrong or has expired. Ask for a new one if it keeps failing.",
  signed_out: "You are signed out. Sign in again to keep playing with your account.",
  not_found: "There is no such puzzle.",
  puzzle_retired: "This puzzle was retired.",
  too_many: "Too many requests. Wait a minute and try again.",
  internal: "Something went wrong on our side. Try again in a moment.",
};

/** A refusal the player's request caused, with its code. The API answers it with `fail`; it is never logged as a fault. */
export class ApiError extends Error {
  readonly code: Exclude<ErrorCode, "internal">;

  constructor(code: Exclude<ErrorCode, "internal">) {
    super(MESSAGES[code]);
    this.name = "ApiError";
    this.code = code;
  }
}

/** Writes one log line as JSON. Every field is a fixed word, a code or a request id. */
function log(level: "warn" | "error", fields: Record<string, unknown>): void {
  const line = JSON.stringify({ level, ...fields });
  if (level === "error") console.error(line);
  else console.warn(line);
}

function answer(code: ErrorCode, status: number, message: string, requestId: string): Response {
  return Response.json({ error: message, code, requestId }, { status, headers: { "Cache-Control": NO_STORE } });
}

/** The answer to a refused request: `{ error: message, code, requestId }` with `status`, logged with its request id. */
export function fail(code: ErrorCode, status: number, message: string): Response {
  const requestId = crypto.randomUUID();
  log("warn", { requestId, code, status });
  return answer(code, status, message, requestId);
}

/** A short, fixed-form description of one error: its name, and its code and constraint when it has them. */
function describe(e: unknown): Record<string, string> {
  if (typeof e !== "object" || e === null) return { name: typeof e };
  const error = e as { name?: unknown; code?: unknown; constraint_name?: unknown; constraint?: unknown; constructor?: { name?: unknown } };
  const out: Record<string, string> = {};
  const name = typeof error.name === "string" && error.name !== "Error" ? error.name : error.constructor?.name;
  if (typeof name === "string") out.name = name.slice(0, 60);
  // Codes and constraint names are short words from Postgres, Node.js or this site's own code, never request data.
  if (typeof error.code === "string" || typeof error.code === "number") out.code = String(error.code).slice(0, 60);
  const constraint = error.constraint_name ?? error.constraint;
  if (typeof constraint === "string") out.constraint = constraint.slice(0, 100);
  return out;
}

/**
 * The answer to a failure on the server: a 500 with the plain sentence. Logs `where` (the route, like
 * "POST /api/guess"), the request id, and the name, code and constraint of the error and of each cause behind it
 * (up to four), never a message.
 */
export function internal(err: unknown, where: string): Response {
  const requestId = report(err, where);
  return answer("internal", STATUS.internal, MESSAGES.internal, requestId);
}

/**
 * Logs a failure as internal does, without answering it, and returns the log line's request id: for a failure the
 * request must not show, such as an email that could not be sent (src/server/auth-api.ts, codePost).
 */
export function report(err: unknown, where: string): string {
  const requestId = crypto.randomUUID();
  const chain: Record<string, string>[] = [];
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current !== undefined && current !== null; depth++) {
    chain.push(describe(current));
    current = typeof current === "object" ? (current as { cause?: unknown }).cause : undefined;
  }
  log("error", { requestId, code: "internal", status: 500, where, errors: chain });
  return requestId;
}

/** The answer to anything a handler throws: an ApiError's own code, and internal for anything else. */
export function answerError(err: unknown, where: string): Response {
  if (err instanceof ApiError) return fail(err.code, STATUS[err.code], err.message);
  return internal(err, where);
}
