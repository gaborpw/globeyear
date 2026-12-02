// `npm run data` (scripts/sync-data.ts) on temporary folders: the local way copies from a dist/ folder, the release
// way unpacks an archive built here, the way src/pack.ts at the repository root builds the real one.
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, test, vi } from "vitest";
import { downloadRelease, sync } from "../scripts/sync-data";

const FIXTURE = fileURLToPath(new URL("./fixtures/data", import.meta.url));
const MISSING_BUILD = "run `npm run build` at the repository root first";
const FIXTURE_FILES = [
  "index.json",
  "maps/m0f3a5c7e9b1d.play.json",
  "maps/m0f3a5c7e9b1d.reveal.json",
  "maps/m6d2b8e4a1c3f.play.json",
  "maps/m6d2b8e4a1c3f.reveal.json",
  "maps/mc19e7f05a2b8.play.json",
  "maps/mc19e7f05a2b8.reveal.json",
];

const temps: string[] = [];
afterEach(async () => {
  await Promise.all(temps.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

/** A fresh folder standing for the repository: `dist/` beside `site/`, and the target `site/data`. */
async function workspace() {
  const root = await mkdtemp(join(tmpdir(), "globeyear-sync-"));
  temps.push(root);
  await mkdir(join(root, "site"));
  return { root, site: join(root, "site"), distDir: join(root, "dist"), target: join(root, "site", "data") };
}

/** Every file under `dir`, as sorted relative paths. */
async function filesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name).slice(dir.length + 1))
    .sort();
}

async function sameBytes(a: string, b: string) {
  expect((await readFile(a)).equals(await readFile(b))).toBe(true);
}

const local = (w: { distDir: string; target: string }) => sync({}, { distDir: w.distDir, target: w.target });

describe("the local way", () => {
  test("copies index.json and the map files, and nothing else", async () => {
    const w = await workspace();
    await cp(FIXTURE, w.distDir, { recursive: true });
    await mkdir(join(w.distDir, "snapshots"));
    await writeFile(join(w.distDir, "snapshots", "-100.play.json"), "{}");
    await writeFile(join(w.distDir, "snapshots", "index.json"), "{}");
    await writeFile(join(w.distDir, "LICENSE"), "licence");
    await writeFile(join(w.distDir, "stray.json"), "{}");
    await writeFile(join(w.distDir, "maps", "notes.txt"), "stray");
    // Upper case, and not a fixture id in another case (macOS disks often ignore case, so that would overwrite one).
    await writeFile(join(w.distDir, "maps", "M0123456789AB.play.json"), "{}");
    await writeFile(join(w.distDir, "maps", "m0f3a5c7e9b1d.play.json.bak"), "{}");
    await writeFile(join(w.distDir, "maps", "m0123456789ab.names.json"), "{}");
    await mkdir(join(w.distDir, "maps", "m00000000000b.play.json")); // a folder with a map file's name
    await symlink(join(w.distDir, "index.json"), join(w.distDir, "maps", "m00000000000a.play.json"));

    const summary = await local(w);

    expect(await filesUnder(w.target)).toEqual(FIXTURE_FILES);
    for (const f of FIXTURE_FILES) await sameBytes(join(w.target, f), join(FIXTURE, f));
    expect(summary).toMatchObject({ maps: 3, files: 7 });
    expect(await readdir(w.site)).toEqual(["data"]); // no temporary folder left beside it
  });

  test("replaces the target as a whole, so stale map files do not survive", async () => {
    const w = await workspace();
    await cp(FIXTURE, w.distDir, { recursive: true });
    await mkdir(join(w.target, "maps"), { recursive: true });
    await writeFile(join(w.target, "maps", "maaaaaaaaaaaa.play.json"), "stale");
    await writeFile(join(w.target, "maps", "m0f3a5c7e9b1d.play.json"), "stale");
    await writeFile(join(w.target, "index.json"), "stale");
    await writeFile(join(w.target, "leftover.txt"), "stale");

    await local(w);

    expect(await filesUnder(w.target)).toEqual(FIXTURE_FILES);
    await sameBytes(join(w.target, "maps", "m0f3a5c7e9b1d.play.json"), join(FIXTURE, "maps", "m0f3a5c7e9b1d.play.json"));
    expect(await readdir(w.site)).toEqual(["data"]);
  });

  test("stops with the exact message when dist/index.json is missing, and leaves the target alone", async () => {
    const w = await workspace();
    await mkdir(join(w.distDir, "maps"), { recursive: true });
    await mkdir(w.target);
    await writeFile(join(w.target, "index.json"), "earlier");

    await expect(local(w)).rejects.toThrow(new Error(MISSING_BUILD));
    expect(await readFile(join(w.target, "index.json"), "utf8")).toBe("earlier");
    expect(await readdir(w.site)).toEqual(["data"]);
  });

  test("stops when there is no dist/ at all", async () => {
    const w = await workspace();
    await expect(local(w)).rejects.toThrow(new Error(MISSING_BUILD));
    expect(await readdir(w.site)).toEqual([]);
  });

  test("fails loudly when a map in the index lacks one of its files, and leaves the target alone", async () => {
    const w = await workspace();
    await cp(FIXTURE, w.distDir, { recursive: true });
    await rm(join(w.distDir, "maps", "m6d2b8e4a1c3f.reveal.json"));
    await mkdir(w.target);
    await writeFile(join(w.target, "index.json"), "earlier");

    await expect(local(w)).rejects.toThrow(/m6d2b8e4a1c3f\.reveal\.json/);
    expect(await readFile(join(w.target, "index.json"), "utf8")).toBe("earlier");
    expect(await readdir(w.site)).toEqual(["data"]);
  });

  test("fails when the index is not valid", async () => {
    const w = await workspace();
    await cp(FIXTURE, w.distDir, { recursive: true });
    await writeFile(join(w.distDir, "index.json"), JSON.stringify({ era: "modern", firstYear: 1945, lastYear: 1960, maps: [] }));
    await expect(local(w)).rejects.toThrow(/maps/);
    expect(await readdir(w.site)).toEqual([]);
  });
});

