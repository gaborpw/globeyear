// Checks the site's configuration when a Next.js server starts. Next.js calls register() once when a server instance
// starts (`next start`, `next dev`) and waits for it before it answers any request (see the Next.js docs,
// app/guides/instrumentation). When it throws, the error is printed at once; `next dev` then stops, and `next start`
// keeps running but answers every request with a 500 and the same error in its log (Next.js 16.4.6, tried).
//
// It checks the settings in src/server/env.ts: PLAYER_COOKIE_SECRET is set and at least 32 characters long,
// DAILY_EPOCH is set to a real date as YYYY-MM-DD, and FIVE_MAP_FROM, when set, is `off` or a real date no earlier than it.
// APP_MIN_VERSION, when set, is a version like 1.2.0.
// Then sign-in's settings: RESEND_API_KEY, when set, is shaped like a Resend key, and SIGN_IN is `on` only with one.
// Once all pass it logs one line naming whether sign-in is on and whether the key is set, never the key, and starts the
// hourly clean-up of sign-in's codes, limits and ended sessions (src/server/sweeper.ts).
//
// `next build` does not call register(): Next.js returns early when NEXT_PHASE is phase-production-build (in
// registerInstrumentation, next/dist/server/lib/router-utils/instrumentation-globals.external.js), so the build needs
// no secret and no epoch. register() runs in each runtime the server uses; the check runs in the Node.js runtime,
// where the site's routes run, and the module is loaded inside it so the other runtimes never load it.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { appMinVersion, checkSignIn, dailyEpoch, fiveMapFrom, playerSecret, resendApiKey, signInOn } = await import("./server/env");
    playerSecret();
    dailyEpoch();
    fiveMapFrom();
    appMinVersion();
    checkSignIn();
    // One line in the deploy log that says, by name only, whether sign-in is on and whether its key is there, so the
    // key can be confirmed without anyone reading it.
    const state = { level: "info", event: "start", signIn: signInOn() ? "on" : "off", resendApiKey: resendApiKey() === null ? "unset" : "set" };
    console.info(JSON.stringify(state));
    // Sign-in's short-lived rows are cleared on a clock too (src/server/sweeper.ts), whenever there is a database.
    if (process.env.DATABASE_URL) {
      const { startSweeping } = await import("./server/sweeper");
      startSweeping();
    }
  }
}
