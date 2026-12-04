// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSessionSecret, resetSessionSecretCache } from "@/lib/auth/sessionSecret";
import { createMemoryStore, resetMemoryStores } from "@/lib/storage/memoryStore";

const store = () => createMemoryStore("auth");

beforeEach(() => {
  resetMemoryStores();
  resetSessionSecretCache();
  vi.stubEnv("SESSION_SECRET", undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe("session secret", () => {
  it("uses SESSION_SECRET when set and stores nothing", async () => {
    vi.stubEnv("SESSION_SECRET", "e".repeat(40));
    expect(await getSessionSecret(store)).toBe("e".repeat(40));
    expect(await store().listKeys()).toEqual([]);
  });

  it("generates a strong secret once and saves it", async () => {
    const first = await getSessionSecret(store);
    expect(first.length).toBeGreaterThanOrEqual(43); // 32 random bytes, base64url
    expect(await store().getJSON("session-secret")).toMatchObject({ secret: first });
    expect(await getSessionSecret(store)).toBe(first);
  });

  it("is shared across server instances (a fresh cache reads the stored secret)", async () => {
    const first = await getSessionSecret(store);
    resetSessionSecretCache(); // as if another serverless instance started
    expect(await getSessionSecret(store)).toBe(first);
  });

  it("when two instances race, both end up with the secret that was stored first", async () => {
    const [a, b] = await Promise.all([getSessionSecret(store), getSessionSecret(store)]);
    expect(a).toBe(b);
  });
});
