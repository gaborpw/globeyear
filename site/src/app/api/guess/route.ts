// POST /api/guess: score and store this player's one guess at a puzzle (src/server/api.ts, guessPost).
import { guessPost } from "@/server/api";

export async function POST(request: Request): Promise<Response> {
  return guessPost(request);
}
