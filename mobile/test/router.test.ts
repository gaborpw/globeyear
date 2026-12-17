// Which screen an address shows (src/router.ts): the game's own addresses, as the site has them, and everything else
// left to the browser.
import { afterEach, expect, test, vi } from "vitest";
import { back, currentPath, followPlainLink, navigate, screenFor } from "../src/router";

afterEach(() => {
  // to the first screen, with nothing to go back to
  while (currentPath() !== "/") back();
  vi.unstubAllGlobals();
});

test.each([
  ["/", { at: "round", kind: "daily", era: "all" }],
  ["/era/modern", { at: "round", kind: "daily", era: "modern" }],
  ["/era/medieval", { at: "round", kind: "daily", era: "medieval" }],
  ["/era/modern/random", { at: "round", kind: "random", era: "modern" }],
  ["/era/classical-ancient/random", { at: "round", kind: "random", era: "classical-ancient" }],
  ["/random", { at: "round", kind: "random", era: "all" }],
  ["/account", { at: "account" }],
  ["/credits", { at: "credits" }],
])("%s is a screen of the app", (path, screen) => {
  expect(screenFor(path)).toEqual(screen);
});

test.each(["/privacy", "/support", "/era/future", "/era/all", "/era/modern/daily", "/nowhere"])("%s is left to the browser", (path) => {
  expect(screenFor(path)).toEqual({ at: "outside", path });
});

test("Back goes to the screen before, and to the daily when there is none", () => {
  navigate("/era/modern/random");
  navigate("/account");
  navigate("/credits");
  back();
  expect(currentPath()).toBe("/account");
  back();
  expect(currentPath()).toBe("/era/modern/random");
  back();
  back();
  expect(currentPath()).toBe("/");
});

test("going to the daily leaves nothing to go back to, and the same screen twice counts once", () => {
  navigate("/account");
  navigate("/");
  back();
  expect(currentPath()).toBe("/");
  navigate("/account");
  navigate("/account");
  back();
  expect(currentPath()).toBe("/");
});

/** A tap on a plain link to `href`, or on something that is no link when null. */
function tap(href: string | null, defaultPrevented = false) {
  const link = href === null ? null : { getAttribute: () => href };
  return { target: { closest: () => link }, defaultPrevented, preventDefault: vi.fn() };
}

test("a plain link to one of the site's pages shows the app's screen, or opens the site", () => {
  const open = vi.fn();
  vi.stubGlobal("window", { open, location: { origin: "capacitor://localhost" } });
  const credits = tap("/credits");
  followPlainLink(credits as never);
  expect(credits.preventDefault).toHaveBeenCalledOnce();
  expect(currentPath()).toBe("/credits");

  const privacy = tap("/privacy");
  followPlainLink(privacy as never);
  expect(privacy.preventDefault).toHaveBeenCalledOnce();
  expect(open).toHaveBeenCalledOnce();
  expect(open.mock.calls[0][0]).toMatch(/\/privacy$/);
  expect(currentPath()).toBe("/credits");
});

test("a link to another site, a handled link and a tap on no link are left alone", () => {
  for (const event of [tap("https://www.naturalearthdata.com/"), tap("/credits", true), tap(null)]) {
    followPlainLink(event as never);
    expect(event.preventDefault).not.toHaveBeenCalled();
  }
  expect(currentPath()).toBe("/");
});
