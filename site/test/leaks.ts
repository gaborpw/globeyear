// What the leak tests look for in everything the game API sends before a guess is stored (Review Focus 8 of the site
// plan): a map id anywhere, a word that names the answer (year, span, map id, clue), or a year of the era's range
// written as a number of its own. Used by test/db/rounds.db.test.ts and test/db/api.db.test.ts.

/** A map id anywhere in a text, even inside a longer word. */
export const MAP_ID_ANYWHERE = /m[0-9a-f]{12}/;

/** Words that would name the answer in a serialised view. */
export const ANSWER_WORDS = /year|span|map_?id|clue/i;

/** Random values that are safe to send and may hold four digits by chance: uuids and the cookie's signature. */
const RANDOM_TOKENS = [/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, /\.[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g];

/**
 * The years from `min` to `max` that `text` holds as numbers of their own (not part of a longer run of letters or
 * digits). Uuids and the player cookie's signature are taken out first: they are random, so four digits in them
 * would be chance, and checking them would make the test fail now and then for no reason.
 */
export function yearsIn(text: string, min: number, max: number): number[] {
  let cleaned = text;
  for (const token of RANDOM_TOKENS) cleaned = cleaned.replace(token, " ");
  const found: number[] = [];
  for (const match of cleaned.matchAll(/(?<![0-9A-Za-z])-?([0-9]{4})(?![0-9A-Za-z])/g)) {
    const value = Number(match[1]);
    if (value >= min && value <= max) found.push(value);
  }
  return found;
}

/** Every header of an answer as "name: value" lines. */
export function headerText(headers: Headers): string {
  return [...headers.entries()].map(([name, value]) => `${name}: ${value}`).join("\n");
}
