// The account button in the round's header. The site's is drawn by the server and only while sign-in is on
// (site/src/components/AccountButton.tsx); this one always shows, as the app's credits and privacy are behind it too.
import { AccountLink } from "@/components/AccountLink";

export const AccountButton = ({ signedIn }: { signedIn: boolean }) => (
  <AccountLink signedIn={signedIn} label={signedIn ? "Account (signed in)" : "Account"} />
);
