// What the app asks the site when it starts, and again when somebody signs in or out (GET /api/app,
// site/src/server/app-status.ts): the oldest version of the app that still works, and whether this player is signed in.
// Nothing waits for the answer, and without one the last answer stands, so a bad connection never stops the game here.
import { useEffect, useState } from "react";
import { device } from "@/lib/device";
import type { AppStatus } from "@/server/app-status";
import { useRefreshes } from "./router";

/** The localStorage key the last answer is kept under, for the next start. It holds nothing about the player's games. */
const KEY = "gy_app_status";

/** Until the site has ever answered: every version works, and nobody is signed in. */
const FIRST: AppStatus = { minVersion: "1.0.0", signIn: true, signedIn: false };

function isStatus(value: unknown): value is AppStatus {
  if (typeof value !== "object" || value === null) return false;
  const { minVersion, signIn, signedIn } = value as Record<string, unknown>;
  return typeof minVersion === "string" && typeof signIn === "boolean" && typeof signedIn === "boolean";
}

/** The last answer since the app started, for when storage cannot hold it. */
let last: AppStatus | null = null;
/** How many times the site has been asked: only the newest question's answer counts. */
let asked = 0;

/** The last answer the site gave, at this start or an earlier one. */
export function keptStatus(): AppStatus {
  if (last !== null) return last;
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return isStatus(kept) ? kept : FIRST;
  } catch {
    return FIRST;
  }
}

/**
 * Asks the site. Never rejects: any failure, or an answer of another shape, gives the last answer again. So does an
 * answer overtaken by a later question: it may be from before the player signed out.
 */
export async function askStatus(): Promise<AppStatus> {
  const mine = ++asked;
  try {
    const response = await device().send("/api/app");
    const answer: unknown = await response.json();
    if (!response.ok || !isStatus(answer) || mine !== asked) return keptStatus();
    const { minVersion, signIn, signedIn } = answer;
    const status = { minVersion, signIn, signedIn };
    last = status;
    try {
      localStorage.setItem(KEY, JSON.stringify(status));
    } catch {
      // not kept: the next start asks again
    }
    return status;
  } catch {
    return keptStatus();
  }
}

export function useStatus(): AppStatus {
  const refreshes = useRefreshes();
  const [status, setStatus] = useState(keptStatus);
  useEffect(() => {
    let live = true;
    void askStatus().then((answer) => live && setStatus(answer));
    return () => {
      live = false;
    };
  }, [refreshes]);
  return status;
}

/**
 * Whether `version` is older than `min`, number by number, so 1.10.0 comes after 1.2.0. A `min` that is not three
 * numbers says nothing: a mistake there must not lock every player out.
 */
export function isTooOld(version: string, min: string): boolean {
  if (!/^\d+\.\d+\.\d+$/.test(min)) return false;
  const ours = version.split(".").map(Number);
  const oldest = min.split(".").map(Number);
  const differs = oldest.findIndex((n, i) => n !== ours[i]);
  return differs !== -1 && ours[differs] < oldest[differs];
}
