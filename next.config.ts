import type { NextConfig } from "next";
import { securityHeaders } from "./lib/securityHeaders";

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
  // Hide the round Next.js button in development; build and runtime errors still pop up.
  devIndicators: false,
  // CSP, framing, sniffing and referrer rules for every response (lib/securityHeaders.ts).
  // Netlify serves over HTTPS, so mixed content is upgraded there; locally it's plain HTTP.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders({
          dev: process.env.NODE_ENV === "development",
          https: process.env.NETLIFY === "true",
        }),
      },
      // Answers depend on the visitor's cookies: never cached by the browser or Netlify's CDN.
      // Route handlers set this too (lib/http/handler.ts); this also covers any 404 under /api.
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
    ];
  },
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
