// https://localhost:3443 in front of a site running on this Mac at http://127.0.0.1:3000, for the app in the simulator:
// the player cookie is Secure, so iOS sends it back over https only. `node scripts/local-https.ts`.
//
// The certificate is made on first use in .local/ (git-ignored), for localhost alone, by an authority made beside it.
// Only the simulator is told to trust that authority (README.md), never this Mac or a phone.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { request as ask } from "node:http";
import { createServer } from "node:https";
import { join } from "node:path";
import { pipeline } from "node:stream";

const PORT = 3443;
const SITE = { host: "127.0.0.1", port: Number(process.env.SITE_PORT ?? 3000) };
const DIR = join(import.meta.dirname, "..", ".local");
const file = (name: string) => join(DIR, name);

if (!existsSync(file("localhost.pem"))) {
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const openssl = (...args: string[]) => execFileSync("openssl", args, { cwd: DIR, stdio: "pipe" });
  writeFileSync(
    file("localhost.ext"),
    "subjectAltName=DNS:localhost\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n",
  );
  const days = ["-days", "90"];
  openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "authority.key", "-out", "authority.pem", ...days, "-subj", "/CN=Globeyear local test");
  openssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "localhost.key", "-out", "localhost.csr", "-subj", "/CN=localhost");
  openssl("x509", "-req", "-in", "localhost.csr", "-CA", "authority.pem", "-CAkey", "authority.key", "-CAcreateserial", "-out", "localhost.pem", ...days, "-extfile", "localhost.ext");
}

createServer({ key: readFileSync(file("localhost.key")), cert: readFileSync(file("localhost.pem")) }, (incoming, answer) => {
  // as Railway's proxy does on the live site: the host the caller asked for
  const headers = { ...incoming.headers, "x-forwarded-host": incoming.headers.host, "x-forwarded-proto": "https", "x-forwarded-for": "127.0.0.1" };
  const onward = ask({ ...SITE, path: incoming.url, method: incoming.method, headers }, (from) => {
    answer.writeHead(from.statusCode ?? 502, from.headers);
    // not from.pipe(answer), which leaves the app waiting when the site stops half way through an answer
    pipeline(from, answer, () => {});
  });
  onward.on("error", () => answer.headersSent ? answer.destroy() : answer.writeHead(502).end());
  incoming.pipe(onward);
}).listen(PORT, "127.0.0.1", () => console.log(`https://localhost:${PORT} to http://${SITE.host}:${SITE.port}`));
