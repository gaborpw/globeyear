// GET /api/puzzle/{id}/spread: how everyone scored on a daily the player has played (src/server/api.ts, spreadGet).
import { connection } from "next/server";
import { spreadGet } from "@/server/api";

export async function GET(request: Request, ctx: RouteContext<"/api/puzzle/[id]/spread">): Promise<Response> {
  // Answered at request time only, never prerendered or cached (see src/app/api/daily/route.ts).
  await connection();
  const { id } = await ctx.params;
  return spreadGet(request, id);
}
