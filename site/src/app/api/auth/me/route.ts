// GET /api/auth/me: the address signed in on this browser, or null (src/server/auth-api.ts, meGet). 404 while sign-in
// is dark.
import { meGet } from "@/server/auth-api";

export async function GET(request: Request): Promise<Response> {
  return meGet(request);
}
