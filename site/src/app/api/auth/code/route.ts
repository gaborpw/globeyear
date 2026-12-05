// POST /api/auth/code: email a sign-in code (src/server/auth-api.ts, codePost). 404 while sign-in is dark.
import { codePost } from "@/server/auth-api";

export async function POST(request: Request): Promise<Response> {
  return codePost(request);
}
