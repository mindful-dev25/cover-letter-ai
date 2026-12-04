// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth/session";
import { proxy } from "@/proxy";

beforeEach(() => {
  vi.stubEnv("STORAGE_DRIVER", "memory");
  vi.stubEnv("APP_PASSWORD", "pw");
  vi.stubEnv("SESSION_SECRET", "s".repeat(40));
});
afterEach(() => vi.unstubAllEnvs());

const req = (path: string, token?: string) =>
  new NextRequest(`http://localhost${path}`, {
    headers: token ? { cookie: `${SESSION_COOKIE}=${token}` } : {},
  });

describe("proxy", () => {
  it("redirects logged-out page requests to /login, keeping the target", async () => {
    const res = await proxy(req("/history?q=acme"));
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get("location")!);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe("/history?q=acme");
  });

  it("redirects / to /login without a next parameter", async () => {
    const res = await proxy(req("/"));
    expect(res.headers.get("location")).toBe("http://localhost/login");
  });

  it("returns 401 JSON for logged-out API requests", async () => {
    const res = await proxy(req("/api/resumes"));
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: "unauthorized" });
  });

  it("lets the login page and login API through", async () => {
    expect((await proxy(req("/login"))).headers.get("x-middleware-next")).toBe("1");
    expect((await proxy(req("/api/auth/login"))).headers.get("x-middleware-next")).toBe("1");
  });

  it("lets logged-in requests through and skips the login page", async () => {
    const token = await createSessionToken();
    expect((await proxy(req("/resumes", token))).headers.get("x-middleware-next")).toBe("1");
    const res = await proxy(req("/login", token));
    expect(res.headers.get("location")).toBe("http://localhost/");
  });

  it("treats a bad token as logged out", async () => {
    expect((await proxy(req("/api/resumes", "bad"))).status).toBe(401);
  });

  it("lets everything through when no APP_PASSWORD is set, and skips the login page", async () => {
    vi.stubEnv("APP_PASSWORD", "");
    expect((await proxy(req("/resumes"))).headers.get("x-middleware-next")).toBe("1");
    expect((await proxy(req("/api/resumes"))).headers.get("x-middleware-next")).toBe("1");
    expect((await proxy(req("/login"))).headers.get("location")).toBe("http://localhost/");
  });
});
