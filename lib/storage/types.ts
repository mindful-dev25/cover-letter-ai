/** Names of the key-value stores the app uses (see requirements.md §6). */
export type StoreName = "resumes" | "drafts" | "usage" | "auth";

/** Minimal JSON key-value store. Implemented by Netlify Blobs, memory and file drivers. */
export interface KeyValueStore {
  /** Returns the parsed JSON value, or null when the key does not exist. */
  getJSON<T = unknown>(key: string): Promise<T | null>;
  /** Creates or overwrites the value. */
  setJSON(key: string, value: unknown): Promise<void>;
  /** Writes only if the key does not exist yet. Returns true if this call created it. */
  setJSONIfAbsent(key: string, value: unknown): Promise<boolean>;
  /** Deletes the key. Does nothing if it does not exist. */
  delete(key: string): Promise<void>;
  /** Lists keys, optionally only those starting with `prefix`, sorted ascending. */
  listKeys(prefix?: string): Promise<string[]>;
}

export const MAX_KEY_BYTES = 600;

/** Keys must be non-empty, not start with "/", and fit Netlify Blobs' 600-byte limit. */
export function assertValidKey(key: string): void {
  if (key.length === 0) throw new Error("Storage key must not be empty.");
  if (key.startsWith("/")) throw new Error(`Storage key must not start with "/": ${key}`);
  if (new TextEncoder().encode(key).length > MAX_KEY_BYTES) {
    throw new Error(`Storage key is longer than ${MAX_KEY_BYTES} bytes.`);
  }
}
