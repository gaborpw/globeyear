// GET /api/daily?date=YYYY-MM-DD: the daily puzzle for the player's own local date (src/server/api.ts, dailyGet).
import { connection } from "next/server";
import { dailyGet } from "@/server/api";

export async function GET(request: Request): Promise<Response> {
  // Every answer depends on the request and its player, so the route must never be prerendered or cached: this says
  // so even if the handler ever stops reading the request first. (Next.js docs, api-reference/functions/connection.)
  await connection();
  return dailyGet(request);
}
