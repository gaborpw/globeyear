// The health check (src/server/health.ts), the address Railway asks before it sends players to a new deployment:
// 200 `{ ok: true }` once the map data is readable, the one error shape otherwise, and nothing else. It never reads
// the database, never makes a player or sets a cookie, and is never rate limited.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test, vi } from "vitest";
import { healthGet } from "../src/server/health";

const FIXTURE = fileURLToPath(new URL("./fixtures/data", import.meta.url));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("healthGet", () => {
  test("answers 200 { ok: true } with no-store and no cookie when the map data is readable", async () => {
    const response = healthGet({ dataDir: FIXTURE });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(await response.json()).toEqual({ ok: true });
  });

  test("never touches the database: it answers without DATABASE_URL", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const response = healthGet({ dataDir: FIXTURE });
    expect(response.status).toBe(200);
  });

  test("is not rate limited: a hundred checks in a row all answer 200", () => {
    const statuses = Array.from({ length: 100 }, () => healthGet({ dataDir: FIXTURE }).status);
    expect(new Set(statuses)).toEqual(new Set([200]));
  });

  test("answers 500 in the one error shape, naming no path, when the map data is missing", async () => {
    const empty = mkdtempSync(join(tmpdir(), "globeyear-health-"));
    const logged: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...args) => void logged.push(args.map(String).join(" ")));
    try {
      const response = healthGet({ dataDir: empty });
      expect(response.status).toBe(500);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      const body = await response.json();
      expect(body).toEqual({ error: expect.any(String), code: "internal", requestId: expect.stringMatching(UUID) });
      const sent = JSON.stringify(body);
      expect(sent).not.toContain(empty);
      expect(sent).not.toContain("index.json");
      // the log line names the route and the request id, never the error's message (which holds the path)
      expect(logged.join("\n")).toContain("GET /api/health");
      expect(logged.join("\n")).toContain(body.requestId);
      expect(logged.join("\n")).not.toContain(empty);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });
});
