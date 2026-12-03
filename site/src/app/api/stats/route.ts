// GET /api/stats?date=YYYY-MM-DD: this player's own stats, for their local date (src/server/api.ts, statsGet).
import { connection } from "next/server";
import { statsGet } from "@/server/api";

export async function GET(request: Request): Promise<Response> {
  // Every answer depends on the request and its player, so the route must never be prerendered or cached: this says
  // so even if the handler ever stops reading the request first. (Next.js docs, api-reference/functions/connection.)
  await connection();
  return statsGet(request);
}
