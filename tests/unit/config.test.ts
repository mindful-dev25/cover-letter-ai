// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertSafeRuntimeConfig,
  getAppPassword,
  getSessionSecretFromEnv,
  getStorageDriver,
  getUndetectableApiKey,
  getUndetectableBaseUrl,
  isAuthEnabled,
} from "@/lib/config";

// Start every test from a clean, non-Netlify environment.
const CLEAN = {
  STORAGE_DRIVER: undefined,
  CLAUDE_API_BASE_URL: undefined,
  UNDETECTABLE_BASE_URL: undefined,
  ALLOW_TEST_SETTINGS: undefined,
  CONTEXT: undefined,
  NETLIFY: undefined,
  NETLIFY_DEV: undefined,
  NETLIFY_BLOBS_CONTEXT: undefined,
  APP_PASSWORD: undefined,
  SESSION_SECRET: undefined,
  UNDETECTABLE_API_KEY: undefined,
};

function env(values: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(values)) vi.stubEnv(k, v);
}

beforeEach(() => env(CLEAN));
afterEach(() => vi.unstubAllEnvs());

describe("getStorageDriver", () => {
  it("defaults to file locally", () => {
    expect(getStorageDriver()).toBe("file");
  });

  it("defaults to blobs on Netlify and under netlify dev", () => {
    env({ CONTEXT: "production" });
    expect(getStorageDriver()).toBe("blobs");
    env({ CONTEXT: undefined, NETLIFY_BLOBS_CONTEXT: "abc", NETLIFY_DEV: "true" });
    expect(getStorageDriver()).toBe("blobs");
  });

  it("uses an explicit value and rejects unknown drivers", () => {
    env({ STORAGE_DRIVER: " Memory " });
    expect(getStorageDriver()).toBe("memory");
    env({ STORAGE_DRIVER: "redis" });
    expect(() => getStorageDriver()).toThrow(/STORAGE_DRIVER/);
  });
});

describe("APP_PASSWORD", () => {
  it("is optional: empty or blank turns login off", () => {
    expect(getAppPassword()).toBeNull();
    expect(isAuthEnabled()).toBe(false);
    env({ APP_PASSWORD: "   " });
    expect(isAuthEnabled()).toBe(false);
    env({ APP_PASSWORD: "secret" });
    expect(getAppPassword()).toBe("secret");
    expect(isAuthEnabled()).toBe(true);
  });
});

describe("getSessionSecretFromEnv", () => {
  it("is optional, but must be 32+ characters when set", () => {
    expect(getSessionSecretFromEnv()).toBeNull();
    env({ SESSION_SECRET: "short" });
    expect(() => getSessionSecretFromEnv()).toThrow(/32/);
    env({ SESSION_SECRET: "x".repeat(32) });
    expect(getSessionSecretFromEnv()).toHaveLength(32);
  });
});

describe("assertSafeRuntimeConfig", () => {
  it("allows anything in development", () => {
    env({ NODE_ENV: "development", STORAGE_DRIVER: "memory", CLAUDE_API_BASE_URL: "http://x" });
    expect(() => assertSafeRuntimeConfig()).not.toThrow();
  });

  it("allows the default file store in a local production build", () => {
    env({ NODE_ENV: "production" });
    expect(() => assertSafeRuntimeConfig()).not.toThrow();
  });

  it("refuses the memory store and mock APIs in a production build unless ALLOW_TEST_SETTINGS=1", () => {
    env({ NODE_ENV: "production", STORAGE_DRIVER: "memory" });
    expect(() => assertSafeRuntimeConfig()).toThrow(/STORAGE_DRIVER=memory/);
    env({ STORAGE_DRIVER: undefined, CLAUDE_API_BASE_URL: "http://localhost:4010" });
    expect(() => assertSafeRuntimeConfig()).toThrow(/CLAUDE_API_BASE_URL/);
    env({ ALLOW_TEST_SETTINGS: "1", STORAGE_DRIVER: "memory" });
    expect(() => assertSafeRuntimeConfig()).not.toThrow();
  });

  it("allows the real Undetectable address, with or without a trailing slash", () => {
    env({ NODE_ENV: "production", UNDETECTABLE_BASE_URL: "https://humanize.undetectable.ai" });
    expect(() => assertSafeRuntimeConfig()).not.toThrow();
    env({ UNDETECTABLE_BASE_URL: "https://humanize.undetectable.ai/" });
    expect(() => assertSafeRuntimeConfig()).not.toThrow();
    env({ UNDETECTABLE_BASE_URL: "http://localhost:3199" });
    expect(() => assertSafeRuntimeConfig()).toThrow(/UNDETECTABLE_BASE_URL/);
  });

  it("on a deployed Netlify site, allows only the Blobs store", () => {
    env({ NODE_ENV: "production", CONTEXT: "deploy-preview", STORAGE_DRIVER: "file" });
    expect(() => assertSafeRuntimeConfig()).toThrow(/STORAGE_DRIVER=file loses data/);
    env({ STORAGE_DRIVER: undefined });
    expect(() => assertSafeRuntimeConfig()).not.toThrow();
  });

  it("on a deployed Netlify site, refuses ALLOW_TEST_SETTINGS", () => {
    env({ NODE_ENV: "production", CONTEXT: "production", ALLOW_TEST_SETTINGS: "1" });
    expect(() => assertSafeRuntimeConfig()).toThrow(/ALLOW_TEST_SETTINGS/);
  });

  it("allows the file store under netlify dev", () => {
    env({ NODE_ENV: "development", CONTEXT: "dev", NETLIFY_DEV: "true", STORAGE_DRIVER: "file" });
    expect(() => assertSafeRuntimeConfig()).not.toThrow();
  });
});

describe("Undetectable settings", () => {
  it("defaults to the real API address and trims a trailing slash", () => {
    expect(getUndetectableBaseUrl()).toBe("https://humanize.undetectable.ai");
    env({ UNDETECTABLE_BASE_URL: "http://localhost:3199/" });
    expect(getUndetectableBaseUrl()).toBe("http://localhost:3199");
  });

  it("treats an empty key as not set", () => {
    expect(getUndetectableApiKey()).toBeNull();
    env({ UNDETECTABLE_API_KEY: "  " });
    expect(getUndetectableApiKey()).toBeNull();
    env({ UNDETECTABLE_API_KEY: "key" });
    expect(getUndetectableApiKey()).toBe("key");
  });
});
