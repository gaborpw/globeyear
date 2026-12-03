// Which parts `npm run build` (scripts/build.ts) makes. By default all of them: the modern maps, the pre-1880 snapshots and the three older eras.
// A workflow that needs only the modern maps opts in with GLOBEYEAR_BUILD=modern: the site's workflow does, since its site reads only index.json
// and maps/ for now and building the eras there cost minutes for files it threw away. The release and ci.yml leave it unset.
export type BuildPlan = { modern: boolean; snapshots: boolean; eras: boolean };

export function buildPlan(env: Record<string, string | undefined>): BuildPlan {
  const value = env.GLOBEYEAR_BUILD ?? "";
  if (value === "" || value === "all") return { modern: true, snapshots: true, eras: true };
  if (value === "modern") return { modern: true, snapshots: false, eras: false };
  throw new Error(`GLOBEYEAR_BUILD must be "modern", "all" or unset, not ${JSON.stringify(value)}`);
}
