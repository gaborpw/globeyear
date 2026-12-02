// `npm run build`: compiles the play maps, reveals and index into dist/ from the real data, and prints one summary line.
import { buildAll } from "../src/compile.ts";

const r = await buildAll("dist");
console.log(`${r.maps} distinct maps, ${r.spans} spans, largest play file ${Math.round(r.largestPlayBytes / 1000)} KB`);
for (const line of r.leftOut) console.log(`left out: ${line}`);
