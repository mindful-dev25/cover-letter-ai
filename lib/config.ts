/**
 * Server-side configuration read from environment variables.
 * Values are read on every call (not at import time) so tests can change them.
 */

export type StorageDriver = "blobs" | "memory" | "file";

const STORAGE_DRIVERS: readonly StorageDriver[] = ["blobs", "memory", "file"];

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

/** True when running on Netlify, including `netlify dev` (Netlify Blobs is available there). */
export function isOnNetlify(): boolean {
  return Boolean(
    process.env.NETLIFY_BLOBS_CONTEXT || process.env.NETLIFY === "true" || process.env.CONTEXT,
  );
}

/** True on a deployed Netlify site (production, deploy preview or branch deploy), not `netlify dev`. */
export function isNetlifyDeployment(): boolean {
  return isOnNetlify() && process.env.NETLIFY_DEV !== "true" && process.env.CONTEXT !== "dev";
}

/**
 * STORAGE_DRIVER is optional. Default: Netlify Blobs on Netlify (a deployed site's file system
 * is temporary, so files would be lost), and JSON files in `.data/` everywhere else.
 */
export function getStorageDriver(): StorageDriver {
  const raw = process.env.STORAGE_DRIVER?.trim().toLowerCase();
  if (!raw) return isOnNetlify() ? "blobs" : "file";
  if (!STORAGE_DRIVERS.includes(raw as StorageDriver)) {
    throw new ConfigError(
      `STORAGE_DRIVER must be one of ${STORAGE_DRIVERS.join(", ")} (got "${raw}").`,
    );
  }
  return raw as StorageDriver;
}

/** Folder used by the `file` storage driver. */
export function getFileStoreDir(): string {
  return process.env.FILE_STORE_DIR || ".data";
}

/** APP_PASSWORD is optional. When it is empty, login is turned off and anyone can use the app. */
export function getAppPassword(): string | null {
  const value = process.env.APP_PASSWORD;
  return value && value.trim() !== "" ? value : null;
}

export function isAuthEnabled(): boolean {
  return getAppPassword() !== null;
}

export const MIN_SESSION_SECRET_LENGTH = 32;

/**
 * SESSION_SECRET is optional: when it is empty, a secret is generated once and kept in storage
 * (see lib/auth/sessionSecret.ts). When it is set, it must be long enough.
 */
export function getSessionSecretFromEnv(): string | null {
  const value = process.env.SESSION_SECRET?.trim();
  if (!value) return null;
  if (value.length < MIN_SESSION_SECRET_LENGTH) {
    throw new ConfigError(
      `SESSION_SECRET must be at least ${MIN_SESSION_SECRET_LENGTH} characters long, or empty.`,
    );
  }
  return value;
}

/** Default daily limit for guests: new drafts and revisions together. */
export const DEFAULT_DAILY_LIMIT = 6;

/**
 * New drafts plus revisions a guest may make per IP per rolling 24 hours (FR-44).
 * `DAILY_DRAFT_LIMIT`, default 6. The owner (logged in with APP_PASSWORD) has no limit.
 */
export function getDailyDraftLimit(): number {
  const raw = process.env.DAILY_DRAFT_LIMIT?.trim();
  if (!raw) return DEFAULT_DAILY_LIMIT;
  const limit = Number(raw);
  if (!Number.isInteger(limit) || limit < 0 || limit > 1000) {
    throw new ConfigError("DAILY_DRAFT_LIMIT must be a whole number from 0 to 1000.");
  }
  return limit;
}

export const DEFAULT_CLAUDE_API_BASE_URL = "https://api.anthropic.com";

/** The Claude API address. Always explicit, so the SDK never picks up ANTHROPIC_BASE_URL. */
export function getClaudeApiBaseUrl(): string {
  return process.env.CLAUDE_API_BASE_URL?.trim() || DEFAULT_CLAUDE_API_BASE_URL;
}

/** `ANTHROPIC_API_KEY`, or null when it is not set. */
export function getAnthropicApiKey(): string | null {
  return process.env.ANTHROPIC_API_KEY?.trim() || null;
}

export const DEFAULT_UNDETECTABLE_BASE_URL = "https://humanize.undetectable.ai";

/** The Undetectable AI API address (`UNDETECTABLE_BASE_URL`), without a trailing slash. */
export function getUndetectableBaseUrl(): string {
  const value = process.env.UNDETECTABLE_BASE_URL?.trim() || DEFAULT_UNDETECTABLE_BASE_URL;
  return value.replace(/\/+$/, "");
}

/** `UNDETECTABLE_API_KEY`, or null when it is not set. */
export function getUndetectableApiKey(): string | null {
  return process.env.UNDETECTABLE_API_KEY?.trim() || null;
}

/** `npm run test:e2e` sets this; it allows test-only settings in a production build. */
export function areTestSettingsAllowed(): boolean {
  return process.env.ALLOW_TEST_SETTINGS === "1";
}

/**
 * Refuses to run with settings that would lose data or call fake APIs in a real deployment.
 * Called once at server start (instrumentation.ts) and again before storage is used.
 *
 * - On a deployed Netlify site: only the Blobs store, no mock API addresses, no ALLOW_TEST_SETTINGS.
 * - In any production build: the memory store and mock API addresses need ALLOW_TEST_SETTINGS=1.
 * - The file store is fine anywhere except a deployed Netlify site.
 */
export function assertSafeRuntimeConfig(): void {
  const problems: string[] = [];
  const driver = getStorageDriver();
  const mockApis: string[] = [];
  // App-specific on purpose: the Anthropic SDK itself reads ANTHROPIC_BASE_URL, which tools such
  // as Claude Code may set. The app passes CLAUDE_API_BASE_URL (or the real API) explicitly.
  if (process.env.CLAUDE_API_BASE_URL) mockApis.push("CLAUDE_API_BASE_URL");
  if (getUndetectableBaseUrl() !== DEFAULT_UNDETECTABLE_BASE_URL) {
    mockApis.push("UNDETECTABLE_BASE_URL");
  }

  if (isNetlifyDeployment()) {
    if (areTestSettingsAllowed()) problems.push("ALLOW_TEST_SETTINGS must not be set on Netlify");
    if (driver !== "blobs") {
      problems.push(`STORAGE_DRIVER=${driver} loses data on Netlify; use blobs or leave it empty`);
    }
    problems.push(...mockApis.map((s) => `${s} is a test-only setting`));
  } else if (process.env.NODE_ENV === "production" && !areTestSettingsAllowed()) {
    const testOnly = [...(driver === "memory" ? ["STORAGE_DRIVER=memory"] : []), ...mockApis];
    problems.push(
      ...testOnly.map((s) => `${s} is a test-only setting (set ALLOW_TEST_SETTINGS=1 in tests)`),
    );
  }

  if (problems.length > 0) {
    throw new ConfigError(`Unsafe configuration for this environment: ${problems.join("; ")}.`);
  }
}
