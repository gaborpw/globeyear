// POST /api/random: a new random puzzle for this player (src/server/api.ts, randomPost). A POST is never cached.
import { randomPost } from "@/server/api";

export async function POST(request: Request): Promise<Response> {
  return randomPost(request);
}
