// The Support page: the address the App Store listing gives, and the app's own Support link. Its text is
// src/components/SupportText.tsx.
import type { Metadata } from "next";
import Link from "next/link";
import { SupportText } from "@/components/SupportText";

export const metadata: Metadata = {
  title: "Support · Globeyear",
  description: "Help with Globeyear and Globeyear for iPhone: streaks, the daily reminder, the widget and your account.",
};

export default function Support() {
  return (
    <main className="plain">
      <p className="plain-home">
        <Link href="/" prefetch={false}>Globeyear</Link>
      </p>
      <h1>Support</h1>
      <SupportText />
      <p className="plain-back">
        <Link href="/" prefetch={false}>Play today&apos;s puzzle</Link>
      </p>
    </main>
  );
}
