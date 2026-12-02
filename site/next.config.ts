import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // The site is its own npm project inside the data build's repository, which has a lockfile of its own one
  // folder up. Without this, Next.js guesses the repository root as the project root and warns.
  turbopack: {
    root: import.meta.dirname,
  },
};

export default nextConfig;
