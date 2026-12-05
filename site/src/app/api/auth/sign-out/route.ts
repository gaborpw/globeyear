// POST /api/auth/sign-out: end this browser's session (src/server/auth-api.ts, signOutPost). 404 while sign-in is dark.
import { signOutPost } from "@/server/auth-api";

export async function POST(request: Request): Promise<Response> {
  return signOutPost(request);
}
