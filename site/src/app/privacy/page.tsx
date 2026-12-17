// The privacy page (docs/sign-in-design.md, section 10, and Peter's answers in section 13): what Globeyear keeps, why,
// who else handles it, for how long, and what a player can do about it, in plain words. Drafted from section 10's
// checklist; Peter approved publishing it on 5 December 2026 without a lawyer's review (Q6), and it names him (Q4's
// note and his answer the same day).
//
// The facts come from this repository (the tables in src/server/db/schema.ts, the cookies in src/server/player.ts and
// src/server/session.ts, the limits in src/server/login-code.ts and src/server/ratelimit.ts) and from the vendors' own
// pages, read 5 December 2026: Railway's privacy policy (railway.com/legal/privacy) and DPA (railway.com/legal/dpa);
// Resend's GDPR page (resend.com/security/gdpr: data stored in the United States, email logs kept 30 days) and DPA
// (resend.com/legal/dpa); Cloudflare's Email Routing docs (forwarded mail is not stored; its metrics are kept 31 days)
// and privacy policy (cloudflare.com/privacypolicy). Each of the three says it is certified under the EU-U.S. Data
// Privacy Framework and its UK Extension; the framework's own list was not checked. The site and its database run in
// Railway's region `sfo` (read from Railway's deployments on 5 December 2026), in the United States.
//
// Changed for the referral totals (src/server/referral.ts), dated by PRIVACY_CHANGED: one line on what is counted, "no
// analytics beyond those daily totals", and how long the totals are kept. Nothing about accounts changed.
//
// Shown only once privacyPublished() (src/server/privacy.ts); under `next dev` the draft shows with its gaps marked.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PrivacyApp } from "@/components/PrivacyApp";
import { CONTACT_ADDRESS as CONTACT } from "@/lib/contact";
import {
  PRIVACY_APP_EFFECTIVE,
  PRIVACY_CHANGED,
  PRIVACY_EFFECTIVE,
  PRIVACY_OPERATOR,
  privacyAppShown,
  privacyPublished,
} from "@/server/privacy";

export const metadata: Metadata = {
  title: "Privacy · Globeyear",
  description: "What Globeyear keeps about you, why, for how long, and what you can do about it.",
};

