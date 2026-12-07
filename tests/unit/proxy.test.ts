// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GUEST_COOKIE, isGuestId } from "@/lib/auth/guestCookie";
import * as storage from "@/lib/storage";
import { proxy } from "@/proxy";

beforeEach(() => {
  vi.stubEnv("APP_PASSWORD", "pw");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const ID = "0b7f3e2a-5c1d-4e8f-9a6b-2d4c8e1f3a5b";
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
  it("gives a first-time visitor a guest cookie, on this request and in the response", () => {
    for (const path of ["/", "/login", "/history", "/api/resumes"]) {
      const res = proxy(req(path, { other: "1" }));
      expect(passes(res)).toBe(true);
      const id = setGuestCookie(res);
      expect(isGuestId(id)).toBe(true);
      expect(forwardedCookies(res)).toContain(`${GUEST_COOKIE}=${id}`);
      expect(forwardedCookies(res)).toContain("other=1");
    }
  });

  it("gives each new visitor a different guest id", () => {
    expect(setGuestCookie(proxy(req("/")))).not.toBe(setGuestCookie(proxy(req("/"))));
  });

  it("keeps a guest's cookie, renewing it on page visits only", () => {
    const page = proxy(req("/resumes", { [GUEST_COOKIE]: ID }));
    expect(passes(page)).toBe(true);
    expect(setGuestCookie(page)).toBe(ID);
    expect(forwardedCookies(page)).toBe("");
    const api = proxy(req("/api/resumes", { [GUEST_COOKIE]: ID }));
    expect(passes(api)).toBe(true);
    expect(setGuestCookie(api)).toBeUndefined();
  });

  it("replaces a malformed guest cookie with a new one", () => {
    const res = proxy(req("/", { [GUEST_COOKIE]: "../owner" }));
    expect(isGuestId(setGuestCookie(res))).toBe(true);
    expect(forwardedCookies(res)).not.toContain(`${GUEST_COOKIE}=../owner`);
  });

  it("never touches storage, so it works as a Netlify Edge Function", () => {
    const spy = vi.spyOn(storage, "getKeyValueStore");
    vi.stubEnv("SESSION_SECRET", "");
    vi.stubEnv("STORAGE_DRIVER", "file");
    proxy(req("/", { cla_session: "anything" }));
    proxy(req("/api/resumes", { [GUEST_COOKIE]: ID }));
    expect(spy).not.toHaveBeenCalled();
  });
});
