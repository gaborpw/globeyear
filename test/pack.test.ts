// Tests for the release archive: its name, its contents and above all that the same inputs give the same bytes.
// No sources needed: each test packs a tiny fake dist built in a temp dir.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { gunzipSync, gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { archiveName, pack, unpack } from "../src/pack.ts";

const run = promisify(execFile);
let root = "";
let n = 0;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "gy-pack-test-"));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

const FILES: Record<string, string> = {
  "index.json": '{"era":"x"}',
  "maps/a.play.json": '{"play":1}',
  "maps/a.reveal.json": '{"names":[]}',
};

const ERAS: Record<string, string> = {
  "eras/LICENSE.md": "# License\n",
  "eras/CREDITS.md": "Borders before 1880: ...\n",
  "eras/medieval/index.json": '{"era":"medieval","maps":[{"id":"b","startYear":500,"endYear":510},{"id":"b","startYear":600,"endYear":610}]}',
  "eras/medieval/maps/b.play.json": '{"play":2}',
  "eras/medieval/maps/b.reveal.json": '{"names":[]}',
};

/** A fresh fake dist plus licence in their own folder; returns the paths. */
async function fake(files: Record<string, string> = FILES): Promise<{ dist: string; licence: string; dir: string }> {
  const dir = join(root, `case-${n++}`);
  const dist = join(dir, "dist");
  await mkdir(join(dist, "maps"), { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    await mkdir(join(dist, name, ".."), { recursive: true });
    await writeFile(join(dist, name), text);
  }
  const licence = join(dir, "LICENSE");
  await writeFile(licence, "licence text\n");
  return { dist, licence, dir };
}

const sha = async (file: string) => createHash("sha256").update(await readFile(file)).digest("hex");

describe("archiveName", () => {
  it("names the archive after the tag", () => {
    expect(archiveName("v0.1.0")).toBe("globeyear-data-v0.1.0.tgz");
  });
  it.each(["v1", "0.1.0", "v0.1.0; rm -rf x", "v0.1.0\n", "", "v0.1.0-rc1", "v1.2.3.4"])("refuses %j", (tag) => {
    expect(() => archiveName(tag)).toThrow();
  });
});

describe("pack", () => {
  it("leaves dist/snapshots and any other extra folder out of the archive", async () => {
    const plain = await fake();
    const extra = await fake();
    await mkdir(join(extra.dist, "snapshots"), { recursive: true });
    await writeFile(join(extra.dist, "snapshots", "1.play.json"), "{}");
    await writeFile(join(extra.dist, "notes.txt"), "x");
    const a = await pack(plain.dist, plain.licence, join(plain.dir, "x.tgz"));
    const b = await pack(extra.dist, extra.licence, join(extra.dir, "x.tgz"));
    expect(b.entries).toEqual(a.entries);
    expect(b.entries.some((n) => n.startsWith("snapshots"))).toBe(false);
    expect(b.tarSha256).toBe(a.tarSha256);
  });

  it("keeps eras/ with its licence and credit (Cliopatria, CC BY 4.0), and still leaves snapshots out", async () => {
    const { dist, licence, dir } = await fake({ ...FILES, ...ERAS });
    await mkdir(join(dist, "snapshots"), { recursive: true });
    await writeFile(join(dist, "snapshots", "1.play.json"), "{}");
    const r = await pack(dist, licence, join(dir, "e.tgz"), { requireEras: true });
    expect(r.entries).toEqual(["LICENSE", "eras/CREDITS.md", "eras/LICENSE.md", "eras/medieval/index.json", "eras/medieval/maps/b.play.json", "eras/medieval/maps/b.reveal.json", "index.json", "maps/a.play.json", "maps/a.reveal.json"]);
  });

  it("refuses an eras folder without Cliopatria's licence or the credit, and a release without eras when they are required", async () => {
    for (const missing of ["eras/LICENSE.md", "eras/CREDITS.md"]) {
      const files = { ...FILES, ...ERAS };
      delete files[missing];
      const { dist, licence, dir } = await fake(files);
      await expect(pack(dist, licence, join(dir, "x.tgz"))).rejects.toThrow(missing);
    }
    const { dist, licence, dir } = await fake();
    await expect(pack(dist, licence, join(dir, "x.tgz"), { requireEras: true })).rejects.toThrow(/eras/);
  });

  it("refuses a half-built era: an index that names a map without both files, a map file no index names, or an era with no index", async () => {
    const cases: Array<[Record<string, string>, RegExp]> = [
      [{ "eras/medieval/maps/b.reveal.json": "" }, /eras\/medieval\/maps\/b\.reveal\.json/],
      [{ "eras/medieval/maps/b.play.json": "" }, /eras\/medieval\/maps\/b\.play\.json/],
      [{ "eras/medieval/index.json": "" }, /eras\/medieval\/index\.json/],
    ];
    for (const [drop, pattern] of cases) {
      const files = { ...FILES, ...ERAS };
      for (const k of Object.keys(drop)) delete files[k];
      const { dist, licence, dir } = await fake(files);
      await expect(pack(dist, licence, join(dir, "x.tgz"))).rejects.toThrow(pattern);
    }
    const stray = await fake({ ...FILES, ...ERAS, "eras/medieval/maps/zz.play.json": "{}" });
    await expect(pack(stray.dist, stray.licence, join(stray.dir, "x.tgz"))).rejects.toThrow(/zz\.play\.json/);
    const unreadable = await fake({ ...FILES, ...ERAS, "eras/medieval/index.json": "{not json" });
    await expect(pack(unreadable.dist, unreadable.licence, join(unreadable.dir, "x.tgz"))).rejects.toThrow(/eras\/medieval\/index\.json/);
  });

  it("lists the licence and the dist contents at the root, sorted", async () => {
    const { dist, licence, dir } = await fake();
    const out = join(dir, "a.tgz");
    const r = await pack(dist, licence, out);
    expect(r.entries).toEqual(["LICENSE", "index.json", "maps/a.play.json", "maps/a.reveal.json"]);
    expect(r.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(r.sha256).toBe(await sha(out));
    expect(r.bytes).toBe((await stat(out)).size);
    expect(r.bytes).toBeGreaterThan(0);
  });

  it("sets the gzip OS byte to 255 and hashes the tar inside", async () => {
    const { dist, licence, dir } = await fake();
    const out = join(dir, "o.tgz");
    const r = await pack(dist, licence, out);
    const file = await readFile(out);
    expect(file[9]).toBe(255);
    expect(r.tarSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(r.tarSha256).not.toBe(r.sha256);
    expect(r.tarSha256).toBe(createHash("sha256").update(gunzipSync(file)).digest("hex"));
  });

  it("is reproducible: same bytes twice, and after every input's mtime changes", async () => {
    const { dist, licence, dir } = await fake();
    const one = await pack(dist, licence, join(dir, "1.tgz"));
    const two = await pack(dist, licence, join(dir, "2.tgz"));
    const later = new Date("2031-05-06T07:08:09Z");
    for (const f of [licence, join(dist, "index.json"), join(dist, "maps/a.play.json"), join(dist, "maps/a.reveal.json")]) {
      await utimes(f, later, later);
    }
    const three = await pack(dist, licence, join(dir, "3.tgz"));
    expect(two.sha256).toBe(one.sha256);
    expect(three.sha256).toBe(one.sha256);
    expect(two.tarSha256).toBe(one.tarSha256);
    expect(three.tarSha256).toBe(one.tarSha256);
    expect(await readFile(join(dir, "3.tgz"))).toEqual(await readFile(join(dir, "1.tgz")));
  });

  it("is reproducible across different copies of the same content", async () => {
    const a = await fake();
    const b = await fake();
    const ra = await pack(a.dist, a.licence, join(a.dir, "x.tgz"));
    const rb = await pack(b.dist, b.licence, join(b.dir, "x.tgz"));
    expect(rb.sha256).toBe(ra.sha256);
  });

  it("changes the hash when one byte of one file changes", async () => {
    const a = await fake();
    const b = await fake({ ...FILES, "maps/a.play.json": '{"play":2}' });
    const ra = await pack(a.dist, a.licence, join(a.dir, "x.tgz"));
    const rb = await pack(b.dist, b.licence, join(b.dir, "x.tgz"));
    expect(rb.sha256).not.toBe(ra.sha256);
    expect(rb.tarSha256).not.toBe(ra.tarSha256);
  });

  it("unpacks with the system tar to the same bytes, with fixed owner and time", async () => {
    const { dist, licence, dir } = await fake();
    const out = join(dir, "u.tgz");
    await pack(dist, licence, out);
    expect((await readFile(out))[9]).toBe(255);
    const listing = (await run("tar", ["-tzf", out])).stdout.trim().split("\n");
    expect(listing).toEqual(["LICENSE", "index.json", "maps/a.play.json", "maps/a.reveal.json"]);
    const into = join(dir, "unpacked");
    await mkdir(into);
    await run("tar", ["-xzf", out, "-C", into]);
    for (const [name, text] of Object.entries(FILES)) expect(await readFile(join(into, name), "utf8")).toBe(text);
    expect(await readFile(join(into, "LICENSE"), "utf8")).toBe("licence text\n");
    const mtime = (await stat(join(into, "index.json"))).mtime;
    expect(mtime.toISOString()).toBe("2020-01-01T00:00:00.000Z");
  });

  it("throws when index.json is missing", async () => {
    const { dist, licence, dir } = await fake();
    await rm(join(dist, "index.json"));
    await expect(pack(dist, licence, join(dir, "x.tgz"))).rejects.toThrow(/index\.json/);
  });

  it("throws when maps is empty", async () => {
    const { dist, licence, dir } = await fake({ "index.json": "{}" });
    await expect(pack(dist, licence, join(dir, "x.tgz"))).rejects.toThrow(/maps/);
  });

  it("throws when the licence file is missing", async () => {
    const { dist, licence, dir } = await fake();
    await rm(licence);
    await expect(pack(dist, licence, join(dir, "x.tgz"))).rejects.toThrow(/licence/i);
  });

  it("refuses a dist that already holds a LICENSE", async () => {
    const { dist, licence, dir } = await fake({ ...FILES, LICENSE: "other" });
    await expect(pack(dist, licence, join(dir, "x.tgz"))).rejects.toThrow(/own LICENSE/);
  });

  it("refuses a path longer than the format can store", async () => {
    const long = "maps/" + "a".repeat(100) + ".json";
    const { dist, licence, dir } = await fake({ ...FILES, [long]: "{}" });
    await expect(pack(dist, licence, join(dir, "x.tgz"))).rejects.toThrow(/path not storable/);
  });

  it("refuses a non-ASCII file name", async () => {
    const { dist, licence, dir } = await fake({ ...FILES, "maps/caf\u00e9.json": "{}" });
    await expect(pack(dist, licence, join(dir, "x.tgz"))).rejects.toThrow(/path not storable/);
  });
});

describe("unpack", () => {
  it("reads back every file pack wrote, by path", async () => {
    const { dist, licence, dir } = await fake({ ...FILES, ...ERAS });
    const out = join(dir, "x.tgz");
    const { entries } = await pack(dist, licence, out);
    const files = unpack(await readFile(out));
    expect([...files.keys()]).toEqual(entries);
    expect(files.get("eras/medieval/index.json")!.toString("utf8")).toBe(ERAS["eras/medieval/index.json"]);
    expect(files.get("LICENSE")!.toString("utf8")).toBe("licence text\n");
  });

  it("refuses what is not a gzip'd tar, and a damaged header", async () => {
    expect(() => unpack(Buffer.from("not an archive"))).toThrow(/archive/);
    const { dist, licence, dir } = await fake();
    const out = join(dir, "x.tgz");
    await pack(dist, licence, out);
    const tar = gunzipSync(await readFile(out));
    tar[0] ^= 1; // the first header's name, which its checksum no longer matches
    expect(() => unpack(gzipSync(tar))).toThrow(/damaged/);
  });
});
