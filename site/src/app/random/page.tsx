// All eras' random sets (Peter, 16 December 2026: docs/all-eras-daily.md, section 7): five maps a set, each from one of
// the eras, as the All eras daily's are. The round resumes the player's open set or starts one. When the data holds
// too few eras for All eras, the round plays the Modern random rounds in their place.
import type { Metadata } from "next";
import { AccountSlot } from "@/components/AccountButton";
import { Round } from "@/components/Round";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata: Metadata = pageMetadata({ title: "Globeyear, all eras random year", path: "/random" });

export default function AllErasRandom() {
  return <Round kind="random" era="all" account={<AccountSlot />} />;
}
