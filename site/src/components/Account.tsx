"use client";
// The account page's working part (src/app/account; docs/sign-in-design.md, sections 3.1, 6, 7 and 9): signing in with
// an emailed code, and once signed in the account menu: sign out, sign out everywhere, delete the account. It asks the
// server who is signed in when it starts (GET /api/auth/me), so the page itself stays the same static HTML for everyone.
//
// What it says before it acts: on sign-out, that the browser starts afresh (section 7); before deletion, what goes and
// what stays (section 9). A sign-in goes straight back to the game, and the sign-in screen does not repeat what
// happens to this browser's games (section 6.3): the privacy page says it (Peter, 9 December 2026).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { ApiFailure, TOO_MANY } from "@/lib/api";
import { askDeleteCode, askSignInCode, deleteAccount, signIn, signOut, signOutEverywhere, whoAmI } from "@/lib/auth";
import { BRING_STREAK, device, thisDevice } from "@/lib/device";
import styles from "./Account.module.css";
import { SEEN_ALL_KEY, markSeen } from "./HowToPlay";

/** What the page says for a failed call; `typed` is whether the call sent an address the player typed. */
function problem(e: unknown, typed = false): string {
  const code = e instanceof ApiFailure ? e.code : null;
  switch (code) {
    case "too_many":
      return TOO_MANY;
    case "wrong_code":
      return "That code is wrong or has expired. Ask for a new one if it keeps failing.";
    case "bad_request":
      return typed ? "That does not look like an email address. Check it and try again." : `That could not be sent as it is. ${device().kind === "app" ? "Go back" : "Reload the page"} and try again.`;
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
  // The footer's "Sign in" / "Account" link is drawn by the server per request; after a sign-in, sign-out or deletion
  // it is drawn again, so it does not keep saying the old state on later pages.
  const router = useRouter();

  useEffect(() => {
    let live = true;
    whoAmI()
      .then((email) => live && setView(email === null ? { at: "email" } : { at: "account", email }))
      .catch((e: unknown) => live && setView({ at: "unavailable", message: problem(e) }));
    return () => {
      live = false;
    };
  }, []);

  /**
   * Runs one call with the page busy, and shows its failure; a signed_out failure goes back to the sign-in form.
   * Resolves to whether the call succeeded. `typed` says the call sent an address the player typed.
   */
  async function act(run: () => Promise<void>, typed = false): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await run();
      return true;
    } catch (e) {
      setError(problem(e, typed));
      if (e instanceof ApiFailure && e.code === "signed_out") setView({ at: "email" });
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** Shows `next` after a change of who is signed in, and has the server draw the footer's link again. */
  function changed(next: View) {
    setView(next);
    router.refresh();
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
      }, true)} />;
    case "code":
      return (
        <CodeStep
          {...common}
          email={view.email}
          onSubmit={(code) => act(async () => {
            await signIn(view.email, code);
            // a signed-in player has played before: How to play stays shut on this browser (the ? button still opens it),
            // on the All eras daily the sign-in goes back to as well
            markSeen();
            markSeen(SEEN_ALL_KEY);
            // straight back to the game, signed in (Peter, 9 December 2026); the round there asks the server afresh,
            // and the refresh has the footer's link drawn again as "Account"
            router.push("/");
            router.refresh();
          })}
          onResend={() => act(() => askSignInCode(view.email))}
          onBack={() => {
            setError(null);
            setView({ at: "email" });
          }}
        />
      );
    case "account":
      return <Menu {...common} email={view.email} act={act} setView={setView} changed={changed} />;
    case "delete":
      return (
        <DeleteStep
          {...common}
          email={view.email}
          onAsk={() => act(askDeleteCode)}
          onDelete={(code, confirm) => act(async () => {
            await deleteAccount(code, confirm);
            changed({ at: "deleted" });
          })}
          onCancel={() => {
            setError(null);
            setView({ at: "account", email: view.email });
          }}
        />
      );
    case "signed-out":
      return <SignedOut everywhere={view.everywhere} />;
    case "deleted":
      return (
        <>
          <p role="status" className={styles.done}>
            Your account is deleted, with every game played with it. A last email confirms it. This {thisDevice()} now
            plays without an account.
          </p>
          <p className="plain-back">
            <Link href="/" prefetch={false}>Play today&apos;s puzzle</Link>
          </p>
        </>
      );
  }
}

