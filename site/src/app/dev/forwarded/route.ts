// GET /dev/forwarded: the forwarding headers this request arrived with, and the client address and site host the
// server takes from them (src/server/forwarded.ts), for measuring the platform's proxy once deployed (docs/deploy.md,
// "Step 4 checks"). A development page: it answers only in `next dev` or when GLOBEYEAR_DEV_PAGES is "1"; otherwise
// the proxy (src/proxy.ts) answers 404 with the not-found page, and this handler, which checks again, sends nothing.
import { connection } from "next/server";
import { devPagesOn } from "@/server/devpages";
import { forwardedReport } from "@/server/forwarded";
import { NO_STORE, json } from "@/server/http";

export async function GET(request: Request): Promise<Response> {
  // Decided per request, never when the site is built (Next.js docs, api-reference/functions/connection).
  await connection();
  if (!devPagesOn()) return new Response("Not found", { status: 404, headers: { "Cache-Control": NO_STORE } });
  return json(forwardedReport(request));
}
