// Tests for the alias table: which map ids of earlier releases the build no longer draws at their years, and which map it draws there now.
// The site resolves a stored day or puzzle through this table (site/src/server/catalogue.ts, spanFor), so a release that renames a map
// never breaks a day already scheduled. No sources needed, except the last block, which reads the committed record against the real data.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { aliasesFor, emptyReleased, formatReleased, parseReleased, recordRelease, resolve } from "../src/aliases.ts";
import type { Released, Span } from "../src/aliases.ts";

const id = (n: number) => `m${n.toString(16).padStart(12, "0")}`;
const [A, B, C, D, E] = [1, 2, 3, 4, 5].map(id);
const span = (i: string, startYear: number, endYear: number): Span => ({ id: i, startYear, endYear });
const released = (modern: Record<string, Array<[number, number]>>, releases = ["v0.1.0"]): Released => ({ ...emptyReleased(), releases, eras: { ...emptyReleased().eras, modern } });

describe("aliasesFor", () => {
  test("an id renamed over the same span aliases to the new id, for exactly that span", () => {
    expect(aliasesFor({ [A]: [[1945, 1945]], [B]: [[1946, 1950]] }, [span(C, 1945, 1945), span(B, 1946, 1950)])).toEqual([{ id: A, startYear: 1945, endYear: 1945, to: C }]);
  });

  test("an id the build still draws at its years has no alias", () => {
    expect(aliasesFor({ [A]: [[1945, 1950]] }, [span(A, 1945, 1950)])).toEqual([]);
  });

  test("a span split in two aliases each part to the map now drawn there", () => {
    expect(aliasesFor({ [A]: [[1945, 1950]] }, [span(B, 1945, 1947), span(C, 1948, 1950)])).toEqual([
      { id: A, startYear: 1945, endYear: 1947, to: B },
      { id: A, startYear: 1948, endYear: 1950, to: C },
    ]);
  });

  test("an id still drawn at some of its years aliases only the others", () => {
    expect(aliasesFor({ [A]: [[1945, 1950]] }, [span(A, 1945, 1947), span(B, 1948, 1950)])).toEqual([{ id: A, startYear: 1948, endYear: 1950, to: B }]);
  });

  test("a map that returns keeps one alias per span, and a map between them its own", () => {
    const now = [span(B, 1945, 1946), span(C, 1947, 1948), span(B, 1949, 1950)];
    expect(aliasesFor({ [A]: [[1945, 1950]] }, now)).toEqual([
      { id: A, startYear: 1945, endYear: 1946, to: B },
      { id: A, startYear: 1947, endYear: 1948, to: C },
      { id: A, startYear: 1949, endYear: 1950, to: B },
    ]);
  });

  test("a run never crosses from one span to the next, even of the same id, so each alias lies inside one span", () => {
    expect(aliasesFor({ [A]: [[1945, 1950]] }, [span(B, 1945, 1947), span(B, 1948, 1950)])).toEqual([
      { id: A, startYear: 1945, endYear: 1947, to: B },
      { id: A, startYear: 1948, endYear: 1950, to: B },
    ]);
  });

  test("years the build no longer covers get no alias: a puzzle there stays retired", () => {
    expect(aliasesFor({ [A]: [[1940, 1946]] }, [span(B, 1945, 1950)])).toEqual([{ id: A, startYear: 1945, endYear: 1946, to: B }]);
    expect(aliasesFor({ [A]: [[1900, 1910]] }, [span(B, 1945, 1950)])).toEqual([]);
  });

  test("a chain of renames resolves to the newest map: every recorded id points at what is drawn now", () => {
    // A was released first, B renamed it in the next release, C renames it again now.
    const history = { [A]: [[1945, 1950]] as Array<[number, number]>, [B]: [[1945, 1950]] as Array<[number, number]> };
    const aliases = aliasesFor(history, [span(C, 1945, 1950)]);
    expect(aliases).toEqual([
      { id: A, startYear: 1945, endYear: 1950, to: C },
      { id: B, startYear: 1945, endYear: 1950, to: C },
    ]);
    const now = [span(C, 1945, 1950)];
    expect(resolve(now, aliases, A, 1947)).toBe(C);
    expect(resolve(now, aliases, B, 1947)).toBe(C);
    expect(resolve(now, aliases, C, 1947)).toBe(C);
  });

  test("a range across 1 BC and AD 1 is one run: there is no year 0", () => {
    expect(aliasesFor({ [A]: [[-5, 5]] }, [span(B, -10, 10)])).toEqual([{ id: A, startYear: -5, endYear: 5, to: B }]);
    expect(aliasesFor({ [A]: [[-5, 5]] }, [span(B, -10, -1), span(C, 1, 10)])).toEqual([
      { id: A, startYear: -5, endYear: -1, to: B },
      { id: A, startYear: 1, endYear: 5, to: C },
    ]);
  });

  test("the result is sorted by id, then year, whatever order the record and spans come in", () => {
    const now = [span(E, 1948, 1950), span(D, 1945, 1947)];
    const one = aliasesFor({ [B]: [[1948, 1950]], [A]: [[1945, 1950]] }, now);
    const two = aliasesFor({ [A]: [[1945, 1950]], [B]: [[1948, 1950]] }, [...now].reverse());
    expect(one).toEqual(two);
    expect(one).toEqual([
      { id: A, startYear: 1945, endYear: 1947, to: D },
      { id: A, startYear: 1948, endYear: 1950, to: E },
      { id: B, startYear: 1948, endYear: 1950, to: E },
    ]);
  });
});

