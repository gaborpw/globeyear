"use client";
// The account page's working part (src/app/account; docs/sign-in-design.md, sections 3.1, 6, 7 and 9): signing in with
// an emailed code, and once signed in the account menu: sign out, sign out everywhere, delete the account. It asks the
// server who is signed in when it starts (GET /api/auth/me), so the page itself stays the same static HTML for everyone.
//
// What it says before it acts, as the design asks: before a code is checked, what happens to this browser's games
// (section 6.3); on sign-out, that the browser starts afresh (section 7); before deletion, what goes and what stays
// (section 9). The server never says whether an address has an account, so the sign-in screen says both cases.
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { ApiFailure, TOO_MANY } from "@/lib/api";
import { askDeleteCode, askSignInCode, deleteAccount, signIn, signOut, signOutEverywhere, whoAmI } from "@/lib/auth";
import styles from "./Account.module.css";

/** What the page says for a failed call. */
function problem(e: unknown): string {
  const code = e instanceof ApiFailure ? e.code : null;
  switch (code) {
    case "too_many":
      return TOO_MANY;
    case "wrong_code":
      return "That code is wrong or has expired. Ask for a new one if it keeps failing.";
    case "bad_request":
      return "That does not look like an email address. Check it and try again.";
    case "signed_out":
      return "You are signed out. Sign in again to go on.";
    case "not_found":
      return "Signing in is not open yet.";
    default:
      return "Globeyear could not be reached. Check your connection and try again.";
  }
}

type View =
  | { at: "loading" }
  | { at: "unavailable"; message: string }
  | { at: "email" }
  | { at: "code"; email: string }
  | { at: "welcome"; email: string; created: boolean; joined: number }
  | { at: "account"; email: string }
  | { at: "delete"; email: string }
  | { at: "signed-out"; everywhere: boolean }
  | { at: "deleted" };

/** A six-digit code, as typed: spaces and dashes dropped, so a pasted "123 456" works. */
const digits = (typed: string) => typed.replace(/[\s-]/g, "");

export function Account() {
  const [view, setView] = useState<View>({ at: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    whoAmI()
      .then((email) => live && setView(email === null ? { at: "email" } : { at: "account", email }))
      .catch((e: unknown) => live && setView({ at: "unavailable", message: problem(e) }));
    return () => {
      live = false;
    };
  }, []);

  /** Runs one call with the page busy, and shows its failure; a signed_out failure goes back to the sign-in form. */
  async function act(run: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await run();
    } catch (e) {
      setError(problem(e));
      if (e instanceof ApiFailure && e.code === "signed_out") setView({ at: "email" });
    } finally {
      setBusy(false);
    }
  }

  const common = { busy, error };
  switch (view.at) {
    case "loading":
      return <p aria-live="polite">Loading…</p>;
    case "unavailable":
      return <p role="alert">{view.message}</p>;
    case "email":
      return <EmailStep {...common} onSubmit={(email) => act(async () => {
        await askSignInCode(email);
        setView({ at: "code", email });
      })} />;
    case "code":
      return (
        <CodeStep
          {...common}
          email={view.email}
          onSubmit={(code) => act(async () => {
            const done = await signIn(view.email, code);
            setView({ at: "welcome", email: view.email, ...done });
          })}
          onResend={() => act(() => askSignInCode(view.email))}
          onBack={() => {
            setError(null);
            setView({ at: "email" });
          }}
        />
      );
    case "welcome":
      return (
        <>
          <p role="status" className={styles.done}>
            Signed in as <strong>{view.email}</strong>.{" "}
            {view.created
              ? view.joined > 0
                ? `Added ${view.joined} ${view.joined === 1 ? "game" : "games"} from this browser to your new account.`
                : "Your new account is ready."
              : "This browser now plays as your account."}
          </p>
          <p className="plain-back">
            <Link href="/" prefetch={false}>Play today&apos;s puzzle</Link>
          </p>
        </>
      );
    case "account":
      return <Menu {...common} email={view.email} act={act} setView={setView} />;
    case "delete":
      return (
        <DeleteStep
          {...common}
          email={view.email}
          onAsk={() => act(askDeleteCode)}
          onDelete={(code, confirm) => act(async () => {
            await deleteAccount(code, confirm);
            setView({ at: "deleted" });
          })}
          onCancel={() => {
            setError(null);
            setView({ at: "account", email: view.email });
          }}
        />
      );
    case "signed-out":
      return (
        <>
          <p role="status" className={styles.done}>
            {view.everywhere ? "Signed out on every browser." : "Signed out."} This browser now plays without an account,
            starting afresh. Your games stay in your account for when you sign in again.
          </p>
          <p className="plain-back">
            <Link href="/" prefetch={false}>Play today&apos;s puzzle</Link>
          </p>
        </>
      );
    case "deleted":
      return (
        <>
          <p role="status" className={styles.done}>
            Your account is deleted, with every game played with it. A last email confirms it. This browser now plays
            without an account.
          </p>
          <p className="plain-back">
            <Link href="/" prefetch={false}>Play today&apos;s puzzle</Link>
          </p>
        </>
      );
  }
}

type Common = { busy: boolean; error: string | null };

function Problem({ error }: { error: string | null }) {
  return error === null ? null : (
    <p role="alert" className={styles.problem}>
      {error}
    </p>
  );
}

