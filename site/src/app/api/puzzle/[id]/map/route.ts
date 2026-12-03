// GET /api/puzzle/{id}/map: the puzzle's play file, exactly as built (src/server/api.ts, mapGet).
import { connection } from "next/server";
import { mapGet } from "@/server/api";

export async function GET(request: Request, ctx: RouteContext<"/api/puzzle/[id]/map">): Promise<Response> {
  // Answered at request time only, never prerendered or cached (see src/app/api/daily/route.ts).
  await connection();
  const { id } = await ctx.params;
  return mapGet(request, id);
}
