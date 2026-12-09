// POST /api/auth/delete: delete the signed-in account, with its deletion code and DELETE typed (src/server/auth-api.ts,
// deleteAccountPost). 404 while sign-in is dark.
import { deleteAccountPost } from "@/server/auth-api";

export async function POST(request: Request): Promise<Response> {
  return deleteAccountPost(request);
}
