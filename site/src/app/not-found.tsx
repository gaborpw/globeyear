// The page for an address the site does not have, and for the development pages when they are off (src/proxy.ts).
// Next.js answers it with status 404. A Server Component with no Client Component in it, as the docs advise for the
// root not-found page, since it is sent with every route. It takes the theme that shows from the page's CSS and the
// root layout's theme script, as every page does (src/app/globals.css, src/game/theme.ts).
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Page not found · Globeyear",
};

export default function NotFound() {
  return (
    <main className="plain">
      <p className="plain-home">
        <Link href="/" prefetch={false}>Globeyear</Link>
      </p>
      <h1>Page not found</h1>
      <p>There is no page at this address.</p>
      <p className="plain-back">
        <Link href="/" prefetch={false}>Play today&apos;s puzzle</Link>
      </p>
    </main>
  );
}
