// POST /api/ref: add one visit to a source tag's total for today (src/server/api.ts, refPost).
import { refPost } from "@/server/api";

export async function POST(request: Request): Promise<Response> {
  return refPost(request);
}
