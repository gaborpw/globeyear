// Deleting an account (docs/sign-in-design.md, section 9). Server only. The proof (a fresh deletion code, and DELETE
// typed) is checked by the route before this is called (src/server/auth-api.ts, deleteAccountPost); this only deletes.
//
// One transaction, with the account's row locked first, so two deletions, or a deletion and a sign-in to the same
// address, take turns. It deletes:
// - the account's sessions, so every browser it was signed in on is signed out;
// - any code still waiting for its address, its address's sign-in limit counters and its own deletion-code counters
//   (they are keyed by an HMAC of the address or the account id, src/server/login-code.ts, so they are found by
//   working the key out again);
// - the account itself, then its player, and with the player every one of its results and its random sets (cascades).
//   Its random puzzles stay, with no owner (migration 0003), and so do other players' results on them. The spread
//   counts are worked out from the results, so they drop by the deleted ones.
//
// A guess still being stored for the account holds its session's row (whileSignedIn, src/server/session.ts), so the
// deletion waits for it, and then deletes it with the rest. Nothing here logs.
import "server-only";
import { eq, inArray } from "drizzle-orm";
import { db as defaultDb } from "./db/client";
import type { Db } from "./db/client";
import { account, authLimit, loginCode, player, session } from "./db/schema";
import { checkSecret } from "./env";
import { DELETE_COUNTED, SIGN_IN_COUNTED, limitKey } from "./login-code";

/** What deleteAccount works with; the database defaults to the real one. */
export type DeleteDeps = { db?: Db; secret: string };


/**
 * Deletes the account `accountId` and everything of it (see the top of this file), in one transaction. Returns the
 * address it had, for the confirmation email, or null when there was no such account (already deleted).
 */
export async function deleteAccount(accountId: string, deps: DeleteDeps): Promise<{ email: string } | null> {
  const secret = checkSecret(deps.secret);
  const database = deps.db ?? defaultDb();
  return database.transaction(async (tx) => {
    const [found] = await tx
      .select({ id: account.id, email: account.email, playerId: account.playerId })
      .from(account)
      .where(eq(account.id, accountId))
      .for("update")
      .limit(1);
    if (!found) return null;

    await tx.delete(session).where(eq(session.accountId, found.id));
    await tx.delete(loginCode).where(eq(loginCode.email, found.email));
    const keys = [
      ...SIGN_IN_COUNTED.map((kind) => limitKey(kind, found.email, secret)),
      ...DELETE_COUNTED.map((kind) => limitKey(kind, found.id, secret)),
    ];
    await tx.delete(authLimit).where(inArray(authLimit.key, keys));
    // The account first: its player cannot be deleted while an account names it (ON DELETE restrict).
    await tx.delete(account).where(eq(account.id, found.id));
    await tx.delete(player).where(eq(player.id, found.playerId));
    return { email: found.email };
  });
}
