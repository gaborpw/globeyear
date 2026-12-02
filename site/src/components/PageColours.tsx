"use client";
// The page's paper and ink from the palette the player picked (usePalette.ts), as the round sets them (Round.tsx), so
// the Credits page looks like the game. Renders nothing. The colours are set through the style object, which
// the Content Security Policy allows; no inline style is written into the HTML.
import { useEffect } from "react";
import { PALETTES } from "../game/palette";
import { usePalette } from "./usePalette";

export function PageColours() {
  const [palette] = usePalette();
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--paper", PALETTES[palette].paper);
    root.style.setProperty("--ink", PALETTES[palette].ink);
    return () => {
      root.style.removeProperty("--paper");
      root.style.removeProperty("--ink");
    };
  }, [palette]);
  return null;
}
