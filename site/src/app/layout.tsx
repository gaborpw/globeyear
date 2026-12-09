import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { SITE_NAME, SITE_ORIGIN, pageMetadata } from "@/lib/page-metadata";
import "./globals.css";

// The site's title, description and preview card (src/lib/page-metadata.ts), which a page without its own keeps, with
// no og:url: each playable page names its own. metadataBase makes every address in the tags absolute on the live
// site, whatever host a request came in on.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  ...pageMetadata({ title: SITE_NAME }),
};

// The page runs edge to edge on a phone (viewport-fit=cover), with its controls kept clear of the iPhone's home bar by
// env(safe-area-inset-*) in the CSS. An on-screen keyboard shrinks the page rather than covering it, where the browser
// supports that (Chrome on Android: interactive-widget), so the round's bar stays above the keyboard and the globe is
// drawn again at its new size. Pinch zoom is left on: the globe stops a pinch on itself from reaching the page.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: "#ece7dc",
};

/**
 * Renders nothing, and only once a request has come. It is what lets every page run under the Content Security
 * Policy's nonce (src/proxy.ts) and still be prerendered: with Cache Components a page's prerendered shell holds none
 * of Next.js's inline scripts, and Next.js writes them (the bootstrap and the page's data) when it finishes the page
 * for a request, with that request's nonce. A page with nothing left to finish would be sent whole as it was built,
 * its inline scripts without a nonce, and the policy would refuse them. This leaves every page something to finish.
 */
async function PerRequest() {
  await connection();
  return null;
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GB">
      <body>
        <div className="site">{children}</div>
        {/* The foot of every page (the plan's Global Constraints), with the Credits page (src/app/credits). */}
        <footer className="foot">
          Borders are approximate, drawn for world scale · <a href="/credits">Credits</a>
        </footer>
        <Suspense fallback={null}>
          <PerRequest />
        </Suspense>
      </body>
    </html>
  );
}
