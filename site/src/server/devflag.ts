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