export default function Privacy() {
  const draft = process.env.NODE_ENV === "development";
  if (!privacyPublished() && !draft) notFound();
  const operator = PRIVACY_OPERATOR ?? "[name to come]";
  const effective = PRIVACY_APP_EFFECTIVE ?? PRIVACY_EFFECTIVE ?? "[date sign-in is switched on]";

  return (
    <main className="plain">
      <p className="plain-home">
        <Link href="/" prefetch={false}>Globeyear</Link>
      </p>
      <h1>Privacy</h1>
      <p className="plain-lead">Globeyear keeps as little about you as it can, and nothing that follows you elsewhere.</p>
      <p>
        In effect from {effective}.{PRIVACY_CHANGED !== null && ` Last changed ${PRIVACY_CHANGED}.`}
      </p>

      <h2>Who runs Globeyear</h2>
      <p>
        Globeyear is run by {operator}. For anything on this page, write to <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
      </p>

      <h2>If you play without an account</h2>
      <ul>
        <li>
          A cookie named <code>__Host-gy_anon</code> holds a random player number, signed so it cannot be forged. It
          is how the site knows your games are yours. Each visit renews it; browsers keep it for up to 400 days. When
          you play Globeyear inside another site&apos;s page (petergabor.com), your browser keeps a separate cookie for
          that page, so games played there are not joined to games played on globeyear.com.
        </li>
        <li>
          For each puzzle you play: the year you guessed, how far off it was, your score, the date on your device, and
          how long you took. Also the random puzzles and sets you start: a map, a year and a view.
        </li>
        <li>
          For the daily &quot;how everyone did&quot;, a daily guess is counted under a keyed hash of the puzzle and your
          network address, so that one address cannot count many times. The address itself is never stored.
        </li>
        <li>
          To stop floods of requests, the server counts requests per network address in its memory for at most a minute.
          These counts are not stored and end when the server restarts.
        </li>
        <li>
          When you arrive from a link that carries a short source tag, like globeyear.com/?ref=hn, the site adds one to
          that day&apos;s total for the tag and takes the tag out of the address bar. Only the daily totals are kept: no
          cookie, no address, nothing that links the visit to you.
        </li>
      </ul>
      <p>
        Nothing else: no name, no account, no analytics beyond those daily totals, no advertising. The site&apos;s own
        logs never hold your address, a cookie or what you typed. Railway, which hosts the site, may record network
        addresses in its own request logs.
      </p>

      <h2>If you sign in</h2>
      <p>Signing in is optional. It keeps your stats when you change device. With an account Globeyear also keeps:</p>
      <ul>
        <li>Your email address, in lower case, as you proved it with a code.</li>
        <li>
          A cookie named <code>__Host-gy_session</code> holding a random token. The database keeps only a hash of it,
          with when it started, when it was last used, and when it ends: 90 days after it was last used, and 400 days
          after you signed in at the latest.
        </li>
        <li>
          While you sign in, or delete your account: your email address with the code we email you. The code is kept
          only as a keyed hash, and is good for 10 minutes and 5 tries. Both are removed within a day and an hour, even if
          you never sign in.
        </li>
        <li>
          Counts that limit how many codes are sent and checked, kept under keyed hashes of your email address, your
          account or your network address, never the address itself, and removed within an hour of their window ending
          (a window is a day at most).
        </li>
      </ul>
      <p>
        When you first sign in on a device, the games you played there without an account join your new account. If the
        account already exists, the games played on that device without an account are deleted, and the device plays as
        your account.
      </p>

      {privacyAppShown() || draft ? <PrivacyApp /> : null}

      <h2>Cookies</h2>
      <p>
        Only the two above, and both are needed for the game to work. None tracks you or advertises. Nothing on Globeyear
        lets another site follow you, so a browser&apos;s Do Not Track signal has nothing to switch off.
      </p>

      <h2>Why</h2>
      <p>
        To run the game you asked to play: to keep your scores and streaks, to show how everyone did on the daily, and,
        if you sign in, to sign you in. And to keep the site working for everyone by stopping abuse. Where the GDPR
        applies, the first is needed for the service you asked for, and the second is Globeyear&apos;s legitimate interest
        in keeping the site safe.
      </p>

      <h2>Who else handles it</h2>
      <ul>
        <li>Railway hosts the site and its database, in the United States.</li>
        <li>
          Resend sends the sign-in emails. It keeps a log of each email (the address, the subject and whether it arrived)
          for 30 days, in the United States.
        </li>
        <li>
          Cloudflare runs globeyear.com&apos;s domain names and forwards email sent to {CONTACT}. It does not store the
          emails it forwards; it keeps their sender, recipient and subject for up to 31 days.
        </li>
      </ul>
      <p>
        Nobody else gets your data, and nothing is sold. Railway, Resend and Cloudflare each say they are certified under
        the EU-U.S. Data Privacy Framework and its UK Extension, and they also use the EU&apos;s standard contractual
        clauses for data sent to the United States.
      </p>

      <h2>How long</h2>
      <ul>
        <li>
          Your games and your account are kept until you delete them. Globeyear does not delete them after a time without
          play.
        </li>
        <li>
          Sessions, codes and request counts end as described above. The daily totals per source tag are kept, since
          they hold nothing about anyone.
        </li>
        <li>
          Deleted data stays in the database&apos;s backups until they expire: up to 27 days. Resend&apos;s email log
          expires after 30 days.
        </li>
        <li>
          Without an account, your games are linked to you only by the cookie on your device. If it is cleared, the site
          starts you afresh, and nothing links the old games to you.
        </li>
      </ul>

      <h2>What you can do</h2>
      <ul>
        <li>
          Delete your account, in the account menu: it deletes your email address, your sessions and codes, and every
          game of yours. A random puzzle you started may stay, with nothing that points to you, since it holds only a map,
          a year and a view. A last email confirms the deletion.
        </li>
        <li>Sign out on one device, or everywhere at once, in the same menu.</li>
        <li>
          To see or get a copy of what Globeyear keeps about your account, or to change its email address, write to{" "}
          <a href={`mailto:${CONTACT}`}>{CONTACT}</a> from that address.
        </li>
        <li>
          If the GDPR applies to you, you can also ask to restrict or object to what is done with your data, and complain
          to your data protection authority.
        </li>
      </ul>

      <h2>Children</h2>
      <p>
        Anyone may play. Accounts are for people 13 and over, and Globeyear does not ask your age. If we learn that an
        account belongs to a child under 13, we delete it.
      </p>

      <h2>Changes</h2>
      <p>
        A change to this page is published here with a new date at the top. A change that matters to account holders is
        also emailed to them before it takes effect.
      </p>

      <p className="plain-back">
        <Link href="/" prefetch={false}>Play today&apos;s puzzle</Link>
      </p>
    </main>
  );
}