// A ustar writer like src/pack.ts at the repository root, with the entry type and link name open, so bad archives can be built.
function tarEntry(name: string, body: Buffer | string, type = "0", link = ""): Buffer {
  const data = Buffer.from(body);
  const h = Buffer.alloc(512);
  h.write(name, 0, "utf8");
  const octal = (n: number, width: number) => n.toString(8).padStart(width - 1, "0") + "\0";
  h.write(octal(0o644, 8), 100, "latin1");
  h.write(octal(0, 8), 108, "latin1");
  h.write(octal(0, 8), 116, "latin1");
  h.write(octal(data.length, 12), 124, "latin1");
  h.write(octal(1577836800, 12), 136, "latin1");
  h.write("        ", 148, "latin1");
  h.write(type, 156, "latin1");
  h.write(link, 157, "utf8");
  h.write("ustar\0" + "00", 257, "latin1");
  let sum = 0;
  for (const byte of h) sum += byte;
  h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, "latin1");
  return Buffer.concat([h, data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
}
const tgz = (entries: Buffer[]) => gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]));
const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

async function fixtureEntries(): Promise<Buffer[]> {
  return Promise.all(FIXTURE_FILES.map(async (f) => tarEntry(f, await readFile(join(FIXTURE, f)))));
}

/** Runs the release way with a fake download that hands back `archive` and records what it was asked for. */
async function release(w: { distDir: string; target: string }, archive: Buffer, env: Record<string, string> = {}) {
  const download = vi.fn(async () => archive);
  const run = sync({ DATA_RELEASE: "v0.1.0", DATA_SHA256: sha256(archive), ...env }, { distDir: w.distDir, target: w.target }, download);
  return { run, download };
}

