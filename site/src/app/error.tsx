"use client";
// What a page shows when it fails while rendering (Next.js's error boundary, inside the root layout, so the foot line
// stays). The player sees a plain sentence, never the error itself: no message, no digest. A failure on the server is
// in the server's log; the game's own API failures are handled by the round and never reach this page.
//
// "Try again" calls `retry`, which Next.js 16's docs advise over `reset`: it fetches the page's content again and then
// renders it, so a passing failure on the server clears too, where `reset` would only render the same content again.
import Link from "next/link";

export default function Error({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="plain">
      <p className="plain-home">
        <Link href="/" prefetch={false}>Globeyear</Link>
      </p>
      <h1>Something went wrong.</h1>
      <div className="plain-actions">
        <button type="button" className="plain-retry" onClick={() => retry()}>
          Try again
        </button>
        <Link href="/" prefetch={false}>Play today&apos;s puzzle</Link>
      </div>
    </main>
  );
}
