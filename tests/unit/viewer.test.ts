// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth/session";
import { resetSessionSecretCache } from "@/lib/auth/sessionSecret";
import { createGuestToken, getViewer, GUEST_COOKIE, verifyGuestToken } from "@/lib/auth/viewer";
import { resetMemoryStores } from "@/lib/storage/memoryStore";

beforeEach(() => {
  resetMemoryStores();
  resetSessionSecretCache();
  vi.stubEnv("STORAGE_DRIVER", "memory");
  vi.stubEnv("APP_PASSWORD", "pw");
  vi.stubEnv("SESSION_SECRET", "s".repeat(40));
});
afterEach(() => vi.unstubAllEnvs());

const ID = "0b7f3e2a-5c1d-4e8f-9a6b-2d4c8e1f3a5b";
const withCookies = (cookie: string) =>
  new Request("http://localhost/api/x", { headers: { cookie } });

describe("guest tokens", () => {
  it("name one guest and can't be forged", async () => {
    const token = await createGuestToken(ID);
    expect(await verifyGuestToken(token)).toBe(ID);
    expect(await verifyGuestToken(token.slice(0, -2) + "xx")).toBeNull();
    expect(await verifyGuestToken(undefined)).toBeNull();
    vi.stubEnv("SESSION_SECRET", "t".repeat(40));
    expect(await verifyGuestToken(token)).toBeNull();
  });

  it("are not session tokens, and session tokens are not guest tokens", async () => {
    const session = await createSessionToken();
    expect(await verifyGuestToken(session)).toBeNull();
    const request = withCookies(`${SESSION_COOKIE}=${await createGuestToken(ID)}`);
    expect(await getViewer(request)).toBeNull();
  });

  it("refuse ids that aren't UUIDs", async () => {
    expect(await verifyGuestToken(await createGuestToken("../owner"))).toBeNull();
  });
});

describe("getViewer", () => {
  it("is the owner with a valid session, even with a guest cookie too", async () => {
    const cookie = `${GUEST_COOKIE}=${await createGuestToken(ID)}; ${SESSION_COOKIE}=${await createSessionToken()}`;
    expect(await getViewer(withCookies(cookie))).toEqual({ kind: "owner" });
  });

  it("is the guest named by the guest cookie otherwise", async () => {
    const cookie = `${GUEST_COOKIE}=${await createGuestToken(ID)}`;
    expect(await getViewer(withCookies(cookie))).toEqual({ kind: "guest", id: ID });
  });

  it("is a guest when no APP_PASSWORD is set, even with an old session cookie", async () => {
    const cookie = `${GUEST_COOKIE}=${await createGuestToken(ID)}; ${SESSION_COOKIE}=${await createSessionToken()}`;
    vi.stubEnv("APP_PASSWORD", "");
    expect(await getViewer(withCookies(cookie))).toEqual({ kind: "guest", id: ID });
  });

  it("is null without either cookie", async () => {
    expect(await getViewer(new Request("http://localhost/api/x"))).toBeNull();
  });
});
