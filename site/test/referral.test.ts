// A shared link's source tag (src/lib/referral.ts): which `ref` values count, and the address the page is left with
// once `ref` is taken out. The count itself is tested against Postgres in test/db/referral.db.test.ts, and the page's
// part in a real browser in e2e/referral.spec.ts.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { REF_TAG, refTagOf, withoutRef } from "../src/lib/referral";

const query = (search: string) => new URLSearchParams(search);
const page = (path: string) => new URL(path, "https://globeyear.com");

describe("refTagOf", () => {
  test("takes a short tag of lower-case letters, digits and hyphens", () => {
    for (const tag of ["hn", "a", "reddit-geography", "x2", "2026", "-", "abcdefghijklmnopqrstuvwx"]) {
      expect(refTagOf(query(`ref=${tag}`)), tag).toBe(tag);
    }
    expect(refTagOf(query("era=medieval&ref=hn&x=1"))).toBe("hn");
  });

  test("ignores anything else: capitals, other characters, too long, empty, missing, or given twice", () => {
    for (const search of [
      "",
      "x=hn",
      "ref",
      "ref=",
      "ref=HN",
      "ref=Hn",
      "ref=hn!",
      "ref=hn_news",
      "ref=hn.news",
      "ref=hn%20",
      "ref=%20hn",
      "ref=h%C3%A9",
      "ref=abcdefghijklmnopqrstuvwxy",
      "ref=hn&ref=hn",
      "ref=hn&ref=reddit",
      "REF=hn",
    ]) {
      expect(refTagOf(query(search)), search).toBeNull();
    }
  });
});

describe("withoutRef", () => {
  test("takes every ref out and keeps the path, the other keys in order, and the fragment", () => {
    expect(withoutRef(page("/?ref=hn"))).toBe("/");
    expect(withoutRef(page("/era/modern?ref=hn"))).toBe("/era/modern");
    expect(withoutRef(page("/credits?a=1&ref=hn&b=2#top"))).toBe("/credits?a=1&b=2#top");
    expect(withoutRef(page("/?ref=hn&ref=reddit"))).toBe("/");
    expect(withoutRef(page("/?ref=NOT%20A%20TAG"))).toBe("/");
    expect(withoutRef(page("/?ref"))).toBe("/");
  });

  test("is null when the address has no ref, so the page leaves it alone", () => {
    expect(withoutRef(page("/"))).toBeNull();
    expect(withoutRef(page("/era/modern?era=x#ref=hn"))).toBeNull();
    expect(withoutRef(page("/?REF=hn&reference=1"))).toBeNull();
  });
});

describe("REF_TAG", () => {
  test("is the rule the database checks, in the schema and its migration", () => {
    const rule = `'${REF_TAG.source}'`;
    expect(readFileSync(new URL("../src/server/db/schema.ts", import.meta.url), "utf8")).toContain(`\${t.tag} ~ ${rule}`);
    expect(readFileSync(new URL("../drizzle/0011_referral-count.sql", import.meta.url), "utf8")).toContain(
      `CHECK ("referral_count"."tag" ~ ${rule})`,
    );
  });
});
