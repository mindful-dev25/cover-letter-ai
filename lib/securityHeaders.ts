/**
 * Security headers sent with every page and API response (plan.md Phase 8). Imported by
 * next.config.ts, so they apply locally, in the end-to-end tests and on Netlify alike.
 *
 * The Content Security Policy only allows this site: scripts, styles, fonts, API calls and the
 * pdf.js worker all come from it. Nothing is loaded from other sites (NFR-2): Claude and
 * Undetectable AI are only called by the server. Scripts and styles allow 'unsafe-inline'
 * because the pages are prerendered, so a per-request nonce isn't possible; with no
 * third-party content and no user HTML rendered, that is an acceptable trade-off here.
 */
export function contentSecurityPolicy({ dev, https }: { dev: boolean; https: boolean }): string {
  const directives = [
    "default-src 'self'",
    // React in development uses eval for error overlays; never in production.
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    // Same-origin fetches only (the dev server's hot reload uses a WebSocket).
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(https ? ["upgrade-insecure-requests"] : []),
  ];
  return directives.join("; ");
}

export function securityHeaders(options: { dev: boolean; https: boolean }) {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(options) },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
    },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];
}
