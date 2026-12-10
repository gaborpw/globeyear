// The home page: today's daily puzzle. The page itself is the same static HTML for everyone and holds no puzzle; the
// round asks the API for the day's puzzle once it runs in the player's browser, for the player's own local date.
import type { Metadata } from "next";
import { AccountSlot } from "@/components/AccountButton";
import { Round } from "@/components/Round";
import { SITE_NAME, pageMetadata } from "@/lib/page-metadata";

export const metadata: Metadata = pageMetadata({ title: SITE_NAME, path: "/" });

export default function Home() {
  return <Round kind="daily" account={<AccountSlot />} />;
}
