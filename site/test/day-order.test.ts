// Each player's own order of a five-map day (src/server/day-order.ts): the same for the same era, day, player and
// secret, always a permutation of the day's rounds 1 to 5, and spread evenly over the 120 orders across many players.
import { describe, expect, test } from "vitest";
import { dayOrder } from "../src/server/day-order";
import { seeded } from "./seeded";

// Test secrets, made up for these tests: 40 characters each.
const SECRET = "test-secret-for-the-day-order-tests!!!!!";
const OTHER = "another-test-secret-for-day-order-tests!";

/** `count` player ids, as Postgres writes a uuid, drawn from a seeded generator so the test is repeatable. */
function playerIds(count: number, seed = 7): string[] {
  const rng = seeded(seed);
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(rng() * 16).toString(16)).join("");
  return Array.from({ length: count }, () => `${hex(8)}-${hex(4)}-4${hex(3)}-8${hex(3)}-${hex(12)}`);
}

describe("dayOrder", () => {
  test("is the same every time for the same era, day, player and secret", () => {
    const [me] = playerIds(1);
    const first = dayOrder("modern", 12, me, SECRET);
    for (let i = 0; i < 5; i++) expect(dayOrder("modern", 12, me, SECRET)).toEqual(first);
  });

  test("is always a permutation of the day's rounds 1 to 5", () => {
    for (const id of playerIds(2000)) {
      const order = dayOrder("medieval", 40, id, SECRET);
      expect([...order].sort()).toEqual([1, 2, 3, 4, 5]);
    }
  });

  test("changes with the player, the day, the era and the secret", () => {
    const ids = playerIds(200);
    const orders = (f: (id: string) => number[]) => ids.map((id) => f(id).join(""));
    const base = orders((id) => dayOrder("modern", 12, id, SECRET));
    // 200 players over 120 orders: about 97 different ones are expected, not one for all
    expect(new Set(base).size).toBeGreaterThan(80);
    for (const other of [
      orders((id) => dayOrder("modern", 13, id, SECRET)),
      orders((id) => dayOrder("classical-ancient", 12, id, SECRET)),
      orders((id) => dayOrder("modern", 12, id, OTHER)),
    ]) {
      // the same player's order moves; about 1 in 120 stays by chance
      const same = base.filter((o, i) => o === other[i]).length;
      expect(same).toBeLessThan(10);
    }
  });

  test("spreads evenly: each of the 120 orders, and each round at each place, about as often as another", () => {
    const ids = playerIds(24_000, 11);
    const byOrder = new Map<string, number>();
    const byPlace = Array.from({ length: 5 }, () => Array<number>(6).fill(0));
    for (const id of ids) {
      const order = dayOrder("modern", 3, id, SECRET);
      byOrder.set(order.join(""), (byOrder.get(order.join("")) ?? 0) + 1);
      order.forEach((round, place) => byPlace[place][round]++);
    }
    expect(byOrder.size).toBe(120);
    // Pearson's chi-squared over the 120 orders, 200 expected each: 119 degrees of freedom, whose 0.1% critical value is
    // about 166. The ids are seeded, so the test gives the same answer every run.
    const expected = ids.length / 120;
    const chi = [...byOrder.values()].reduce((s, n) => s + (n - expected) ** 2 / expected, 0);
    expect(chi).toBeLessThan(166);
    // each round at each of the five places: 4,800 expected, within 5%
    for (const place of byPlace) for (const round of [1, 2, 3, 4, 5]) expect(Math.abs(place[round] - ids.length / 5)).toBeLessThan(240);
  });

  test("the All eras daily's order (\"all\") is a permutation of its own, not the player's order of any era's day", () => {
    let same = 0;
    for (const me of playerIds(200)) {
      const all = dayOrder("all", 10, me, SECRET);
      expect([...all].sort()).toEqual([1, 2, 3, 4, 5]);
      expect(dayOrder("all", 10, me, SECRET)).toEqual(all);
      if (all.join() === dayOrder("modern", 10, me, SECRET).join()) same += 1;
    }
    // a different key gives a different order but by chance (1 in 120): of 200 players, a handful at most
    expect(same).toBeLessThan(10);
  });

  test("refuses a short secret and a day that is not a whole number from 1", () => {
    const [me] = playerIds(1);
    expect(() => dayOrder("modern", 1, me, "short")).toThrow("PLAYER_COOKIE_SECRET is under 32 characters");
    expect(() => dayOrder("modern", 0, me, SECRET)).toThrow("day must be a whole number from 1");
    expect(() => dayOrder("modern", 1.5, me, SECRET)).toThrow("day must be a whole number from 1");
  });
});
