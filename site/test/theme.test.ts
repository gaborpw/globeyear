// The light and dark themes (src/game/theme.ts): which one shows, what the round's button keeps, the choice kept on the
// device, and the fixed script that puts a kept choice on the page before it is first drawn.
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { describe, expect, test } from "vitest";
import {
  OLD_PALETTE_KEY,
  THEME_KEY,
  THEME_SCRIPT,
  forgetOldPalette,
  loadChoice,
  pressed,
  saveChoice,
  settled,
  shownTheme,
} from "../src/game/theme";
import { PALETTES } from "../src/game/palette";
import { THEME_SCRIPT_SHA256, contentSecurityPolicy } from "../src/server/security-headers";

/** A storage that holds what it is given, like localStorage. */
function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
}
/** A storage that throws on every use, as localStorage does when the browser blocks it. */
const blocked = {
  getItem: (): string | null => { throw new Error("SecurityError"); },
  setItem: (): void => { throw new Error("QuotaExceededError"); },
  removeItem: (): void => { throw new Error("SecurityError"); },
};

describe("which theme shows", () => {
  test("the device's, unless the player chose one", () => {
    expect(shownTheme(null, "light")).toBe("light");
    expect(shownTheme(null, "dark")).toBe("dark");
    expect(shownTheme("dark", "light")).toBe("dark");
    expect(shownTheme("light", "dark")).toBe("light");
  });

  test("the button keeps the other theme, or no choice at all when the other theme is the device's", () => {
    // following a light device: a press chooses dark
    expect(pressed(null, "light")).toBe("dark");
    // dark chosen on a light device: a press goes back to light, which is the device's, so nothing is kept
    expect(pressed("dark", "light")).toBeNull();
    // and the same on a dark device
    expect(pressed(null, "dark")).toBe("light");
    expect(pressed("light", "dark")).toBeNull();
  });

  test("a choice that has come to match the device is dropped, so the site follows the device again", () => {
    expect(settled("dark", "dark")).toBeNull();
    expect(settled("light", "light")).toBeNull();
    expect(settled("dark", "light")).toBe("dark");
    expect(settled("light", "dark")).toBe("light");
    expect(settled(null, "dark")).toBeNull();
  });
});

describe("the choice kept on the device", () => {
  test("is kept under gy_theme, and no choice removes the key", () => {
    expect(THEME_KEY).toBe("gy_theme");
    const store = memory();
    expect(saveChoice("dark", store)).toBe(true);
    expect(store.data.get("gy_theme")).toBe("dark");
    expect(loadChoice(store)).toBe("dark");
    expect(saveChoice(null, store)).toBe(true);
    expect(store.data.has("gy_theme")).toBe(false);
    expect(loadChoice(store)).toBeNull();
  });

  test("is no choice when unset, unknown or unreadable", () => {
    expect(loadChoice(memory())).toBeNull();
    expect(loadChoice(memory({ gy_theme: "sepia" }))).toBeNull();
    expect(loadChoice(memory({ gy_theme: "constructor" }))).toBeNull();
    expect(loadChoice(blocked)).toBeNull();
    expect(loadChoice(null)).toBeNull();
  });

  test("saving to a blocked storage does not throw, and says it was not kept", () => {
    expect(saveChoice("dark", blocked)).toBe(false);
    expect(saveChoice(null, blocked)).toBe(false);
    expect(saveChoice("dark", null)).toBe(false);
  });

  test("the palette menu's old key (Old atlas, removed 10 December 2026) is removed, and a blocked storage is left be", () => {
    expect(OLD_PALETTE_KEY).toBe("gy_palette");
    const store = memory({ gy_palette: "old-atlas", gy_seen_howto: "1" });
    forgetOldPalette(store);
    expect([...store.data.keys()]).toEqual(["gy_seen_howto"]);
    expect(() => forgetOldPalette(blocked)).not.toThrow();
    expect(() => forgetOldPalette(null)).not.toThrow();
  });
});

describe("the script that puts a kept choice on the page before it is drawn", () => {
  /** The two theme-color tags the layout's viewport writes, one per device setting, as the head holds them. */
  const tags = () => [
    { media: "(prefers-color-scheme: light)", content: PALETTES.light.paper },
    { media: "(prefers-color-scheme: dark)", content: PALETTES.dark.paper },
  ];
  /**
   * Runs the script as the page's <head> does, against a storage of its own; returns the <html> element's data and
   * the bar colours the theme-color tags then hold.
   */
  function run(storage: unknown): { dataset: Record<string, string>; bar: string[] } {
    const dataset: Record<string, string> = {};
    const metas = tags();
    const querySelectorAll = (selector: string) => (selector === 'meta[name="theme-color"]' ? metas : []);
    runInNewContext(THEME_SCRIPT, { localStorage: storage, document: { documentElement: { dataset }, querySelectorAll } });
    return { dataset, bar: metas.map((m) => m.content) };
  }
  const device = [PALETTES.light.paper, PALETTES.dark.paper];

  test("sets data-theme to a kept choice, and only to a theme", () => {
    expect(run(memory({ gy_theme: "dark" })).dataset).toEqual({ theme: "dark" });
    expect(run(memory({ gy_theme: "light" })).dataset).toEqual({ theme: "light" });
    expect(run(memory()).dataset).toEqual({});
    expect(run(memory({ gy_theme: "\"><script>" })).dataset).toEqual({});
    expect(run(memory({ gy_theme: "constructor" })).dataset).toEqual({});
  });

  test("moves the browser's bar to the kept theme's paper, whatever the device's setting; with none kept, leaves it", () => {
    expect(run(memory({ gy_theme: "dark" })).bar).toEqual([PALETTES.dark.paper, PALETTES.dark.paper]);
    expect(run(memory({ gy_theme: "light" })).bar).toEqual([PALETTES.light.paper, PALETTES.light.paper]);
    expect(run(memory()).bar).toEqual(device);
    expect(run(memory({ gy_theme: "constructor" })).bar).toEqual(device);
  });

  test("never throws, so a blocked storage or none at all leaves the page following the device", () => {
    expect(run(blocked)).toEqual({ dataset: {}, bar: device });
    expect(() => runInNewContext(THEME_SCRIPT, { document: { documentElement: { dataset: {} } } })).not.toThrow();
  });

  test("is allowed by its hash in a page's policy, and by nothing else", () => {
    expect(createHash("sha256").update(THEME_SCRIPT).digest("base64")).toBe(THEME_SCRIPT_SHA256);
    const scripts = contentSecurityPolicy({ nonce: "abc123", dev: false }).split(";").find((d) => d.trim().startsWith("script-src"))!;
    expect(scripts).toContain(`'sha256-${THEME_SCRIPT_SHA256}'`);
    expect(scripts).not.toContain("unsafe-inline");
    // an API answer holds no HTML, and allows no inline script at all
    expect(contentSecurityPolicy({ dev: false })).not.toContain(THEME_SCRIPT_SHA256);
  });
});
