// GET /api/day?date=YYYY-MM-DD: the player's day of the daily for their own local date (src/server/api.ts, dayGet).
import { connection } from "next/server";
import { dayGet } from "@/server/api";

export async function GET(request: Request): Promise<Response> {
  // Every answer depends on the request and its player, so the route must never be prerendered or cached: this says
  // so even if the handler ever stops reading the request first. (Next.js docs, api-reference/functions/connection.)
  await connection();
  return dayGet(request);
}
