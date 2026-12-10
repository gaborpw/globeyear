// The way in to the account page from the round's header (Peter, 9 December 2026: "Can you make the sign up / sign in
// option bigger? And not at the bottom"; until then the only way in was a small link at the foot of the page, which
// stays). A round button beside Stats and How to play, in their style: a person, "Sign in" to a screen reader; once
// signed in a filled person in the accent colour, "Account (signed in)". Either way it opens /account.
//
// It is drawn by the server for each request, as the footer's link is (src/app/layout.tsx): only while sign-in is on,
// and signed in when the browser holds a session cookie (not checked here: the account page checks it). The round's
// page is the same static HTML for everyone, so each page passes this to the round (<Round account>) as a part of its
// own that is finished per request (AccountSlot). A sign-in, sign-out or deletion on the account page draws it again
// (router.refresh in Account.tsx).
//
// A link handled by the app, not a full page load: going back from the account page finds the round as it was left,
// the year being picked included (Round.tsx keeps it when the same puzzle comes again). A daily's guesses and a day's
// or a set's progress are kept by the server anyway.
import Link from "next/link";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import { SESSION_COOKIE } from "@/server/session";
import { signInOn } from "@/server/signin-flag";
import styles from "./Round.module.css";

/** The link's name to a screen reader, signed out and signed in. */
export const SIGN_IN_LABEL = "Sign in";
export const SIGNED_IN_LABEL = "Account (signed in)";

async function AccountButton() {
  await connection();
  if (!signInOn()) return null;
  const signedIn = (await cookies()).has(SESSION_COOKIE);
  const label = signedIn ? SIGNED_IN_LABEL : SIGN_IN_LABEL;
  return (
    <Link href="/account" prefetch={false} className={signedIn ? `${styles.account} ${styles.signedIn}` : styles.account} aria-label={label} title={label}>
      {/* a head and shoulders: drawn in outline signed out, filled once signed in */}
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">
        <circle cx="10" cy="6.5" r="3.5" />
        <path d="M3 17.5c0-3.6 3.1-6 7-6s7 2.4 7 6z" />
      </svg>
    </Link>
  );
}

/**
 * The header's account button as a part of the page finished per request. Until it comes, an empty place of its size
 * holds its room, so the tools beside it do not move when it arrives (with sign-in off it then leaves nothing).
 */
export function AccountSlot() {
  return (
    <Suspense fallback={<span className={styles.accountRoom} aria-hidden="true" />}>
      <AccountButton />
    </Suspense>
  );
}
