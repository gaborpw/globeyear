// Sharing from the page (Task 10b): the device's share sheet where there is one, else the clipboard. Used by Share in
// the reveal, the day card and the set card, and Share stats in the Stats sheet, with the texts of src/game/share.ts.
//
// The Web Share API (navigator.share) opens the phone's or computer's own share sheet. The text holds the site's
// address on a line of its own: its last line, or on a five-map day's text and a random set's the line before
// #globeyear (Peter, 10 December 2026). The sheet gets that address as its own `url` and every other line as `text`,
// #globeyear included (forShareSheet in src/game/share.ts), so the address goes as a link the apps in the sheet know as
// one, and is not sent twice. While it was only a line of the text, a share from Chrome on a Mac arrived without it
// (Peter, 4 December 2026). Chrome on a Mac and Safari hand the url to the sheet as a link item of its own, beside the
// text; an app that puts the link after the text shows #globeyear before it.
//
// An iPhone or iPad is the exception (shareDataFor): there the sheet's own Copy keeps only the text when a url is
// given too (WebKit bug 203221, "Web Share API: should prefer URL to text when both available", still open:
// https://bugs.webkit.org/show_bug.cgi?id=203221), so the address would be lost on that copy. On those the sheet gets
// the whole text alone, address and all (and #globeyear after it), as it did before. Every browser on an iPhone or iPad
// is WebKit, so this holds for Chrome there too.
//
// Where navigator.share is missing, or fails for any reason other than an AbortError, the whole text, address and all,
// goes on the clipboard instead, as Share did before, and so does Copy. An AbortError is the player closing the sheet, or a device with
// nowhere to share to (the Web Share spec gives both the one error), so nothing is copied by itself then: the button
// offers Copy instead (ShareButton.tsx). The page's Permissions-Policy leaves both web-share and clipboard-write to the
// site itself (src/server/security-headers.ts).

import { forShareSheet } from "../game/share";
import { device } from "./device";

/**
 * What became of a share: sent through the share sheet, copied, the sheet ended with an AbortError (closed by the
 * player, or nowhere to share to), or neither worked.
 */
export type ShareOutcome = "shared" | "copied" | "cancelled" | "failed";

/**
 * Puts `text` on the clipboard. The Clipboard API first; where it is missing or refused (an older browser, a page not
 * served over https), the old way, through a hidden text box. False when neither worked.
 *
 * `from` is the button pressed. While a modal dialog is open (the Stats sheet, opened with showModal) everything
 * outside it is inert and its text cannot be selected, so the hidden box goes inside the open dialog the button is
 * in, and on the page's body only when there is none. Selecting the box moves the focus to it, so the focus goes back
 * where it was once the box is gone.
 */
export async function copy(text: string, from?: Element | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const host = from?.closest("dialog[open]") ?? document.body;
    const before = document.activeElement;
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    host.append(area);
    area.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      area.remove();
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    }
  }
}

/** True for the error a share sheet ends with when the player closes it, or when there is nowhere to share to. */
const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

/** What shareDataFor reads of the browser: navigator itself, or a stand-in in the tests. */
type Browser = { userAgent: string; platform: string; maxTouchPoints: number };

/**
 * True on an iPhone, iPod or iPad. An iPad asks for desktop sites by default and then says it is a Mac, in its user
 * agent and its platform alike; a Mac has no touch screen, so more than one touch point tells the two apart.
 */
const isIOS = (d: Browser) =>
  /iPhone|iPad|iPod/.test(d.userAgent) || /iPhone|iPad|iPod/.test(d.platform) || (/Mac/.test(d.platform) && d.maxTouchPoints > 1);

/**
 * The data the share sheet gets for `text`: on an iPhone or iPad the whole text alone, so the sheet's Copy keeps the
 * address; elsewhere the address as its own url and every other line as the text, #globeyear included (forShareSheet).
 */
export function shareDataFor(text: string, on: Browser): ShareData {
  return isIOS(on) ? { text } : forShareSheet(text);
}

/**
 * Shares `text` through the device's share sheet when it has one (with shareDataFor's data), else copies the whole
 * text; `from` is the button pressed.
 */
export async function shareOrCopy(text: string, from?: Element | null): Promise<ShareOutcome> {
  const sheet = device().share;
  if (sheet) {
    try {
      return await sheet(text);
    } catch {
      // the app's own sheet did not open: the clipboard still works
      return (await copy(text, from)) ? "copied" : "failed";
    }
  }
  if (typeof navigator.share === "function") {
    try {
      await navigator.share(shareDataFor(text, navigator));
      return "shared";
    } catch (e) {
      if (isAbort(e)) return "cancelled";
      // refused, unsupported data, or a sheet already open: the clipboard still works
    }
  }
  return (await copy(text, from)) ? "copied" : "failed";
}
