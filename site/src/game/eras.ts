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

/** The address of an era's daily: the home page for the modern era, /era/<era> for an older one. */
export function dailyPath(era: Era): string {
  return era === "modern" ? "/" : `/era/${era}`;
}

/** The address of an era's random rounds: /random for the modern era, /era/<era>/random for an older one. */
export function randomPath(era: Era): string {
  return era === "modern" ? "/random" : `/era/${era}/random`;
}
