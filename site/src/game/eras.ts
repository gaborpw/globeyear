// The game's eras: the modern one, played from the start, and the three older ones built from Cliopatria
// (docs/older-eras-proposal.md at the root of the repository). The names are the data's own: an older era's maps are in
// data/eras/<name>/ and its index names it. Pure, with no Node imports, so the browser can use it too.

/** Every era, the modern one first. */
export const ERAS = ["modern", "classical-ancient", "medieval", "early-modern"] as const;
export type Era = (typeof ERAS)[number];

/** The older eras, oldest first: the ones whose maps come from the release's eras/ folder, when it has one. */
export const OLDER_ERAS = ["classical-ancient", "medieval", "early-modern"] as const;
export type OlderEra = (typeof OLDER_ERAS)[number];

/** What the page calls each era. */
export const ERA_NAMES: Record<Era, string> = {
  modern: "Modern",
  "classical-ancient": "Ancient",
  medieval: "Medieval",
  "early-modern": "Early modern",
};

export function isEra(value: unknown): value is Era {
  return typeof value === "string" && (ERAS as readonly string[]).includes(value);
}

export function isOlderEra(value: unknown): value is OlderEra {
  return typeof value === "string" && (OLDER_ERAS as readonly string[]).includes(value);
}

/**
 * The address of an era's daily: /era/<era>, the modern era's too (/era/modern), its own address since the All eras
 * daily is to take the home page (docs/all-eras-daily.md, section 5). The home page plays the modern daily as well
 * until then, so links to it keep working.
 */
export function dailyPath(era: Era): string {
  return `/era/${era}`;
}

/** The address of an era's random rounds: /era/<era>/random, the modern era's too (/random plays it as well, for now). */
export function randomPath(era: Era): string {
  return `/era/${era}/random`;
}
