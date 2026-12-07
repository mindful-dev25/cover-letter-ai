// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth/session";
import { createGuestToken, GUEST_COOKIE, verifyGuestToken } from "@/lib/auth/viewer";
import { proxy } from "@/proxy";

beforeEach(() => {
  vi.stubEnv("STORAGE_DRIVER", "memory");
  vi.stubEnv("APP_PASSWORD", "pw");
  vi.stubEnv("SESSION_SECRET", "s".repeat(40));
});
afterEach(() => vi.unstubAllEnvs());

const req = (path: string, cookies: Record<string, string> = {}) => {
  const cookie = Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
  return new NextRequest(`http://localhost${path}`, { headers: cookie ? { cookie } : {} });
};
const passes = (res: Response) => res.headers.get("x-middleware-next") === "1";
/** The cookie header the app sees after the proxy (set when the proxy changed it). */
const forwardedCookies = (res: Response) => res.headers.get("x-middleware-request-cookie") ?? "";
const setGuestCookie = (res: Response) =>
  (res.headers.get("set-cookie") ?? "").match(new RegExp(`${GUEST_COOKIE}=([^;]+)`))?.[1];

describe("proxy (logging in is optional, FR-1 – FR-4)", () => {
  it("gives a first-time visitor a guest cookie, on this request and in the response", async () => {
    for (const path of ["/", "/history", "/api/resumes"]) {
      const res = await proxy(req(path, { other: "1" }));
      expect(passes(res)).toBe(true);
      const token = setGuestCookie(res);
      expect(await verifyGuestToken(token)).toMatch(/^[0-9a-f-]{36}$/);
      expect(forwardedCookies(res)).toContain(`${GUEST_COOKIE}=${token}`);
      expect(forwardedCookies(res)).toContain("other=1");
    }
  });

  it("gives each new visitor a different guest id", async () => {
    const a = await verifyGuestToken(setGuestCookie(await proxy(req("/"))));
    const b = await verifyGuestToken(setGuestCookie(await proxy(req("/"))));
    expect(a).not.toBe(b);
  });

  it("keeps a guest's cookie, renewing it on page visits only", async () => {
    const token = await createGuestToken();
    const page = await proxy(req("/resumes", { [GUEST_COOKIE]: token }));
    expect(passes(page)).toBe(true);
    expect(setGuestCookie(page)).toBe(token);
    expect(forwardedCookies(page)).toBe("");
    const api = await proxy(req("/api/resumes", { [GUEST_COOKIE]: token }));
    expect(passes(api)).toBe(true);
    expect(setGuestCookie(api)).toBeUndefined();
  });

  it("replaces a forged or broken guest cookie with a new one", async () => {
    const res = await proxy(req("/", { [GUEST_COOKIE]: "forged" }));
    const token = setGuestCookie(res);
    expect(token).not.toBe("forged");
    expect(await verifyGuestToken(token)).not.toBeNull();
    expect(forwardedCookies(res)).not.toContain(`${GUEST_COOKIE}=forged`);
  });

  it("shows guests the login page, and sends the owner away from it", async () => {
    expect(passes(await proxy(req("/login")))).toBe(true);
    const token = await createSessionToken();
    const res = await proxy(req("/login", { [SESSION_COOKIE]: token }));
    expect(res.headers.get("location")).toBe("http://localhost/");
  });

  it("lets the owner through without a guest cookie", async () => {
    const token = await createSessionToken();
    const res = await proxy(req("/resumes", { [SESSION_COOKIE]: token }));
    expect(passes(res)).toBe(true);
    expect(setGuestCookie(res)).toBeUndefined();
  });

  it("treats a bad session token as a guest", async () => {
    const res = await proxy(req("/api/resumes", { [SESSION_COOKIE]: "bad" }));
    expect(passes(res)).toBe(true);
    expect(setGuestCookie(res)).toBeDefined();
  });

  it("makes everyone a guest when no APP_PASSWORD is set, with no login page", async () => {
    vi.stubEnv("APP_PASSWORD", "");
    const res = await proxy(req("/resumes"));
    expect(passes(res)).toBe(true);
    expect(setGuestCookie(res)).toBeDefined();
    expect((await proxy(req("/login"))).headers.get("location")).toBe("http://localhost/");
  });
});
