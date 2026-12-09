// The account page (docs/sign-in-design.md, sections 3.1, 6, 7 and 9): sign in with an emailed code, and once signed
// in, sign out, sign out everywhere, or delete the account. The page is the same static HTML for everyone; its working
// part (src/components/Account.tsx) asks the server who is signed in once it runs in the browser. While sign-in is
// dark the proxy answers 404 for it (src/proxy.ts), and no link points to it (src/app/layout.tsx).
import type { Metadata } from "next";
import Link from "next/link";
import { Account } from "@/components/Account";
import { PageColours } from "@/components/PageColours";

export const metadata: Metadata = {
  title: "Account · Globeyear",
  description: "Sign in to keep your Globeyear stats across devices, or manage your account.",
  robots: { index: false },
};

export default function AccountPage() {
  return (
    <main className="plain">
      <PageColours />
      <p className="plain-home">
        <Link href="/" prefetch={false}>Globeyear</Link>
      </p>
      <h1>Account</h1>
      <Account />
    </main>
  );
}
