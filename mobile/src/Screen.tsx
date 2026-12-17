// The frame of the app's reading screens (account, credits), in the site's plain pages' look (site/src/app/globals.css),
// with a Back button where those pages have the site's name.
import type { ReactNode } from "react";
import { back } from "./router";

export function Screen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="plain app-screen">
      <button type="button" className="app-back" onClick={back}>
        <svg viewBox="0 0 12 20" width="12" height="20" aria-hidden="true" focusable="false">
          <path d="M10 2 2 10l8 8" />
        </svg>
        Back
      </button>
      <h1>{title}</h1>
      {children}
    </main>
  );
}
