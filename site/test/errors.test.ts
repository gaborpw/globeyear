// The one error shape of the game API (src/server/errors.ts): { error, code, requestId }, a plain sentence for people,
// and a log line that names the request id and the kind of failure but never repeats an error's message.
import { DrizzleQueryError } from "drizzle-orm";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ApiError, MESSAGES, STATUS, answerError, fail, internal } from "../src/server/errors";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

afterEach(() => {
  vi.restoreAllMocks();
});

/** Everything written to the console's error and warn streams while `fn` runs, as one string. */
async function logged(fn: () => unknown): Promise<string> {
  const lines: unknown[][] = [];
  vi.spyOn(console, "error").mockImplementation((...args) => void lines.push(args));
  vi.spyOn(console, "warn").mockImplementation((...args) => void lines.push(args));
  vi.spyOn(console, "log").mockImplementation((...args) => void lines.push(args));
  await fn();
  return lines.map((args) => args.map(String).join(" ")).join("\n");
}

describe("fail", () => {
  test("writes { error, code, requestId } with the status, a fresh request id each time, and no-store", async () => {
    const one = fail("puzzle_retired", 410, "This puzzle was retired.");
    const two = fail("puzzle_retired", 410, "This puzzle was retired.");
    expect(one.status).toBe(410);
    expect(one.headers.get("cache-control")).toBe("private, no-store");
    const a = await one.json();
    const b = await two.json();
    expect(Object.keys(a).sort()).toEqual(["code", "error", "requestId"]);
    expect(a).toEqual({ error: "This puzzle was retired.", code: "puzzle_retired", requestId: expect.stringMatching(UUID) });
    expect(a.requestId).not.toBe(b.requestId);
  });

  test("the codes and their statuses", () => {
    expect(STATUS).toEqual({
      bad_request: 400,
      bad_date: 400,
      wrong_code: 400,
      signed_out: 401,
      not_found: 404,
      puzzle_retired: 410,
      too_many: 429,
      internal: 500,
    });
    for (const message of Object.values(MESSAGES)) expect(message).toMatch(/^[A-Z].*\.$/);
  });

  test("logs the code, the status and the request id", async () => {
    let requestId = "";
    const text = await logged(async () => {
      requestId = (await fail("bad_request", 400, MESSAGES.bad_request).json()).requestId;
    });
    expect(text).toContain(requestId);
    expect(text).toContain("bad_request");
  });
});

describe("internal", () => {
  test("logs where, the request id, and each error's name, code and constraint, never a message", async () => {
    // What Drizzle throws when a statement fails: its message holds the query and its parameters, here a player id.
    const playerId = "7d1c3e8a-5b2f-4c6d-9e0a-1b2c3d4e5f60";
    const cause = Object.assign(new Error(`duplicate key value violates unique constraint, Key (player_id)=(${playerId})`), {
      name: "PostgresError",
      code: "23505",
      constraint_name: "result_player_puzzle_unique",
    });
    const error = new DrizzleQueryError("insert into result values ($1, $2)", [playerId, 1950], cause);
    let body: { error: string; code: string; requestId: string } = { error: "", code: "", requestId: "" };
    const text = await logged(async () => {
      const answer = internal(error, "POST /api/guess");
      expect(answer.status).toBe(500);
      expect(answer.headers.get("cache-control")).toBe("private, no-store");
      body = await answer.json();
    });
    expect(body).toEqual({ error: MESSAGES.internal, code: "internal", requestId: expect.stringMatching(UUID) });
    expect(text).toContain("POST /api/guess");
    expect(text).toContain(body.requestId);
    expect(text).toContain("DrizzleQueryError");
    expect(text).toContain("PostgresError");
    expect(text).toContain("23505");
    expect(text).toContain("result_player_puzzle_unique");
    expect(text).not.toContain(playerId);
    expect(text).not.toMatch(/Failed query|params|insert into|duplicate key/);
    // People see a plain sentence, with nothing of the error in it.
    expect(JSON.stringify(body)).not.toMatch(/Drizzle|Postgres|23505|result_/);
  });

  test("copes with something thrown that is not an Error", async () => {
    const text = await logged(async () => {
      expect(internal("a string", "GET /api/daily").status).toBe(500);
      expect(internal(undefined, "GET /api/daily").status).toBe(500);
    });
    expect(text).not.toContain("a string");
  });
});

describe("answerError", () => {
  test("turns an ApiError into its answer and anything else into internal", async () => {
    const retired = answerError(new ApiError("puzzle_retired"), "GET /api/puzzle/[id]/map");
    expect(retired.status).toBe(410);
    expect((await retired.json()).code).toBe("puzzle_retired");
    await logged(async () => {
      const other = answerError(new Error("boom"), "GET /api/puzzle/[id]/map");
      expect(other.status).toBe(500);
      expect((await other.json()).code).toBe("internal");
    });
  });
});
