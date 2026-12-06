// POST /api/auth/delete-code: email a deletion code to the signed-in account's own address (src/server/auth-api.ts,
// deleteCodePost). 404 while sign-in is dark.
import { deleteCodePost } from "@/server/auth-api";

export async function POST(request: Request): Promise<Response> {
  return deleteCodePost(request);
}
