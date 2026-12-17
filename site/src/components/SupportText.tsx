// The Support page's text (src/app/support): what the iPhone app is and what its players ask. Apple wants an address
// with it for the app's listing, and the app's account screen links to it (mobile/src/AccountScreen.tsx).
// What it says of the app is the app's own rules: mobile/src/reminder.ts, mobile/src/open-day.ts and mobile/src/widget.ts.
import { CONTACT_ADDRESS } from "../lib/contact";

export function SupportText() {
  return (
    <>
      <p className="plain-lead">Globeyear shows you a globe with its borders. You guess the year.</p>
      <p>
        Play at globeyear.com or in Globeyear for iPhone, which needs iOS 16 or later. Both have the same maps each day,
        and both are free. For help with either, write to <a href={`mailto:${CONTACT_ADDRESS}`}>{CONTACT_ADDRESS}</a>.
      </p>

      <h2>How do I bring my streak to the app?</h2>
      <p>
        Sign in on globeyear.com first, in the browser you play in. Then sign in with the same email address in the app.
        The order matters: games played without an account join it only when the account is new. Signing in to an account
        you already have deletes the games that device played without it.
      </p>

      <h2>I did not finish before midnight. Is my streak gone?</h2>
      <p>
        Not yet. Open the app the next day and it goes on with yesterday&apos;s maps, then offers today&apos;s. Do it in
        the morning: in the Americas, yesterday&apos;s maps close in the afternoon or evening. On globeyear.com, finish in
        the page you left open.
      </p>

      <h2>The daily reminder does not come</h2>
      <p>
        Tap the person at the top right and check that Daily reminder is on. If it says notifications are off, allow them
        for Globeyear in iPhone Settings, under Notifications. There is no reminder on a day you have already finished,
        and they stop when you have not opened the app for 14 days.
      </p>

      <h2>How do I add the widget?</h2>
      <p>
        Touch and hold your Home Screen, tap Edit, then Add Widget, and search for Globeyear. It shows the All eras daily.
        A day you play on globeyear.com shows in it once you open the app.
      </p>

      <h2>No sign-in code in my email</h2>
      <p>Look in your spam folder. A code works for 10 minutes; after that, ask for a new one.</p>

      <h2>How do I delete my account?</h2>
      <p>
        In the app or on globeyear.com, open the account page and choose Delete account. It deletes your email address and
        every game played with the account. Deleting the app from your iPhone does not delete your account.
      </p>

      <h2>A border or a year looks wrong</h2>
      <p>
        Write to us with the daily&apos;s number and the place. Borders are approximate, drawn for world scale, and{" "}
        <a href="/credits">Credits</a> says where they come from.
      </p>
    </>
  );
}
