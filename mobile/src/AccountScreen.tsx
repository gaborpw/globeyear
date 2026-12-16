// The app's account screen: the daily reminder, the site's account form, then what the foot of the site's pages holds.
// While the site has sign-in switched off (SIGN_IN there) only the form is left out.
import Link from "next/link";
import { Account } from "@/components/Account";
import { version } from "../package.json";
import { ReminderRow } from "./ReminderRow";
import { Screen } from "./Screen";

export function AccountScreen({ signIn }: { signIn: boolean }) {
  return (
    <Screen title="Account">
      <ReminderRow />
      {signIn ? <Account /> : null}
      <h2>About</h2>
      <ul className="app-links">
        <li><Link href="/credits">Credits</Link></li>
        <li><Link href="/privacy">Privacy</Link></li>
        <li><Link href="/support">Support</Link></li>
      </ul>
      <p className="app-version">Globeyear {version}</p>
    </Screen>
  );
}
