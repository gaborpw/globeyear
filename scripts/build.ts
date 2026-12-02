// `npm run build`: compiles the play maps, reveals and index into dist/ from the real data, then the pre-1880 snapshots, and prints one summary line for each.
import { buildAll } from "../src/compile.ts";
import { buildSnapshots } from "../src/compile-snapshots.ts";
import { hasSnapshots } from "../src/real.ts";

const r = await buildAll("dist");
console.log(`${r.maps} distinct maps, ${r.spans} spans, largest play file ${Math.round(r.largestPlayBytes / 1000)} KB`);
for (const line of r.leftOut) console.log(`left out: ${line}`);

// The snapshots are separate raw material for the older eras: without their files the modern build still succeeds.
if (hasSnapshots()) {
  const s = await buildSnapshots("dist");
  console.log(`${s.count} snapshots, largest play file ${Math.round(s.largestPlayBytes / 1000)} KB`);
} else {
  console.log("snapshots skipped: sources missing");
}
