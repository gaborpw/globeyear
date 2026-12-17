# Globeyear for iPhone

The game's own screens (`../site/src`) packed into an iPhone app with Capacitor 9. What differs between the website and
the app is in one place, `site/src/lib/device.ts`; the app's version of it is `src/native-device.ts`.

Needs Node 24, Xcode 27 and the site's packages installed (`npm ci --ignore-scripts` in `../site`).

```sh
npm ci --ignore-scripts
npm run check   # types, tests, and the packed screens
VITE_API_ORIGIN=https://localhost:3443 npm run ios   # pack the screens into ios/ for the server below, then build in Xcode
```

`npm run ios` on its own packs the app for players: it plays on globeyear.com, where every guess is a real one.

## On a real iPhone: TestFlight

```sh
npm run testflight            # the latest main alone: checks, builds, signs and uploads
npm run testflight -- --try   # any copy: the same, without the upload
```

`scripts/testflight.ts` refuses a copy that is not exactly GitHub's latest main, and one that does not play on
globeyear.com. The build number is how many commits main has. It needs Xcode signed in to the Apple account (Settings,
Accounts) and the app's entry in App Store Connect (`com.globeyear.app`). Guesses made in a TestFlight build are real
ones. What the app declares about privacy is in the two `PrivacyInfo.xcprivacy` files: change them with the privacy page.

## The widget

`ios/App/GlobeyearWidget`. The app leaves a small record in storage the two share (`src/widget.ts`,
`ios/App/App/WidgetRecordPlugin.swift`), and `Face.swift` works out what to show from it and the date. Its tests:

```sh
xcodebuild test -project ios/App/App.xcodeproj -scheme WidgetTests -destination 'platform=iOS Simulator,name=iPhone 17e'
```

## Playing against a server on this Mac

Never test against globeyear.com: guesses there count in everyone's daily results.

1. Run the site on `http://127.0.0.1:3000` with a database of its own (`../site/README.md`).
2. `node scripts/local-https.ts` puts `https://localhost:3443` in front of it. The player cookie needs https.
3. Trust its certificate in the simulator only: `xcrun simctl keychain booted add-root-cert .local/authority.pem`.
4. `VITE_API_ORIGIN=https://localhost:3443 npm run ios`, then build and run in the simulator.

## Does the app stay the same player?

Checked on 15 December 2026 (iPhone 17e simulator, iOS 27.2, Capacitor 9.2.0), counting rows in the server's `player`
table. iOS keeps the site's `__Host-gy_anon` cookie by itself (`HttpOnly`, `SameSite=None`, `Partitioned`), so the app
stores nothing of its own.

| After | Same player | Opened on |
|---|---|---|
| Two guesses, app ended and started | yes | map 3 |
| The app installed again over itself, phone restarted | yes | map 3 |
| Server stopped, Guess, server back, Guess | yes | the guess stored once |

The session cookie of a signed-in player is kept the same way, over closing the app and installing it again over itself.
A server that took 26 seconds to answer gave "Can't reach Globeyear" after 15, and "Try again".

Not checked yet: a real iPhone.

## The icon

Peter picked the painted globe on 16 December 2026. `icon/` holds its three drawings: light, dark (no ground, iOS adds
its own) and tinted (greys). The PNGs in `ios/App/App/Assets.xcassets/AppIcon.appiconset` are those at 1024 px, and the
launch screen's globe is the same drawing at 160 pt. The outlines are today's borders from Natural Earth (public
domain), not a map from the game, so the icon gives no answer away.
