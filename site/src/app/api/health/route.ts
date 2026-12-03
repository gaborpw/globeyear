// GET /api/health: Railway's health check (src/server/health.ts). 200 `{ ok: true }` once the server is up and the
// map data is readable; no database, no player, no rate limit.
import { connection } from "next/server";
import { healthGet } from "@/server/health";

export async function GET(): Promise<Response> {
  // Asked for each new deployment, so it must run on the server every time, never be prerendered at build time
  // (Next.js docs, api-reference/functions/connection).
  await connection();
  return healthGet();
}
