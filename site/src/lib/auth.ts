// The browser's side of the sign-in API (src/server/auth-api.ts; docs/sign-in-design.md): one function per call the
// account page (src/components/Account.tsx) makes. As src/lib/api.ts, every failure is an ApiFailure carrying the API's
// error code, or null when the server could not be reached or did not answer in the API's shape. Every POST is
// application/json, with a body even when it has nothing to say (`{}`); the browser adds the Origin and
// Sec-Fetch-Site headers the server checks.
import { ApiFailure } from "./api";

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { ...init, cache: "no-store", credentials: "same-origin" });
  } catch {
    throw new ApiFailure(null);
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // not JSON: a proxy's error page, or a connection cut half-way
  }
  if (!response.ok) {
    const code = typeof body === "object" && body !== null ? (body as { code?: unknown }).code : undefined;
    if (typeof code === "string") throw new ApiFailure(code);
    // a bare 404 is how a sign-in route answers while sign-in is off
    throw new ApiFailure(response.status === 404 ? "not_found" : null);
  }
  if (typeof body !== "object" || body === null) throw new ApiFailure(null);
  return body as T;
}

function post(body: unknown = {}): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

/** GET /api/auth/me: the address signed in on this browser, or null. */
export async function whoAmI(): Promise<string | null> {
  const { email } = await call<{ email: unknown }>("/api/auth/me");
  if (email !== null && typeof email !== "string") throw new ApiFailure(null);
  return email;
}

/** POST /api/auth/code: email a sign-in code to `email`. The answer is the same whether it has an account or not. */
export async function askSignInCode(email: string): Promise<void> {
  await call("/api/auth/code", post({ email }));
}

/** What a sign-in did: whether the account is new, and how many of this browser's games joined it. */
export type SignedIn = { created: boolean; joined: number };

/** POST /api/auth/verify: sign in with the code sent to `email`. */
export async function signIn(email: string, code: string): Promise<SignedIn> {
  const answer = await call<{ created: unknown; joined: unknown }>("/api/auth/verify", post({ email, code }));
  if (typeof answer.created !== "boolean" || typeof answer.joined !== "number") throw new ApiFailure(null);
  return { created: answer.created, joined: answer.joined };
}

/** POST /api/auth/sign-out: sign this browser out. */
export async function signOut(): Promise<void> {
  await call("/api/auth/sign-out", post());
}

/** POST /api/auth/sign-out-everywhere: sign every browser of the account out, this one too. */
export async function signOutEverywhere(): Promise<void> {
  await call("/api/auth/sign-out-everywhere", post());
}

/** POST /api/auth/delete-code: email a deletion code to the signed-in account's own address. */
export async function askDeleteCode(): Promise<void> {
  await call("/api/auth/delete-code", post());
}

/** POST /api/auth/delete: delete the signed-in account with its deletion code and DELETE typed. */
export async function deleteAccount(code: string, confirm: string): Promise<void> {
  await call("/api/auth/delete", post({ code, confirm }));
}
