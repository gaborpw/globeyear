"use client";
// The palette the player picked, kept on this device (localStorage, gy_palette), as React state. The server and the
// first render after it use the default, Ink and wash; the kept palette takes over as soon as the page is live.
// Another tab changing it changes it here too.
import { useCallback, useSyncExternalStore } from "react";
import { DEFAULT_PALETTE, PALETTE_KEY, loadPalette, savePalette } from "../game/palette";
import type { PaletteName } from "../game/palette";

const listeners = new Set<() => void>();
/** The palette picked in this tab when storage would not keep it, so the choice still lasts while the page is open. */
let unkept: PaletteName | null = null;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // another tab saved a palette (or cleared storage): what it saved now wins over a choice this tab could not keep
  const onStorage = (event: StorageEvent) => {
    if (event.key !== PALETTE_KEY && event.key !== null) return;
    unkept = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function current(): PaletteName {
  return unkept ?? loadPalette();
}

function choose(name: PaletteName): void {
  unkept = savePalette(name) ? null : name;
  for (const listener of listeners) listener();
}

/** The store behind usePalette, for its tests: subscribe as React does, read the palette, and pick one. */
export const paletteStore = { subscribe, current, choose };

export function usePalette(): [PaletteName, (name: PaletteName) => void] {
  const palette = useSyncExternalStore(subscribe, current, () => DEFAULT_PALETTE);
  const setPalette = useCallback((name: PaletteName) => choose(name), []);
  return [palette, setPalette];
}
