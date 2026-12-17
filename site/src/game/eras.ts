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
 * Which daily a page plays: an era's own, or "all", the All eras daily (docs/all-eras-daily.md): five maps a day, each
 * from one of the eras, each guessed inside its own era.
 */
export type Daily = Era | "all";

/** What the page calls a daily: its era's name, or "All eras". */
export function dailyName(daily: Daily): string {
  return daily === "all" ? "All eras" : ERA_NAMES[daily];
}

/**
 * The address of a daily: the home page for the All eras daily (Peter, 10 December 2026, answer C: "All eras is home"),
 * /era/<era> for an era's own, the modern one's too (/era/modern, docs/all-eras-daily.md, section 5).
 */
export function dailyPath(daily: Daily): string {
  return daily === "all" ? "/" : `/era/${daily}`;
}

/**
 * The address of a daily's random rounds: /random for All eras' random sets, each map from one of the eras (Peter, 16
 * December 2026: docs/all-eras-daily.md, section 7), and /era/<era>/random for an era's own, the modern era's too.
 */
export function randomPath(daily: Daily): string {
  return daily === "all" ? "/random" : `/era/${daily}/random`;
}
