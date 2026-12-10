// A random year: a new random puzzle every time the page opens, and every time "Play a random year" is pressed on it.
// Like the home page, the HTML holds no puzzle: the round posts for a new one from the browser.
import type { Metadata } from "next";
import { AccountSlot } from "@/components/AccountButton";
import { Round } from "@/components/Round";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata: Metadata = pageMetadata({ title: "Globeyear, random year", path: "/random" });

export default function RandomYear() {
  return <Round kind="random" account={<AccountSlot />} />;
}
