// Sharing from the page (Task 10b): the device's share sheet where there is one, else the clipboard. Used by Share in
// the reveal and Share stats in the Stats sheet, with the texts of src/game/share.ts.
//
// The Web Share API (navigator.share) opens the phone's or computer's own share sheet; the text already holds the
// site's address, so it is sent as `text` alone. Where navigator.share is missing, or fails for any reason other than
// the player closing the sheet (an AbortError), the text goes on the clipboard instead, as Share did before. The
// page's Permissions-Policy leaves both web-share and clipboard-write to the site itself
// (src/server/security-headers.ts).

/** What became of a share: sent through the share sheet, copied, closed by the player, or neither worked. */
export type ShareOutcome = "shared" | "copied" | "cancelled" | "failed";

/**
 * Puts `text` on the clipboard. The Clipboard API first; where it is missing or refused (an older browser, a page not
 * served over https), the old way, through a hidden text box. False when neither worked.
 */
export async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      area.remove();
    }
  }
}

/** True for the error a share sheet ends with when the player closes it without sharing. */
const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

/** Shares `text` through the device's share sheet when it has one, else copies it. */
export async function shareOrCopy(text: string): Promise<ShareOutcome> {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ text });
      return "shared";
    } catch (e) {
      if (isAbort(e)) return "cancelled";
      // refused, unsupported data, or a sheet already open: the clipboard still works
    }
  }
  return (await copy(text)) ? "copied" : "failed";
}
