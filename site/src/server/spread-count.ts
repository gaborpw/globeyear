// Which daily results today's spread counts (src/server/spread.ts), and what it stores to know. Server only: the key
// is made with PLAYER_COOKIE_SECRET.
//
// A result is counted when both hold:
// - its guess came from a browser that sent its player cookie back (getOrCreatePlayer found the player: not a new
//   one). A request with no cookie is a new player each time, so without this rule one client could add a result per
//   request. A cookieless guess is still stored and scored for its player as before; it is only left out of the count.
//   Such a browser could never ask for the spread itself, since its next request is another new player.
// - it is one of the first SPREAD_PER_ADDRESS counted results from its client address (clientIp in http.ts, the rate
//   limiter's key: an IPv4 address, or an IPv6 /64) on that daily.
//
// The address itself is never stored. A counted result keeps spreadKey(): an HMAC-SHA256, under the cookie secret, of
// the puzzle id and the address. The cap is counted from it in the database, so a restart of the server changes
// nothing. Because the puzzle is part of the key, the keys of one address on two days do not match, so they cannot be
// used to link a player's days. Rotating the secret starts every address's count again for the day it happens.
import "server-only";
import { createHmac } from "node:crypto";
import { checkSecret } from "./env";

/**
 * The most results one client address may add to the count of one daily: 3. A household, an office or a phone
 * network behind one address still counts a few players, and 3 is the most that keeps one address under
 * MIN_PLAYERS - 1 (4, the results it would need with one other player's to pass MIN_PLAYERS and read that player's
 * score back). So from one address that read-back is not possible; it needs at least two.
 */
export const SPREAD_PER_ADDRESS = 3;

/** The spread key of a result on `puzzleId` from client address `address`: 43 base64url characters. */
export function spreadKey(puzzleId: string, address: string, secret: string): string {
  checkSecret(secret);
  // a label of its own, so the key can never equal a cookie's signature, which is made with the same secret
  return createHmac("sha256", secret).update(`globeyear spread key\n${puzzleId}\n${address}`, "utf8").digest("base64url");
}
