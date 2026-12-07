import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, securityHeaders } from "@/lib/securityHeaders";

describe("securityHeaders", () => {
  it("allows only this site, with no eval in production", () => {
    const csp = contentSecurityPolicy({ dev: false, https: true });
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("connect-src 'self';");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toMatch(/https?:\/\//);
  });

  it("lets the dev server use eval and its hot-reload socket, and plain HTTP locally", () => {
    const csp = contentSecurityPolicy({ dev: true, https: false });
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain("connect-src 'self' ws: wss:");
    expect(csp).not.toContain("upgrade-insecure-requests");
  });

  it("includes the framing, sniffing and referrer headers", () => {
    const headers = Object.fromEntries(
      securityHeaders({ dev: false, https: true }).map((h) => [h.key, h.value]),
    );
    expect(headers).toMatchObject({
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    });
  });
});
