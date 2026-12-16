// The round header's way to the account: a round button with a person in it. The site's is drawn by the server
// (AccountButton.tsx), the iPhone app's by the app (mobile/src/AccountButton.tsx).
import Link from "next/link";
import styles from "./Round.module.css";

export function AccountLink({ signedIn, label }: { signedIn: boolean; label: string }) {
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
