// What the privacy page (src/app/privacy) needs before it may be shown (docs/sign-in-design.md, section 10): the name
// of the person who runs Globeyear and the date the page takes effect. Peter approved the page on 5 December 2026 and
// chose that it names him ("My own name"), and gave the name the same day. The PR that switches sign-in on fills in
// the date. Until both are set the page answers 404 and no link points to it, except under
// `next dev`, where it shows with the gaps marked so the draft can be read.
// Plain constants, not settings: the page is built ahead of time, and nothing about it changes per request.

/** The person who runs Globeyear, as the page names them: Peter's own words, 5 December 2026. */
export const PRIVACY_OPERATOR: string | null = "Peter Gabor";

/** The date the page takes effect, as written on it: the day sign-in was switched on. */
export const PRIVACY_EFFECTIVE: string | null = "9 December 2026";

/**
 * The date of the page's latest change, as written at its top, or null while it is as first published. The page
 * promises a new date there for any change (its "Changes" section). 16 December 2026: the referral totals (the line
 * on daily totals per source tag, src/server/referral.ts), ready for Show HN on 17 December 2026.
 */
export const PRIVACY_CHANGED: string | null = "16 December 2026";

/**
 * The date the page's part on the iPhone app (src/components/PrivacyApp.tsx) takes effect, as written at the top of the
 * page in place of PRIVACY_EFFECTIVE, or null while Peter has not approved it: the part is then left out.
 */
export const PRIVACY_APP_EFFECTIVE: string | null = null;

/** Whether the part on the iPhone app is shown. */
export function privacyAppShown(effective = PRIVACY_APP_EFFECTIVE): boolean {
  return effective !== null && effective.trim() !== "";
}

/** Whether the page is published: both gaps filled. */
export function privacyPublished(operator = PRIVACY_OPERATOR, effective = PRIVACY_EFFECTIVE): boolean {
  return operator !== null && operator.trim() !== "" && effective !== null && effective.trim() !== "";
}
