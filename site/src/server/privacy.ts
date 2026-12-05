// What the privacy page (src/app/privacy) needs before it may be shown (docs/sign-in-design.md, section 10): the name
// of the person who runs Globeyear and the date the page takes effect. Peter approved the page on 5 December 2026 and
// chose that it names him ("My own name"), and gave the name the same day. The PR that switches sign-in on fills in
// the date. Until both are set the page answers 404 and no link points to it, except under
// `next dev`, where it shows with the gaps marked so the draft can be read.
// Plain constants, not settings: the page is built ahead of time, and nothing about it changes per request.

/** The person who runs Globeyear, as the page names them: Peter's own words, 5 December 2026. */
export const PRIVACY_OPERATOR: string | null = "Peter Gabor";

/** The date the page takes effect, as written on it (like "6 December 2026"); null until sign-in is switched on. */
export const PRIVACY_EFFECTIVE: string | null = null;

/** Whether the page is published: both gaps filled. */
export function privacyPublished(operator = PRIVACY_OPERATOR, effective = PRIVACY_EFFECTIVE): boolean {
  return operator !== null && operator.trim() !== "" && effective !== null && effective.trim() !== "";
}
