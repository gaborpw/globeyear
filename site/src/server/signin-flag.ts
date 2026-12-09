// The sign-in switch (docs/sign-in-design.md, section 12), on its own so the proxy (src/proxy.ts) can read it: the
// proxy may not import src/server/env.ts, which is marked server-only. env.ts uses these and exports them again, and
// its checkSignIn refuses at start any value other than unset, empty, `on` or `off`.
//
// Sign-in shipped dark, piece by piece, with only `on` turning it on. Once the whole flow worked it was switched on in
// code (Peter's yes, 5 December 2026; as the five-map daily was, PR 48): on unless SIGN_IN is `off`, which is how to
// turn it off again without a new build.

/** The value of SIGN_IN that says on, as leaving it unset does. */
export const SIGN_IN_ON = "on";

/** The one value of SIGN_IN that turns sign-in off. */
export const SIGN_IN_OFF = "off";

/**
 * Whether sign-in is on: unless SIGN_IN from `env` (the process's environment by default) is `off`. Unset, empty or
 * `on` is on (and checkSignIn stops the start for any other value, and for on without RESEND_API_KEY). Off, its routes
 * answer 404, the account page is hidden, and a session signs nobody in.
 */
export function signInOn(env: Record<string, string | undefined> = process.env): boolean {
  return env.SIGN_IN !== SIGN_IN_OFF;
}

/** Whether an address is the account page (src/app/account), which answers 404 while sign-in is dark. */
export function isAccountPage(pathname: string): boolean {
  return pathname === "/account" || pathname === "/account/";
}
