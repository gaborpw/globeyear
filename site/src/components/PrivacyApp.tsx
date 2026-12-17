// The privacy page's part on the iPhone app (src/app/privacy). A draft for Peter: it shows on the page only once
// PRIVACY_APP_EFFECTIVE (src/server/privacy.ts) has the date he approved it for, and until then under `next dev`.
//
// Its facts come from the app's code: the cookies are kept by iOS for the app (mobile/src/native-device.ts, whose
// X-Globeyear-App header nothing on the server reads), and what stays on the phone is in mobile/src/open-day.ts,
// status.ts, reminder.ts and widget.ts, and the site's own theme and How to play settings.
export function PrivacyApp() {
  return (
    <>
      <h2>In the iPhone app</h2>
      <p>
        Globeyear for iPhone plays the same game through the same server. It keeps the same two cookies for the same
        reasons, so everything on this page holds there too. It does not track you, and has no analytics and no
        advertising.
      </p>
      <p>These stay on your iPhone, and are never sent to Globeyear:</p>
      <ul>
        <li>Your settings: light or dark, the daily reminder and its time, and that you have seen How to play.</li>
        <li>How far you are with each daily, so that the app can go on with it after midnight.</li>
        <li>What the Home Screen widget shows: the date, maps played, your points and your streak.</li>
      </ul>
      <p>
        The daily reminder is set on your iPhone itself. Nothing is sent to it from outside. Each request the app makes
        says which version of the app it is; Globeyear does not store that.
      </p>
      <p>
        Deleting the app removes all of this from your iPhone. Without an account, nothing then links your old games to
        you. With one, your games stay in your account until you delete it. Apple runs the App Store and, if you chose to
        share them with developers, passes on crash reports and usage figures that do not name you.
      </p>
    </>
  );
}
