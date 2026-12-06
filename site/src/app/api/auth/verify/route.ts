// POST /api/auth/verify: check a sign-in code and sign in (src/server/auth-api.ts, verifyPost). 404 while sign-in is dark.
import { verifyPost } from "@/server/auth-api";

export async function POST(request: Request): Promise<Response> {
  return verifyPost(request);
}
