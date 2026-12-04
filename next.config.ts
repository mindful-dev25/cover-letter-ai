import type { NextConfig } from "next";

// Turbopack's disk cache only speeds up restarts. On the Windows dev machine, renaming its
// CURRENT file regularly fails with "file in use" (os error 32) and breaks dev and build, so it
// is off on Windows. Netlify builds on Linux and keeps it.
const useTurbopackDiskCache = process.platform !== "win32";

const nextConfig: NextConfig = {
  // End-to-end tests build into their own folder so they never collide with a running `npm run dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  experimental: {
    turbopackFileSystemCacheForDev: useTurbopackDiskCache,
    turbopackFileSystemCacheForBuild: useTurbopackDiskCache,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
