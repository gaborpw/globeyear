import type { NextConfig } from "next";
import { securityHeaders } from "./src/server/security-headers.ts";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // `next dev` writes an AGENTS.md here when it sees an AI coding agent. The plan and its rules live in docs/, so it
  // is turned off, as the scaffold was made with --no-agents-md.
  agentRules: false,
  // The site is its own npm project inside the data build's repository, which has a lockfile of its own one
  // folder up. Without this, Next.js guesses the repository root as the project root and warns.
  turbopack: {
    root: import.meta.dirname,
  },
  // No X-Powered-By header: it only tells a visitor which framework to probe.
  poweredByHeader: false,
  // The image optimizer off: the site shows no image through next/image, and with it on /_next/image fetches any
  // address on the site (the API's GET routes among them) for whoever asks. Off, that address answers 404.
  images: { unoptimized: true },
  // Addresses that moved when the All eras daily took the home page (docs/all-eras-daily.md, section 5). /all, the
  // address the design first gave it, goes to the home page for good (308). /random, the Modern random rounds' old
  // address, goes to their own page for now (307, not cached), so it stays free for the All eras daily's own random
  // sets if they come (section 7). Both are answered before the proxy and before any page.
  async redirects() {
    return [
      { source: "/all", destination: "/", permanent: true },
      { source: "/random", destination: "/era/modern/random", permanent: false },
    ];
  },
  // The fixed security headers on every answer, files and the not-found page included. The Content Security Policy
  // holds a nonce made per answer, so src/proxy.ts sends it. Read when the server starts (`next dev`) or when the site
  // is built (`next build`, always production), so Strict-Transport-Security is never sent by `next dev`.
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders({ production: process.env.NODE_ENV === "production" }) }];
  },
};

export default nextConfig;
