// Each player's own order of a five-map day (docs/five-map-daily.md, "Order per player"): everyone plays the same five
// maps of a day of an era (the shared day_round rows, rounds 1 to 5), each in an order of their own, so two friends'
// "map 3" are not the same map (Peter, 5 December 2026: "Shuffle per player"). Server only: the order is keyed with a
// key derived from PLAYER_COOKIE_SECRET.
//
// The order is a permutation of 1 to 5 drawn from HMAC-SHA256(key, era, day, player id), where the key is itself
// HMAC-SHA256(PLAYER_COOKIE_SECRET, "globeyear day-order key"): a key of its own, so nothing made here can equal a
// cookie's signature or a spread key, which use the same secret. So a player's order is the same all day, a reload never
// shuffles it again, and nothing is stored. Rotating the secret shuffles the days being played; their played rounds stay
// played (rounds.ts reads what is stored first).
//
// The order is not a secret worth much (a player learns their own as they play), but it is not guessable for someone
// else without the secret, so knowing the day's common order never tells a player another's next map.
import "server-only";
import { createHmac } from "node:crypto";
import type { Era } from "../game/eras";
import { checkSecret } from "./env";

/** The rounds of a five-map day (DAY_MAPS in day-schedule.ts), kept here so this module stays free of the schedule's. */
const MAPS = 5;

/** n! for n from 0 to MAPS. */
const FACTORIAL = [1, 1, 2, 6, 24, 120];

/** The key the orders are made with, from the cookie secret: its own label, so it is no other use's key. */
function orderKey(secret: string): Buffer {
  return createHmac("sha256", checkSecret(secret)).update("globeyear day-order key", "utf8").digest();
}

/**
 * The player's order of day `day` of `era`'s five-map daily: the day's round numbers (1 to 5, the common order) in the
 * order this player plays them. [3, 1, 5, 2, 4] means their map 1 is the day's round 3, their map 2 round 1, and so on.
 * `era` is "all" for the All eras daily (docs/all-eras-daily.md), so its order is not the player's order of any era's
 * day of the same number.
 *
 * The first 8 bytes of the HMAC, as a whole number, taken modulo 120 pick one of the 120 orders (as a Lehmer code). The
 * bias of the modulo is under one part in 10^17, so each order is as likely as another.
 */
export function dayOrder(era: Era | "all", day: number, playerId: string, secret: string): number[] {
  if (!Number.isSafeInteger(day) || day < 1) throw new Error("day must be a whole number from 1");
  const digest = createHmac("sha256", orderKey(secret)).update(`${era}\n${day}\n${playerId}`, "utf8").digest();
  let code = Number(digest.readBigUInt64BE(0) % BigInt(FACTORIAL[MAPS]));
  const pool = Array.from({ length: MAPS }, (_, i) => i + 1);
  const order: number[] = [];
  for (let left = MAPS; left > 0; left--) {
    const f = FACTORIAL[left - 1];
    order.push(pool.splice(Math.floor(code / f), 1)[0]);
    code %= f;
  }
  return order;
}
