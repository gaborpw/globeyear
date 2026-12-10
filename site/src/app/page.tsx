// The home page: today's All eras daily (docs/all-eras-daily.md; Peter, 10 December 2026, answer C: "All eras is
// home"), five maps a day, each from one of the eras. The Modern daily has its own address, /era/modern (section 5).
// The page itself is the same static HTML for everyone and holds no puzzle: the round asks the API for the day once it
// runs in the player's browser, for the player's own local date. When the data holds too few eras for an All eras day,
// the round plays the Modern daily in its place.
import type { Metadata } from "next";
import { AccountSlot } from "@/components/AccountButton";
import { Round } from "@/components/Round";
import { SITE_NAME, pageMetadata } from "@/lib/page-metadata";

export const metadata: Metadata = pageMetadata({ title: SITE_NAME, path: "/" });

export default function Home() {
  return <Round kind="daily" era="all" account={<AccountSlot />} />;
}
