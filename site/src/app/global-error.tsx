"use client";
// What the site shows when the root layout itself fails (error.tsx sits inside the layout and cannot catch that). It
// takes the layout's place, so it brings its own <html> and <body>, the site's styles and the foot line. As in
// error.tsx: a plain sentence, never the error's message or digest, and "Try again" (retry). The links home are plain
// ones, not <Link>: the root layout just failed, so a whole new page load is the surer way back.
import "./globals.css";

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en-GB">
      <body>
        <title>Globeyear</title>
        <div className="site">
          <main className="plain">
            <p className="plain-home">
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full page load, see above */}
              <a href="/">Globeyear</a>
            </p>
            <h1>Something went wrong.</h1>
            <div className="plain-actions">
              <button type="button" className="plain-retry" onClick={() => retry()}>
                Try again
              </button>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full page load, see above */}
              <a href="/">Play today&apos;s puzzle</a>
            </div>
          </main>
        </div>
        <footer className="foot">
          Borders are approximate, drawn for world scale · <a href="/credits">Credits</a>
        </footer>
      </body>
    </html>
  );
}
