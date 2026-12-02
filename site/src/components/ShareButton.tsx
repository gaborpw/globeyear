"use client";
// A Share button (Task 10b): the device's share sheet where there is one, else the clipboard (src/lib/share.ts). When
// the text was copied it says "Copied" for a moment, or "Could not copy" when nothing worked; through the share sheet,
// or when the player closes it, it keeps its own label, since the sheet itself showed what happened.
import { useEffect, useRef, useState } from "react";
import { shareOrCopy } from "../lib/share";

type Props = {
  /** The button's own label: "Share", "Share stats". */
  label: string;
  /** Builds the text when the button is pressed, so it is always the current one. */
  text: () => string;
  className: string;
};

export function ShareButton({ label, text, className }: Props) {
  const [said, setSaid] = useState<string | null>(null);
  const timer = useRef<number>(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onClick = async () => {
    const outcome = await shareOrCopy(text());
    window.clearTimeout(timer.current);
    if (outcome === "copied" || outcome === "failed") {
      setSaid(outcome === "copied" ? "Copied" : "Could not copy");
      timer.current = window.setTimeout(() => setSaid(null), 2500);
    } else setSaid(null);
  };

  return (
    <button type="button" className={className} onClick={onClick} aria-live="polite">
      {said ?? label}
    </button>
  );
}
