// The sign-in switch (docs/sign-in-design.md, section 12), on its own so the proxy (src/proxy.ts) can read it: the
// proxy may not import src/server/env.ts, which is marked server-only. env.ts uses these and exports them again, and
// its checkSignIn refuses at start any value other than unset, empty, `on` or `off`.

/** The one value of SIGN_IN that turns sign-in on. */
export const SIGN_IN_ON = "on";

/**
 * Whether sign-in is on: SIGN_IN from `env` (the process's environment by default) is exactly `on`. Unset, empty or
 * `off` keeps it dark (and checkSignIn stops the start for any other value): its routes answer 404 and the pages show
 * nothing of it, so it can be merged and deployed piece by piece and switched on once the whole flow works
 * (docs/sign-in-design.md, section 12).
 */
export function signInOn(env: Record<string, string | undefined> = process.env): boolean {
  return env.SIGN_IN === SIGN_IN_ON;
}

/** Whether an address is the account page (src/app/account), which answers 404 while sign-in is dark. */
export function isAccountPage(pathname: string): boolean {
  return pathname === "/account" || pathname === "/account/";
}
