// All a version of the app too old for the site shows (APP_MIN_VERSION, site/src/server/env.ts).

/**
 * The app's page in the App Store. Until Apple has given the app its number this is the App Store's front page. It must
 * be the app's own page (https://apps.apple.com/app/id<number>) before the first release: a version that is too old
 * one day has only the address it was built with.
 */
const STORE_PAGE = "https://apps.apple.com/";

export const UpdateScreen = () => (
  <main className="plain app-screen">
    <h1>Update Globeyear to keep playing</h1>
    <p>This version no longer works with globeyear.com. Your games and streak are safe.</p>
    <p className="plain-back">
      <a href={STORE_PAGE}>Open the App Store</a>
    </p>
  </main>
);
