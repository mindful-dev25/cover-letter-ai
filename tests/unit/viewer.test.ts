// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isGuestId, newGuestId } from "@/lib/auth/guestCookie";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth/session";
import { resetSessionSecretCache } from "@/lib/auth/sessionSecret";
import { getViewer, GUEST_COOKIE } from "@/lib/auth/viewer";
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

describe("guest ids", () => {
  it("are random UUIDs, and nothing else is accepted", () => {
    const a = newGuestId();
    expect(isGuestId(a)).toBe(true);
    expect(newGuestId()).not.toBe(a);
    for (const bad of [undefined, "", "../owner", "guests/x", ID.toUpperCase(), `${ID}/x`]) {
      expect(isGuestId(bad)).toBe(false);
    }
  });
});

describe("getViewer", () => {
  it("is the owner with a valid session, even with a guest cookie too", async () => {
    const cookie = `${GUEST_COOKIE}=${ID}; ${SESSION_COOKIE}=${await createSessionToken()}`;
    expect(await getViewer(withCookies(cookie))).toEqual({ kind: "owner" });
  });

  it("is the guest named by the guest cookie otherwise", async () => {
    expect(await getViewer(withCookies(`${GUEST_COOKIE}=${ID}`))).toEqual({
      kind: "guest",
      id: ID,
    });
    // A forged session cookie doesn't make a guest the owner.
    const forged = `${GUEST_COOKIE}=${ID}; ${SESSION_COOKIE}=forged`;
    expect(await getViewer(withCookies(forged))).toEqual({ kind: "guest", id: ID });
  });

  it("is a guest when no APP_PASSWORD is set, even with an old session cookie", async () => {
    const cookie = `${GUEST_COOKIE}=${ID}; ${SESSION_COOKIE}=${await createSessionToken()}`;
    vi.stubEnv("APP_PASSWORD", "");
    expect(await getViewer(withCookies(cookie))).toEqual({ kind: "guest", id: ID });
  });

  it("is null without a usable cookie", async () => {
    expect(await getViewer(new Request("http://localhost/api/x"))).toBeNull();
    expect(await getViewer(withCookies(`${GUEST_COOKIE}=../owner`))).toBeNull();
  });
});
