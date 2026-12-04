// `npm run build`: compiles the play maps, reveals and index into dist/ from the real data, then the pre-1880 snapshots, then the three older eras from
// Cliopatria, and prints one summary line for each. GLOBEYEAR_BUILD=modern builds the modern maps only (src/build-plan.ts).
import { buildPlan } from "../src/build-plan.ts";
import { buildAll } from "../src/compile.ts";
import { buildEras } from "../src/compile-eras.ts";
import { buildSnapshots } from "../src/compile-snapshots.ts";
import { cliopatriaLicence, cliopatriaSource, hasCliopatria, hasSnapshots, realCliopatria, realCollections, realEras, realRealms, realReleased, sourcesRequired } from "../src/real.ts";

const plan = buildPlan(process.env);

const r = await buildAll("dist");
console.log(`${r.maps} distinct maps, ${r.spans} spans, ${r.aliases} aliases of released ids, largest play file ${Math.round(r.largestPlayBytes / 1000)} KB`);
for (const line of r.leftOut) console.log(`left out: ${line}`);

// The snapshots are separate raw material for the older eras: without their files the modern build still succeeds.
if (!plan.snapshots) {
  console.log("snapshots skipped: GLOBEYEAR_BUILD=modern");
} else if (hasSnapshots()) {
  const s = await buildSnapshots("dist");
  console.log(`${s.count} snapshots, largest play file ${Math.round(s.largestPlayBytes / 1000)} KB`);
} else {
  console.log("snapshots skipped: sources missing");
}

// The older eras go into the release, so in CI (and the release workflow) a missing Cliopatria file stops the build instead of skipping them.
if (!plan.eras) {
  console.log("older eras skipped: GLOBEYEAR_BUILD=modern");
} else if (hasCliopatria()) {
  const eras = await buildEras("dist", { rows: realCliopatria(), realms: realRealms(), land: realCollections().admin0, eras: realEras(), source: cliopatriaSource(), licenceText: cliopatriaLicence(), released: realReleased() });
  for (const e of eras) {
    console.log(`${e.era}: ${e.maps} distinct maps, ${e.spans} spans, ${e.aliases} aliases of released ids, largest play file ${Math.round(e.largestPlayBytes / 1000)} KB, simplified to ${e.smallestPercent}% at most`);
    for (const line of e.leftOut) console.log(`${e.era} left out: ${line}`);
  }
} else if (sourcesRequired()) {
  throw new Error("cliopatria missing: run npm run fetch");
} else {
  console.log("older eras skipped: sources missing");
}
