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
  const onStorage = (event: StorageEvent) => { if (event.key === PALETTE_KEY || event.key === null) listener(); };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function current(): PaletteName {
  return unkept ?? loadPalette();
}

export function usePalette(): [PaletteName, (name: PaletteName) => void] {
  const palette = useSyncExternalStore(subscribe, current, () => DEFAULT_PALETTE);
  const setPalette = useCallback((name: PaletteName) => {
    unkept = savePalette(name) ? null : name;
    for (const listener of listeners) listener();
  }, []);
  return [palette, setPalette];
}
