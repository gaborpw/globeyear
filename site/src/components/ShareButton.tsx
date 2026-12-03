"use client";
// A Share button (Task 10b): the device's share sheet where there is one, else the clipboard (src/lib/share.ts). When
// the text was copied it says "Copied" for a moment, or "Could not copy" when nothing worked; through the share sheet
// it keeps its own label, since the sheet itself showed what happened.
//
// A share sheet that ends with an AbortError was closed by the player, or had nowhere to share to: the two look the
// same, so nothing is copied by itself. A Copy button appears beside Share instead, and goes once it has copied.
//
// One share or copy at a time: a press while one is still going does nothing. Otherwise a slow first attempt that
// fails could replace the "Copied" of a second one that worked, and a second press would find the share sheet still
// open. The guard is a ref, so it holds from the first press on, before React draws the page again.
import { useEffect, useRef, useState } from "react";
import type { MouseEvent } from "react";
import { copy, shareOrCopy } from "../lib/share";

type Props = {
  /** The button's own label: "Share", "Share stats". */
  label: string;
  /** Builds the text when the button is pressed, so it is always the current one. */
  text: () => string;
  className: string;
  /** The Copy button's class; className when not given. */
  copyClassName?: string;
};

/** What a button says for a moment in place of its label: on Share, or on Copy. */
type Said = { on: "share" | "copy"; text: string };

export function ShareButton({ label, text, className, copyClassName = className }: Props) {
  const [said, setSaid] = useState<Said | null>(null);
  const [offerCopy, setOfferCopy] = useState(false);
  const timer = useRef<number>(0);
  const busy = useRef(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  /** Shows `text` on one button for a moment, then its label again, and runs `after`. */
  const say = (on: Said["on"], words: string, after?: () => void) => {
    window.clearTimeout(timer.current);
    setSaid({ on, text: words });
    timer.current = window.setTimeout(() => {
      setSaid(null);
      after?.();
    }, 2500);
  };

  /** Runs `action` unless one is already going. */
  const once = async (action: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await action();
    } finally {
      busy.current = false;
    }
  };

  const onShare = (event: MouseEvent<HTMLButtonElement>) => {
    const from = event.currentTarget;
    return once(async () => {
      const outcome = await shareOrCopy(text(), from);
      setOfferCopy(outcome === "cancelled");
      if (outcome === "copied" || outcome === "failed") say("share", outcome === "copied" ? "Copied" : "Could not copy");
      else {
        window.clearTimeout(timer.current);
        setSaid(null);
      }
    });
  };

  const onCopy = (event: MouseEvent<HTMLButtonElement>) => {
    const from = event.currentTarget;
    return once(async () => {
      if (await copy(text(), from)) say("copy", "Copied", () => setOfferCopy(false));
      else say("copy", "Could not copy");
    });
  };

  return (
    <>
      <button type="button" className={className} onClick={onShare} aria-live="polite">
        {said?.on === "share" ? said.text : label}
      </button>
      {offerCopy ? (
        <button type="button" className={copyClassName} onClick={onCopy} aria-live="polite">
          {said?.on === "copy" ? said.text : "Copy"}
        </button>
      ) : null}
    </>
  );
}
