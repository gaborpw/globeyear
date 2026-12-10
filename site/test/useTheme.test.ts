// The theme as React state (src/components/useTheme.ts), through the store behind the hook. The tests give it a window
// and a document of their own: a device setting that can change, a localStorage that can refuse writes, the <html>
// element's data-theme, and the two theme-color tags the layout's viewport writes.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { themeStore } from "../src/components/useTheme";
import { PALETTES } from "../src/game/palette";

let data: Map<string, string>, full: boolean, dark: boolean, win: EventTarget, media: EventTarget & { matches: boolean; media: string };
let dataset: Record<string, string>, metas: Array<{ media: string; content: string }>;

beforeEach(() => {
  data = new Map();
  full = false;
  dark = false;
  const localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { if (full) throw new Error("QuotaExceededError"); data.set(k, v); },
    removeItem: (k: string) => { if (full) throw new Error("SecurityError"); data.delete(k); },
  };
  // a getter, read each time as a MediaQueryList's is (Object.assign would copy its value once)
  media = Object.defineProperties(new EventTarget(), {
    media: { value: "(prefers-color-scheme: dark)" },
    matches: { get: () => dark },
  }) as typeof media;
  win = Object.assign(new EventTarget(), { localStorage, matchMedia: () => media });
  dataset = {};
  metas = [
    { media: "(prefers-color-scheme: light)", content: PALETTES.light.paper },
    { media: "(prefers-color-scheme: dark)", content: PALETTES.dark.paper },
  ];
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", { documentElement: { dataset }, querySelectorAll: () => metas });
});

let offs: Array<() => void> = [];
afterEach(() => {
  for (const off of offs) off();
  offs = [];
  vi.unstubAllGlobals();
});

/** Subscribes as React does; counts how often the store says something changed. */
function listen(): { heard: () => number } {
  let heard = 0;
  offs.push(themeStore.subscribe(() => heard++));
  return { heard: () => heard };
}

/** The device switching between light and dark, as the browser tells the page. */
function deviceTurns(to: "light" | "dark") {
  dark = to === "dark";
  media.dispatchEvent(new Event("change"));
}

describe("following the device", () => {
  test("shows the device's theme and changes with it, with no data-theme on the page", () => {
    const { heard } = listen();
    expect(themeStore.current()).toBe("light");
    deviceTurns("dark");
    expect(themeStore.current()).toBe("dark");
    expect(heard()).toBe(1);
    expect(dataset.theme).toBeUndefined();
    expect(metas.map((m) => m.content)).toEqual([PALETTES.light.paper, PALETTES.dark.paper]);
  });
});

describe("the button", () => {
  test("chooses the other theme: kept on the device, on the page, and in the browser's bar", () => {
    const { heard } = listen();
    themeStore.press();
    expect(themeStore.current()).toBe("dark");
    expect(data.get("gy_theme")).toBe("dark");
    expect(dataset.theme).toBe("dark");
    expect(metas.map((m) => m.content)).toEqual([PALETTES.dark.paper, PALETTES.dark.paper]);
    expect(heard()).toBe(1);
  });

  test("pressed again, goes back to the device's theme and keeps nothing, so the site follows the device again", () => {
    listen();
    themeStore.press();
    themeStore.press();
    expect(themeStore.current()).toBe("light");
    expect(data.has("gy_theme")).toBe(false);
    expect(dataset.theme).toBeUndefined();
    expect(metas.map((m) => m.content)).toEqual([PALETTES.light.paper, PALETTES.dark.paper]);
    // and the device then turning dark is followed
    deviceTurns("dark");
    expect(themeStore.current()).toBe("dark");
  });

  test("a choice holds while the device stays as it was, and is dropped once the device comes to match it", () => {
    listen();
    themeStore.press();   // dark, on a light device
    expect(themeStore.current()).toBe("dark");
    deviceTurns("dark");
    expect(themeStore.current()).toBe("dark");
    expect(data.has("gy_theme")).toBe(false);
    expect(dataset.theme).toBeUndefined();
    // following the device again: it turning light makes the site light
    deviceTurns("light");
    expect(themeStore.current()).toBe("light");
  });

  test("a choice that cannot be saved still lasts in this tab", () => {
    listen();
    full = true;
    themeStore.press();
    expect(data.has("gy_theme")).toBe(false);
    expect(themeStore.current()).toBe("dark");
    expect(dataset.theme).toBe("dark");
  });
});

describe("the choice kept on the device", () => {
  test("a choice kept by an earlier visit shows, and one that matches the device is dropped when the page starts", () => {
    data.set("gy_theme", "dark");
    listen();
    expect(themeStore.current()).toBe("dark");
    expect(dataset.theme).toBe("dark");
    offs.pop()!();

    dark = true;   // the device is dark now too
    listen();
    expect(themeStore.current()).toBe("dark");
    expect(data.has("gy_theme")).toBe(false);
    expect(dataset.theme).toBeUndefined();
  });

  test("another tab's choice is taken up here, and replaces one this tab could not save", () => {
    const { heard } = listen();
    full = true;
    themeStore.press();
    expect(themeStore.current()).toBe("dark");
    // another tab frees the space and chooses light (on a dark device, say: here the device is light, so the light
    // choice is the device's own and the other tab would have kept nothing; it is the event that counts)
    full = false;
    data.delete("gy_theme");
    win.dispatchEvent(Object.assign(new Event("storage"), { key: "gy_theme" }));
    expect(themeStore.current()).toBe("light");
    expect(dataset.theme).toBeUndefined();
    expect(heard()).toBe(2);
  });

  test("a change to another key leaves this tab's theme as it is", () => {
    listen();
    full = true;
    themeStore.press();
    win.dispatchEvent(Object.assign(new Event("storage"), { key: "something_else" }));
    expect(themeStore.current()).toBe("dark");
  });

  test("the palette menu's old key is removed when the page starts, and an Old atlas kept there shows the light theme", () => {
    data.set("gy_palette", "old-atlas");
    listen();
    expect(data.has("gy_palette")).toBe(false);
    expect(themeStore.current()).toBe("light");
  });

  test("the last listener gone, the device's changes are no longer listened to", () => {
    const { heard } = listen();
    offs.pop()!();
    deviceTurns("dark");
    expect(heard()).toBe(0);
  });
});
