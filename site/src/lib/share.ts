// Sharing from the page (Task 10b): the device's share sheet where there is one, else the clipboard. Used by Share in
// the reveal and Share stats in the Stats sheet, with the texts of src/game/share.ts.
//
// The Web Share API (navigator.share) opens the phone's or computer's own share sheet; the text already holds the
// site's address, so it is sent as `text` alone. Where navigator.share is missing, or fails for any reason other than
// an AbortError, the text goes on the clipboard instead, as Share did before. An AbortError is the player closing the
// sheet, or a device with nowhere to share to (the Web Share spec gives both the one error), so nothing is copied by
// itself then: the button offers Copy instead (ShareButton.tsx). The page's Permissions-Policy leaves both web-share
// and clipboard-write to the site itself (src/server/security-headers.ts).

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

/** Shares `text` through the device's share sheet when it has one, else copies it; `from` is the button pressed. */
export async function shareOrCopy(text: string, from?: Element | null): Promise<ShareOutcome> {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ text });
      return "shared";
    } catch (e) {
      if (isAbort(e)) return "cancelled";
      // refused, unsupported data, or a sheet already open: the clipboard still works
    }
  }
  return (await copy(text, from)) ? "copied" : "failed";
}
