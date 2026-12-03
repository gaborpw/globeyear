// GET /api/puzzle/{id}/names: the names of the puzzle's shapes, in the play file's order (src/server/api.ts, namesGet).
import { connection } from "next/server";
import { namesGet } from "@/server/api";

export async function GET(request: Request, ctx: RouteContext<"/api/puzzle/[id]/names">): Promise<Response> {
  // Answered at request time only, never prerendered or cached (see src/app/api/daily/route.ts).
  await connection();
  const { id } = await ctx.params;
  return namesGet(request, id);
}