describe("resolve", () => {
  const now = [span(B, 1945, 1950)];
  const aliases = [{ id: A, startYear: 1945, endYear: 1947, to: B }];
  test("an id drawn at the year is itself; an alias leads to the map drawn now; anything else is undefined", () => {
    expect(resolve(now, aliases, B, 1946)).toBe(B);
    expect(resolve(now, aliases, A, 1946)).toBe(B);
    expect(resolve(now, aliases, A, 1948)).toBeUndefined();
    expect(resolve(now, aliases, C, 1946)).toBeUndefined();
  });
});

describe("recordRelease", () => {
  test("adds a release's ids per era, merging the years of an id that comes back or grows", () => {
    let r = recordRelease(emptyReleased(), "v0.1.0", { modern: [span(A, 1945, 1946), span(B, 1947, 1947), span(A, 1948, 1950)] });
    expect(r.releases).toEqual(["v0.1.0"]);
    expect(r.eras.modern).toEqual({ [A]: [[1945, 1946], [1948, 1950]], [B]: [[1947, 1947]] });
    r = recordRelease(r, "v0.2.0", { modern: [span(A, 1945, 1951)], medieval: [span(C, 500, 600)] });
    expect(r.releases).toEqual(["v0.1.0", "v0.2.0"]);
    expect(r.eras.modern).toEqual({ [A]: [[1945, 1951]], [B]: [[1947, 1947]] });
    expect(r.eras.medieval).toEqual({ [C]: [[500, 600]] });
  });

  test("merges across 1 BC and AD 1, keeps the releases in version order, and recording a release twice changes nothing", () => {
    let r = recordRelease(emptyReleased(), "v0.10.0", { "classical-ancient": [span(A, -10, -1)] });
    r = recordRelease(r, "v0.9.0", { "classical-ancient": [span(A, 1, 5)] });
    expect(r.releases).toEqual(["v0.9.0", "v0.10.0"]);
    expect(r.eras["classical-ancient"]).toEqual({ [A]: [[-10, 5]] });
    expect(recordRelease(r, "v0.9.0", { "classical-ancient": [span(A, 1, 5)] })).toEqual(r);
  });

  test("refuses a tag that is not vN.N.N, a bad id and a span that runs backwards", () => {
    expect(() => recordRelease(emptyReleased(), "latest", {})).toThrow(/v1\.2\.3/);
    expect(() => recordRelease(emptyReleased(), "v1.0.0", { modern: [span("x", 1945, 1945)] })).toThrow(/map id/);
    expect(() => recordRelease(emptyReleased(), "v1.0.0", { modern: [span(A, 1950, 1945)] })).toThrow(/after/);
  });
});

describe("the record file", () => {
  test("formats one id to a line, sorted, and reads back to the same record", () => {
    const r = recordRelease(released({}), "v0.2.0", { modern: [span(B, 1946, 1950), span(A, 1945, 1945)] });
    const text = formatReleased(r);
    expect(text.split("\n").filter(l => l.includes('"m0'))).toEqual([`      "${A}": [[1945, 1945]],`, `      "${B}": [[1946, 1950]]`]);
    expect(parseReleased(JSON.parse(text))).toEqual(r);
    expect(formatReleased(parseReleased(JSON.parse(text)))).toBe(text);
  });

  test("refuses a file that is not a record", () => {
    expect(() => parseReleased({ releases: [], eras: {} })).toThrow(/released-ids/);
    expect(() => parseReleased({ ...emptyReleased(), releases: ["latest"] })).toThrow(/released-ids/);
    expect(() => parseReleased(released({ x: [[1945, 1945]] }))).toThrow(/released-ids/);
    expect(() => parseReleased(released({ [A]: [[1945, 0]] }))).toThrow(/released-ids/);
  });

  test("data/released-ids.json is a record in its own format, holding every published release in order, with the spans of v0.2.0", () => {
    const text = readFileSync(new URL("../data/released-ids.json", import.meta.url), "utf8");
    const r = parseReleased(JSON.parse(text));
    expect(formatReleased(r)).toBe(text);
    // each release is added after it is published (scripts/record-release.ts), so the list only grows: it starts with
    // the first two and holds v0.3.0, v0.4.0 and v0.5.0 from their records on
    expect(r.releases.slice(0, 5)).toEqual(["v0.1.0", "v0.2.0", "v0.3.0", "v0.4.0", "v0.5.0"]);
    const v020 = JSON.parse(readFileSync(new URL("./fixtures/v0.2.0-spans.json", import.meta.url), "utf8")) as { eras: Record<keyof Released["eras"], Span[]> };
    // v0.2.0's four eras and their span counts, so an empty or cut fixture cannot pass by checking nothing
    expect(Object.fromEntries(Object.entries(v020.eras).map(([era, spans]) => [era, spans.length]))).toEqual({ modern: 46, "classical-ancient": 151, medieval: 151, "early-modern": 116 });
    for (const [era, spans] of Object.entries(v020.eras) as Array<[keyof Released["eras"], Span[]]>) {
      for (const s of spans) expect(r.eras[era][s.id].some(([from, to]) => from <= s.startYear && s.endYear <= to), `${era} ${s.id}`).toBe(true);
    }
  });
});
