// POST /api/auth/sign-out-everywhere: end every session of this browser's account (src/server/auth-api.ts,
// signOutEverywherePost). 404 while sign-in is dark.
import { signOutEverywherePost } from "@/server/auth-api";

export async function POST(request: Request): Promise<Response> {
  return signOutEverywherePost(request);
}
