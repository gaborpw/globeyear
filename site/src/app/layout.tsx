import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Globeyear",
  description: "Guess the year of a world map.",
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

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GB">
      <body>
        <div className="site">{children}</div>
        {/* The foot of every page (the plan's Global Constraints). The Credits page comes with Task 11. */}
        <footer className="foot">
          Borders are approximate, drawn for world scale · <a href="/credits">Credits</a>
        </footer>
      </body>
    </html>
  );
}
