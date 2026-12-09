// GET /dev/outbox?to=<address>: the sign-in emails the development mailbox kept for that address, newest first
// (src/server/dev-outbox.ts), for the browser tests of sign-in (e2e/sign-in.spec.ts). A development page: it answers
// only in `next dev` or when GLOBEYEAR_DEV_PAGES is "1"; otherwise the proxy (src/proxy.ts) answers 404, and this
// handler, which checks again, sends nothing.
import { connection } from "next/server";
import { devPagesOn } from "@/server/devpages";
import { devOutboxFor } from "@/server/dev-outbox";
import { NO_STORE, json } from "@/server/http";

export async function GET(request: Request): Promise<Response> {
  await connection();
  if (!devPagesOn()) return new Response("Not found", { status: 404, headers: { "Cache-Control": NO_STORE } });
  const to = new URL(request.url).searchParams.get("to") ?? "";
  return json({ mails: devOutboxFor(to) });
}