type Common = { busy: boolean; error: string | null };

export function SignedOut({ everywhere }: { everywhere: boolean }) {
  const everyOne = device().kind === "app" ? "Signed out everywhere." : "Signed out on every browser.";
  return (
    <>
      <p role="status" className={styles.done}>
        {everywhere ? everyOne : "Signed out."} This {thisDevice()} now plays without an account, starting afresh. Your
        games stay in your account for when you sign in again.
      </p>
      <p className="plain-back">
        <Link href="/" prefetch={false}>Play today&apos;s puzzle</Link>
      </p>
    </>
  );
}

function Problem({ error }: { error: string | null }) {
  return error === null ? null : (
    <p role="alert" className={styles.problem}>
      {error}
    </p>
  );
}

/** A labelled field; the input gets the label's id, and the hint's id when there is a hint, for aria-describedby. */
function Field({ label, children, hint }: { label: string; children: (id: string, hintId: string | undefined) => ReactNode; hint?: string }) {
  const id = useId();
  const hintId = hint === undefined ? undefined : `${id}-hint`;
  return (
    <p className={styles.field}>
      <label htmlFor={id}>{label}</label>
      {children(id, hintId)}
      {hint !== undefined && (
        <span id={hintId} className={styles.hint}>
          {hint}
        </span>
      )}
    </p>
  );
}

export function EmailStep({ busy, error, onSubmit }: Common & { onSubmit: (email: string) => void }) {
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
      {device().kind === "app" ? <p>{BRING_STREAK}</p> : null}
      <Field label="Email address">
        {(id) => (
          <input
            id={id}
            className={styles.input}
            type="email"
            autoComplete="email"
            inputMode="email"
            maxLength={254}
            // each step puts the focus in its first field, so it is not lost when the step before goes; not here in the
            // app, whose account screen holds more than this form: its keyboard would cover the rest as it opens
            autoFocus={device().kind === "web"}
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
            autoFocus
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        )}
      </Field>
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

export function Menu({ busy, error, email, act, setView, changed }: Common & {
  email: string;
  act: (run: () => Promise<void>) => Promise<boolean>;
  setView: (v: View) => void;
  changed: (v: View) => void;
}) {
  return (
    <>
      <p>
        Signed in as <strong>{email}</strong>.
      </p>
      <Problem error={error} />
      <h2>Sign out</h2>
      <p>This {thisDevice()} then plays without an account, starting afresh. Your games stay in your account.</p>
      <p className="plain-actions">
        <button type="button" className="plain-retry" disabled={busy} onClick={() => act(async () => {
          await signOut();
          changed({ at: "signed-out", everywhere: false });
        })}>
          Sign out
        </button>
        <button type="button" className={styles.link} disabled={busy} onClick={() => act(async () => {
          await signOutEverywhere();
          changed({ at: "signed-out", everywhere: true });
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

function DeleteStep({ busy, error, email, onAsk, onDelete, onCancel }: Common & {
  email: string;
  onAsk: () => Promise<boolean>;
  onDelete: (code: string, confirm: string) => void;
  onCancel: () => void;
}) {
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
        <button type="button" className="plain-retry" disabled={busy} onClick={async () => {
          // the code and DELETE fields show only once a code is on its way
          if (await onAsk()) setAsked(true);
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
                autoFocus
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            )}
          </Field>
          <Field label="Type DELETE" hint="Delete my account works once DELETE is typed, in capitals.">
            {(id, hintId) => (
              <input
                id={id}
                aria-describedby={hintId}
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