describe("the release way", () => {
  test("unpacks only index.json and the map files", async () => {
    const w = await workspace();
    const archive = tgz([
      tarEntry("LICENSE", "licence"),
      ...(await fixtureEntries()),
      tarEntry("maps/notes.txt", "stray"),
      tarEntry("snapshots/-100.play.json", "{}"),
      tarEntry("other.json", "{}"),
    ]);
    const { run, download } = await release(w, archive, { DATA_RELEASE_TOKEN: "test-token-value" });
    const summary = await run;

    expect(download).toHaveBeenCalledExactlyOnceWith("v0.1.0", "test-token-value");
    expect(await filesUnder(w.target)).toEqual(FIXTURE_FILES);
    for (const f of FIXTURE_FILES) await sameBytes(join(w.target, f), join(FIXTURE, f));
    expect(summary).toMatchObject({ maps: 3, files: 7 });
    expect(await readdir(w.site)).toEqual(["data"]);
  });

  test("a checksum mismatch stops before unpacking and names both values", async () => {
    const w = await workspace();
    const archive = tgz(await fixtureEntries());
    const wrong = "0".repeat(64);
    const { run } = await release(w, archive, { DATA_SHA256: wrong, DATA_RELEASE_TOKEN: "test-token-value" });

    const error: Error = await run.then(() => new Error("no error"), (e: Error) => e);
    expect(error.message).toContain(wrong);
    expect(error.message).toContain(sha256(archive));
    expect(error.message).not.toContain("test-token-value");
    expect(await readdir(w.site)).toEqual([]);
  });

  const hostile: Array<[string, (outside: string) => Buffer]> = [
    ["a ../ entry", () => tarEntry("../evil", "x")],
    ["a .. segment inside the path", () => tarEntry("maps/../../evil", "x")],
    ["an absolute path", (outside) => tarEntry(join(outside, "evil"), "x")],
    ["a symlink", () => tarEntry("maps/m0f3a5c7e9b1d.play.json", "", "2", "../../evil")],
    ["a hard link", () => tarEntry("maps/m0f3a5c7e9b1d.reveal.json", "", "1", "index.json")],
    ["a folder entry", () => tarEntry("maps/", "", "5")],
  ];
  test.each(hostile)("refuses an archive with %s and writes nothing", async (_name, bad) => {
    const w = await workspace();
    await mkdir(w.target);
    await writeFile(join(w.target, "index.json"), "earlier");
    const archive = tgz([...(await fixtureEntries()), bad(w.root)]);
    const { run } = await release(w, archive);

    await expect(run).rejects.toThrow(/refused/);
    expect(await readFile(join(w.target, "index.json"), "utf8")).toBe("earlier");
    expect(await readdir(w.root)).toEqual(["site"]);
    expect(await readdir(w.site)).toEqual(["data"]);
  });

  const badRelease = ["0.1.0", "v0.1", "v0.1.0-rc1", "v0.1.0/../x", "latest", " v0.1.0"];
  test.each(badRelease)("refuses DATA_RELEASE %j before any request", async (tag) => {
    const w = await workspace();
    const { run, download } = await release(w, tgz([]), { DATA_RELEASE: tag });
    await expect(run).rejects.toThrow(/DATA_RELEASE/);
    expect(download).not.toHaveBeenCalled();
  });

  const badSha = ["A".repeat(64), "0".repeat(63), "0".repeat(65), "g".repeat(64), "sha256:" + "0".repeat(64)];
  test.each(badSha)("refuses DATA_SHA256 %j before any request", async (sha) => {
    const w = await workspace();
    const { run, download } = await release(w, tgz([]), { DATA_SHA256: sha });
    await expect(run).rejects.toThrow(/DATA_SHA256/);
    expect(download).not.toHaveBeenCalled();
  });

  test("refuses a release with no DATA_SHA256 before any request", async () => {
    const w = await workspace();
    const download = vi.fn(async () => tgz([]));
    await expect(sync({ DATA_RELEASE: "v0.1.0", DATA_SHA256: "" }, { distDir: w.distDir, target: w.target }, download)).rejects.toThrow(/DATA_SHA256/);
    expect(download).not.toHaveBeenCalled();
  });

  test("an empty DATA_RELEASE means the local way", async () => {
    const w = await workspace();
    await cp(FIXTURE, w.distDir, { recursive: true });
    const download = vi.fn(async () => tgz([]));
    await sync({ DATA_RELEASE: "", DATA_SHA256: "" }, { distDir: w.distDir, target: w.target }, download);
    expect(download).not.toHaveBeenCalled();
    expect(await filesUnder(w.target)).toEqual(FIXTURE_FILES);
  });
});

