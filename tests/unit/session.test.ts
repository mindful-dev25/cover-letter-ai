// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetSessionSecretCache } from "@/lib/auth/sessionSecret";
import { resetMemoryStores } from "@/lib/storage/memoryStore";
import {
  createSessionToken,
  isOwner,
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  verifySessionToken,
} from "@/lib/auth/session";

beforeEach(() => {
  resetMemoryStores();
  resetSessionSecretCache();
  vi.stubEnv("STORAGE_DRIVER", "memory");
  vi.stubEnv("APP_PASSWORD", "pw-one");
  vi.stubEnv("SESSION_SECRET", "s".repeat(40));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("session tokens", () => {
  it("verifies a fresh token", async () => {
    expect(await verifySessionToken(await createSessionToken())).toBe(true);
  });

  it("rejects missing, garbage and tampered tokens", async () => {
    const token = await createSessionToken();
    expect(await verifySessionToken(undefined)).toBe(false);
    expect(await verifySessionToken("not.a.token")).toBe(false);
    expect(await verifySessionToken(token.slice(0, -2) + "xx")).toBe(false);
  });

  it("rejects tokens signed with another secret", async () => {
    const token = await createSessionToken();
    vi.stubEnv("SESSION_SECRET", "t".repeat(40));
    expect(await verifySessionToken(token)).toBe(false);
  });

  it("rejects tokens after the password changes", async () => {
    const token = await createSessionToken();
    vi.stubEnv("APP_PASSWORD", "pw-two");
    expect(await verifySessionToken(token)).toBe(false);
  });

  it("expires after 30 days", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const token = await createSessionToken();
    vi.setSystemTime(new Date(Date.now() + (SESSION_MAX_AGE_SECONDS - 60) * 1000));
    expect(await verifySessionToken(token)).toBe(true);
    vi.setSystemTime(new Date(Date.now() + 120 * 1000));
    expect(await verifySessionToken(token)).toBe(false);
  });

  it("works with a generated secret when SESSION_SECRET is empty", async () => {
    vi.stubEnv("SESSION_SECRET", undefined);
    const token = await createSessionToken();
    expect(await verifySessionToken(token)).toBe(true);
    // A different (restarted) instance reads the same stored secret.
    resetSessionSecretCache();
    expect(await verifySessionToken(token)).toBe(true);
  });

  it("has no owner when no APP_PASSWORD is set", async () => {
    const token = await createSessionToken();
    vi.stubEnv("APP_PASSWORD", undefined);
    const request = new Request("http://localhost/api/x", {
      headers: { cookie: `${SESSION_COOKIE}=${token}` },
    });
    expect(await isOwner(request)).toBe(false);
  });

  it("reads the session cookie from a request", async () => {
    const token = await createSessionToken();
    const request = new Request("http://localhost/api/x", {
      headers: { cookie: `other=1; ${SESSION_COOKIE}=${token}` },
    });
    expect(await isOwner(request)).toBe(true);
    expect(await isOwner(new Request("http://localhost/api/x"))).toBe(false);
  });
});
