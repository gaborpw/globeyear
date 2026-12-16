// The source tag of a shared link (globeyear.com/?ref=hn), as the page reads it and the server checks it. A page that
// opens with `ref` in its address takes it out at once (RefCount, src/components/RefCount.tsx) and, when it is a tag,
// asks the server to add one to that day's total (POST /api/ref, src/server/referral.ts). Shared by both sides, so it
// holds no secret and imports nothing.
//
// The rule asked for with this change (15 December 2026): only a short tag of lower-case letters, digits and hyphens
// counts, and anything else is ignored. A value in capitals (HN) is not lower-cased either: it is ignored like any
// other, so what is counted is always exactly what the link said.

/** The address's query key that carries the tag. */
export const REF_PARAM = "ref";

/** A tag: 1 to 24 lower-case letters, digits or hyphens. The database checks the same (referral_count_tag_check). */
export const REF_TAG = /^[a-z0-9-]{1,24}$/;

/** The tag in a page's query: its one `ref` value when that is a tag, else null (no `ref`, two of them, or not a tag). */
export function refTagOf(search: URLSearchParams): string | null {
  const values = search.getAll(REF_PARAM);
  return values.length === 1 && REF_TAG.test(values[0]) ? values[0] : null;
}

/**
 * The page's address with every `ref` taken out, as a path, query and fragment (the other query keys kept, in order),
 * or null when it has no `ref` and so needs no change.
 */
export function withoutRef(url: URL): string | null {
  if (!url.searchParams.has(REF_PARAM)) return null;
  const rest = new URLSearchParams(url.search);
  rest.delete(REF_PARAM);
  const query = rest.toString();
  return `${url.pathname}${query === "" ? "" : `?${query}`}${url.hash}`;
}
