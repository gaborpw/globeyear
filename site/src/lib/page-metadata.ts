// The tags a shared link's preview card is made from (Open Graph, and Twitter's, which X, Discord and others read), for
// each playable page. The share text links to these same pages (src/game/share.ts), so a shared result shows the card.
// Every address is absolute on SITE_ORIGIN, through metadataBase in the root layout (src/app/layout.tsx): fixed, never
// the host a request came in on, so a forged Host or X-Forwarded-Host header cannot put another site in a tag. The
// picture is drawn by src/app/opengraph-image.tsx.
import type { Metadata } from "next";

/** The live site's address, which every page's own address and the preview picture's address are built on. */
export const SITE_ORIGIN = "https://globeyear.com";
export const SITE_NAME = "Globeyear";
export const SITE_DESCRIPTION = "Guess the year of a world map.";

/**
 * The home page's own title and description, for the card a link to globeyear.com shows. Peter's words, approved on
 * 14 December 2026 in the promotion plan (kept outside this repository) to be live before Show HN. Only the home page
 * plays every era, so only it says "1000 BC to today"; the era pages keep SITE_DESCRIPTION, which is true of each.
 */
export const HOME_TITLE = "Globeyear: guess the year from the world's borders";
export const HOME_DESCRIPTION = "Five maps a day, 1000 BC to today. Free, no account.";

/** The preview picture's size and alt text, which src/app/opengraph-image.tsx draws and exports. */
export const PREVIEW_SIZE = { width: 1200, height: 630 };
export const PREVIEW_ALT = "Globeyear: a globe drawn in ink and wash, and the line Guess the year of the world map";

/**
 * The preview picture, at the address of src/app/opengraph-image.tsx, for Open Graph and Twitter alike. Next.js drops
 * the root segment's file picture from a page that sets openGraph of its own (it merges metadata one key deep), so
 * every page names it here, and a page's own images win over the file's.
 */
const PREVIEW_IMAGE = { url: "/opengraph-image", type: "image/png", alt: PREVIEW_ALT, ...PREVIEW_SIZE };

/**
 * A page's title, description and preview card. `path` is the page's own address on the site, its og:url; the root
 * layout gives none, so a page without a card of its own (Credits, not found) names no address but the one it is on.
 * `description` is SITE_DESCRIPTION unless the page gives its own (the home page's HOME_DESCRIPTION).
 * A page that sets openGraph or twitter replaces the layout's whole object, so each page gives every field.
 */
export function pageMetadata({ title, path, description = SITE_DESCRIPTION }: { title: string; path?: string; description?: string }): Metadata {
  return {
    title,
    description,
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      title,
      description,
      ...(path === undefined ? {} : { url: path }),
      images: [PREVIEW_IMAGE],
    },
    twitter: { card: "summary_large_image", title, description, images: [PREVIEW_IMAGE] },
  };
}
