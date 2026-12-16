"use client";
// Counts a visit from a shared link that carries a source tag (globeyear.com/?ref=hn), once, and takes `ref` out of the
// address bar, so a reload or a link copied from the page never carries it on. In the root layout, so it runs on
// every page. Renders nothing.
//
// The address is cleaned before the count is sent, in the same tick, so React running the effect twice (development's
// Strict Mode) finds nothing the second time. A `ref` that is not a tag (src/lib/referral.ts) is taken out too, and not
// sent. Next.js takes the native history.replaceState into its router (its docs, "Linking and Navigating", "Native
// History API"), and no page reads its query on the client, so nothing else on the page changes.
import { useEffect } from "react";
import { sendRef } from "../lib/api";
import { refTagOf, withoutRef } from "../lib/referral";

export function RefCount(): null {
  useEffect(() => {
    const url = new URL(window.location.href);
    const clean = withoutRef(url);
    if (clean === null) return;
    window.history.replaceState(null, "", clean);
    const tag = refTagOf(url.searchParams);
    if (tag !== null) void sendRef(tag);
  }, []);
  return null;
}
