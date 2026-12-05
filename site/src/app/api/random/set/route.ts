// POST /api/random/set: a new random set of five maps for this player; GET /api/random/set: the player's unfinished set
// to resume, or whether random play is one map at a time (src/server/api.ts, randomSetPost and randomSetGet).
import { connection } from "next/server";
import { randomSetGet, randomSetPost } from "@/server/api";

export async function POST(request: Request): Promise<Response> {
  return randomSetPost(request);
}

export async function GET(request: Request): Promise<Response> {
  // Every answer depends on the request and its player, so the route must never be prerendered or cached: this says
  // so even if the handler ever stops reading the request first. (Next.js docs, api-reference/functions/connection.)
  await connection();
  return randomSetGet(request);
}
