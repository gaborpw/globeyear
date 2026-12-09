// `node scripts/seam-report.ts`: prints what changes between the maps of 31 December 1944 and 31 December 1945 (src/seam.ts), biggest land
// first, and any day of 1945 on which an atom has no holder. Needs the sources (npm run fetch). Not part of the build.
import { noStateEntries, realAtoms, realPeriods, unclaimedIds } from "../src/real.ts";
import { seamChanges, seamGaps, seamReport } from "../src/seam.ts";

const periods = realPeriods();
const atoms = realAtoms();
const gaps = seamGaps(periods, atoms, unclaimedIds(), noStateEntries());
const changes = seamChanges(periods, atoms);
console.log(`${changes.length} atoms change holder between 1944 and 1945; ${gaps.length} gaps in 1945`);
for (const line of gaps) console.log(`gap from ${line}`);
for (const line of seamReport(changes)) console.log(line);
