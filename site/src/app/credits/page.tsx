// The Credits page. Its text is src/components/CreditsText.tsx, which the iPhone app shows too; what is the site's own is
// the modern era's first year, from the data index. The index is read when the page is built, from the same data/ the
// image serves (site/Dockerfile).
import type { Metadata } from "next";
import Link from "next/link";
import { CreditsText } from "@/components/CreditsText";
import { loadCatalogue } from "@/server/catalogue";

export const metadata: Metadata = {
  title: "Credits · Globeyear",
  description: "Where Globeyear's borders come from, their licences, and the rules they follow.",
};

export default function Credits() {
  return (
    <main className="plain">
      <p className="plain-home">
        <Link href="/" prefetch={false}>Globeyear</Link>
      </p>
      <h1>Credits</h1>
      <CreditsText firstYear={loadCatalogue().firstYear} />
      <p className="plain-back">
        <Link href="/" prefetch={false}>Play today&apos;s puzzle</Link>
      </p>
    </main>
  );
}
