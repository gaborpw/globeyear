// The clean-up of sign-in's short-lived rows, on a clock (docs/sign-in-design.md, section 4; the privacy page's
// promises): codes over 24 hours old, ended limit windows and ended sessions (sweep in src/server/login-code.ts). The
// server sweeps when it starts and then every hour, whether sign-in is on or not, so the rows go on time on a quiet
// day too; code requests do not sweep, so a failed clean-up never stops one. Started from src/instrumentation.ts,
// once per server process. A failed sweep is logged (report, no address in it) and the next one tries again.
import "server-only";
import { report } from "./errors";
import { sweep } from "./login-code";

/** How often the server sweeps. */
export const SWEEP_EVERY_MS = 60 * 60_000;

type SweepDeps = { run?: () => Promise<void>; every?: number };

/** Sweeps now and every `every` ms; returns a function that stops it. The timer never keeps the process alive. */
export function startSweeping(deps: SweepDeps = {}): () => void {
  const run = deps.run ?? (() => sweep());
  const once = () => {
    run().catch((e: unknown) => void report(e, "sweep"));
  };
  once();
  const timer = setInterval(once, deps.every ?? SWEEP_EVERY_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
