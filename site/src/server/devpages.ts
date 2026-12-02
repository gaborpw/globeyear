// The development pages (src/app/dev/): pages for building and testing parts of the game on their own, never for
// players. They answer only in development (`next dev`) or when GLOBEYEAR_DEV_PAGES is "1", which the browser tests
// set for the production build they start (playwright.config.ts). A deployed site never sets it, so there the pages
// show only Next.js's not-found page and send nothing else.
import "server-only";
import { dataDir, loadCatalogue, playFile, reveal } from "./catalogue";
import type { Reveal } from "./catalogue";

/** Whether the development pages answer. Only "development" and "test" count as not production; no NODE_ENV is production. */
export function devPagesOn(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV === "development" || env.NODE_ENV === "test" || env.GLOBEYEAR_DEV_PAGES === "1";
}

/**
 * The newest map in the catalogue (the one whose span ends last) for the globe's page: its play file as built, and
 * its names. Its id, years and clues stay here: the result holds the map and the names only.
 */
export async function newestMap(dir: string = dataDir()): Promise<{ map: string; names: Reveal["names"] }> {
  const catalogue = loadCatalogue(dir);
  const newest = catalogue.maps.reduce((a, b) => (b.endYear > a.endYear || (b.endYear === a.endYear && b.startYear > a.startYear) ? b : a));
  const [play, names] = await Promise.all([playFile(newest.id, dir), reveal(newest.id, dir)]);
  if (!play || !names) throw new Error("the newest map's files are missing: run `npm run data`");
  return { map: play.toString("utf8"), names: names.names };
}
