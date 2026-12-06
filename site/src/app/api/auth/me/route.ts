// GET /api/auth/me: the address signed in on this browser, or null (src/server/auth-api.ts, meGet). 404 while sign-in
// is dark.
import { connection } from "next/server";
import { meGet } from "@/server/auth-api";

export async function GET(request: Request): Promise<Response> {
  // Every answer depends on the request and on SIGN_IN at that moment, so the route must never be prerendered or
  // cached: without this, a build with sign-in dark keeps its 404 for good (found by e2e/sign-in.spec.ts).
  await connection();
  return meGet(request);
}
