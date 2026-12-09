// What the credits page says about the modern era's years, from the data: its first year is the data index's firstYear
// (1945 in today's data, 1880 once the 1880 to 1944 rows are released; docs/1880-1944-plan.md, section 7), so the page
// is right before and after that release without a change. Pure, with no Node imports.

/**
 * The first year of the recognised-borders rule (docs/conventions.md): from 1945 the map shows recognised borders and
 * wartime occupations are not drawn. Before it, the map shows who held the land on 31 December, occupations included
 * (Peter's decisions of 3 December 2026, docs/1880-1944-plan.md, sections 5 and 9).
 */
export const RECOGNISED_FROM = 1945;

/** The modern era's years as the credits page gives them: its first year, and its years before 1945, if it has any. */
export type CreditsYears = { firstYear: number; before: { from: number; to: number } | null };

/** The credits page's years for data whose modern era starts in `firstYear`. Throws on a year that is not a whole number. */
export function creditsFor(firstYear: number): CreditsYears {
  if (!Number.isInteger(firstYear)) throw new Error("the first year must be a whole number");
  return { firstYear, before: firstYear < RECOGNISED_FROM ? { from: firstYear, to: RECOGNISED_FROM - 1 } : null };
}
