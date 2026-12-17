// GET /api/app: what the iPhone app asks when it starts (src/server/app-status.ts).
import { connection } from "next/server";
import { appStatusGet } from "@/server/app-status";

export async function GET(request: Request): Promise<Response> {
  // Every answer depends on the request and on the settings at that moment, so it must never be prerendered.
  await connection();
  return appStatusGet(request);
}