function Field({ label, children, hint }: { label: string; children: (id: string) => ReactNode; hint?: string }) {
  const id = useId();
  return (
    <p className={styles.field}>
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint !== undefined && <span className={styles.hint}>{hint}</span>}
    </p>
  );
}

function EmailStep({ busy, error, onSubmit }: Common & { onSubmit: (email: string) => void }) {
  const [email, setEmail] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy && email.trim() !== "") onSubmit(email.trim());
  };
  return (
    <form onSubmit={submit} className={styles.form}>
      <p>
        Signing in is optional. It keeps your stats and streaks when you change device. There is no password: we email
        you a code.
      </p>
      <Field label="Email address">
        {(id) => (
          <input
            id={id}
            className={styles.input}
            type="email"
            autoComplete="email"
            inputMode="email"
            maxLength={254}
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        )}
      </Field>
      <Problem error={error} />
      <p className="plain-actions">
        <button type="submit" className="plain-retry" disabled={busy}>
          Email me a code
        </button>
      </p>
      <p className={styles.small}>
        What Globeyear keeps, and why: <a href="/privacy">Privacy</a>.
      </p>
    </form>
  );
}

function CodeStep({ busy, error, email, onSubmit, onResend, onBack }: Common & { email: string; onSubmit: (code: string) => void; onResend: () => void; onBack: () => void }) {
  const [code, setCode] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy) onSubmit(digits(code));
  };
  return (
    <form onSubmit={submit} className={styles.form}>
      <p>
        If <strong>{email}</strong> can get email, a 6-digit code is on its way. It works for 10 minutes, once.
      </p>
      <Field label="Code from the email">
        {(id) => (
          <input
            id={id}
            className={`${styles.input} ${styles.code}`}
            type="text"
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="[0-9 \-]*"
            maxLength={9}
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        )}
      </Field>
      <div className={styles.warning}>
        <p>Before you sign in, what happens to the games played on this browser without an account:</p>
        <ul>
          <li>If this address has no account yet, they join your new account.</li>
          <li>
            If it already has one, they are deleted, and this browser plays as your account from then on.
          </li>
        </ul>
      </div>
      <Problem error={error} />
      <p className="plain-actions">
        <button type="submit" className="plain-retry" disabled={busy}>
          Sign in
        </button>
        <button type="button" className={styles.link} onClick={onResend} disabled={busy}>
          Send a new code
        </button>
        <button type="button" className={styles.link} onClick={onBack} disabled={busy}>
          Use another address
        </button>
      </p>
    </form>
  );
}

function Menu({ busy, error, email, act, setView }: Common & { email: string; act: (run: () => Promise<void>) => Promise<void>; setView: (v: View) => void }) {
  return (
    <>
      <p>
        Signed in as <strong>{email}</strong>.
      </p>
      <Problem error={error} />
      <h2>Sign out</h2>
      <p>This browser then plays without an account, starting afresh. Your games stay in your account.</p>
      <p className="plain-actions">
        <button type="button" className="plain-retry" disabled={busy} onClick={() => act(async () => {
          await signOut();
          setView({ at: "signed-out", everywhere: false });
        })}>
          Sign out
        </button>
        <button type="button" className={styles.link} disabled={busy} onClick={() => act(async () => {
          await signOutEverywhere();
          setView({ at: "signed-out", everywhere: true });
        })}>
          Sign out everywhere
        </button>
      </p>
      <h2>Delete your account</h2>
      <p>
        Deletes your email address, your sessions and every game played with this account. It cannot be undone. A random
        puzzle you started may stay, with nothing that points to you.
      </p>
      <p className="plain-actions">
        <button type="button" className={styles.danger} disabled={busy} onClick={() => setView({ at: "delete", email })}>
          Delete account…
        </button>
      </p>
      <p className={styles.small}>
        What Globeyear keeps, and why: <a href="/privacy">Privacy</a>.
      </p>
    </>
  );
}

function DeleteStep({ busy, error, email, onAsk, onDelete, onCancel }: Common & { email: string; onAsk: () => void; onDelete: (code: string, confirm: string) => void; onCancel: () => void }) {
  const [code, setCode] = useState("");
  const [confirm, setConfirm] = useState("");
  const [asked, setAsked] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy && confirm === "DELETE") onDelete(digits(code), confirm);
  };
  return (
    <form onSubmit={submit} className={styles.form}>
      <h2>Delete your account</h2>
      <p>
        To be sure it is you, we email a code to <strong>{email}</strong>. Then type the code and the word DELETE.
      </p>
      <p className="plain-actions">
        <button type="button" className="plain-retry" disabled={busy} onClick={() => {
          setAsked(true);
          onAsk();
        }}>
          {asked ? "Send a new code" : "Email me a code"}
        </button>
      </p>
      {asked && (
        <>
          <Field label="Code from the email">
            {(id) => (
              <input
                id={id}
                className={`${styles.input} ${styles.code}`}
                type="text"
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9 \-]*"
                maxLength={9}
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            )}
          </Field>
          <Field label="Type DELETE">
            {(id) => (
              <input
                id={id}
                className={styles.input}
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            )}
          </Field>
        </>
      )}
      <Problem error={error} />
      <p className="plain-actions">
        {asked && (
          <button type="submit" className={styles.danger} disabled={busy || confirm !== "DELETE"}>
            Delete my account
          </button>
        )}
        <button type="button" className={styles.link} onClick={onCancel} disabled={busy}>
          Keep my account
        </button>
      </p>
    </form>
  );
}