// The real download is not run here. This checks only where the token goes, with a fake fetch.
describe("downloadRelease's use of the token", () => {
  type Call = { url: string; headers: Headers };
  function fakeFetch(answers: Record<string, () => Response>) {
    const calls: Call[] = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, headers: new Headers(init?.headers) });
      const answer = answers[url];
      return answer ? answer() : new Response("not found", { status: 404 });
    }) as typeof fetch;
    return { calls, fetchImpl };
  }
  const bytes = Buffer.from("archive bytes");
  const api = "https://api.github.com/repos/gaborpw/globeyear";

  test("sends the token only to the API host and follows the redirect without it", async () => {
    const signed = "https://release-assets.githubusercontent.com/github-production-release-asset/1/2?sig=abc";
    const { calls, fetchImpl } = fakeFetch({
      [`${api}/releases/tags/v0.1.0`]: () =>
        Response.json({ assets: [{ id: 1, name: "other.tgz" }, { id: 4242, name: "globeyear-data-v0.1.0.tgz" }] }),
      [`${api}/releases/assets/4242`]: () => new Response(null, { status: 302, headers: { location: signed } }),
      [signed]: () => new Response(bytes),
    });

    expect((await downloadRelease("v0.1.0", "test-token-value", fetchImpl)).equals(bytes)).toBe(true);
    expect(calls.map((c) => c.url)).toEqual([`${api}/releases/tags/v0.1.0`, `${api}/releases/assets/4242`, signed]);
    expect(calls[0].headers.get("authorization")).toBe("Bearer test-token-value");
    expect(calls[1].headers.get("authorization")).toBe("Bearer test-token-value");
    expect(calls[1].headers.get("accept")).toBe("application/octet-stream");
    expect(calls[2].headers.get("authorization")).toBeNull();
    expect([...calls[2].headers.values()].join(" ")).not.toContain("test-token-value");
  });

  test("refuses a redirect to a plain http address", async () => {
    const { calls, fetchImpl } = fakeFetch({
      [`${api}/releases/tags/v0.1.0`]: () => Response.json({ assets: [{ id: 7, name: "globeyear-data-v0.1.0.tgz" }] }),
      [`${api}/releases/assets/7`]: () => new Response(null, { status: 302, headers: { location: "http://example.com/x" } }),
    });
    await expect(downloadRelease("v0.1.0", "test-token-value", fetchImpl)).rejects.toThrow(/https/);
    expect(calls).toHaveLength(2);
  });

  test("with no token, uses the public download address and sends no Authorization", async () => {
    const url = "https://github.com/gaborpw/globeyear/releases/download/v0.1.0/globeyear-data-v0.1.0.tgz";
    const { calls, fetchImpl } = fakeFetch({ [url]: () => new Response(bytes) });
    expect((await downloadRelease("v0.1.0", undefined, fetchImpl)).equals(bytes)).toBe(true);
    expect(calls.map((c) => c.url)).toEqual([url]);
    expect(calls[0].headers.get("authorization")).toBeNull();
  });

  test("an error names the status and never the token", async () => {
    const { fetchImpl } = fakeFetch({});
    const error: Error = await downloadRelease("v0.1.0", "test-token-value", fetchImpl).then(() => new Error("no error"), (e: Error) => e);
    expect(error.message).toMatch(/404/);
    expect(error.message).not.toContain("test-token-value");
  });
});
