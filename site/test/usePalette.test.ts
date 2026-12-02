// The palette as React state, shared with other tabs (src/components/usePalette.ts), through the store behind the hook.
// The tests give it a window of their own: an event target with a localStorage that can be made to refuse writes.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { paletteStore } from "../src/components/usePalette";

let data: Map<string, string>, full: boolean, win: EventTarget;

beforeEach(() => {
  data = new Map();
  full = false;
  const localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { if (full) throw new Error("QuotaExceededError"); data.set(k, v); },
  };
  win = Object.assign(new EventTarget(), { localStorage });
  vi.stubGlobal("window", win);
});
afterEach(() => {
  paletteStore.choose("ink-and-wash");   // the store is the module's: leave nothing kept for the next test
  vi.unstubAllGlobals();
});

/** What the browser sends a tab when another tab of the site changes localStorage. */
const storageEvent = (key: string | null) => Object.assign(new Event("storage"), { key });

test("a palette that could not be saved still lasts in this tab", () => {
  full = true;
  paletteStore.choose("old-atlas");
  expect(data.get("gy_palette")).toBeUndefined();
  expect(paletteStore.current()).toBe("old-atlas");
});

test("a palette saved in another tab replaces one this tab could not save", () => {
  let heard = 0;
  const off = paletteStore.subscribe(() => heard++);
  full = true;
  paletteStore.choose("old-atlas");
  expect(paletteStore.current()).toBe("old-atlas");
  // another tab frees the space and saves Ink and wash; this tab is told
  data.set("gy_palette", "ink-and-wash");
  win.dispatchEvent(storageEvent("gy_palette"));
  expect(heard).toBe(2);
  expect(paletteStore.current()).toBe("ink-and-wash");
  off();
});

test("a change to another key leaves an unsaved palette in place", () => {
  const off = paletteStore.subscribe(() => {});
  full = true;
  paletteStore.choose("old-atlas");
  win.dispatchEvent(storageEvent("something_else"));
  expect(paletteStore.current()).toBe("old-atlas");
  off();
});
