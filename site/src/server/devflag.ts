// The switch for the development pages (src/app/dev/), on its own so the proxy (src/proxy.ts) can read it: the proxy
// may not import src/server/devpages.ts, which reads the map files and is marked server-only.
// The pages answer only in development (`next dev`) or when GLOBEYEAR_DEV_PAGES is "1", which the browser tests set
// for the production build they start (playwright.config.ts). A deployed site never sets it, so there the proxy
// answers 404 for every address under /dev, and the pages themselves check again.

/** Whether the development pages answer. Only "development" and "test" count as not production; no NODE_ENV is production. */
export function devPagesOn(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV === "development" || env.NODE_ENV === "test" || env.GLOBEYEAR_DEV_PAGES === "1";
}

/** Whether an address is one of the development pages: /dev or anything under it. */
export function isDevPage(pathname: string): boolean {
  return pathname === "/dev" || pathname.startsWith("/dev/");
}

/**
 * The Resend key the browser tests give the sign-in server (playwright.config.ts): with it, and only while the
 * development pages are on, an email is kept in the server's memory for /dev/outbox instead of being sent
 * (src/server/dev-outbox.ts). Shaped like a key, so the start-up check takes it; Resend would refuse it.
 */
export const DEV_OUTBOX_KEY = "re_dev_outbox_for_the_browser_tests";
