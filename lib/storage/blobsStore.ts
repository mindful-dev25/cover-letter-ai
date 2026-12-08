import { getStore } from "@netlify/blobs";
import { assertValidKey, type KeyValueStore, type StoreName } from "./types";

/**
 * The `fetch` Blobs uses. On the server Next.js wraps `fetch` to share identical GET requests: it
 * splits each response body in two (`tee()`) and keeps one half. Blobs cancels the body of every
 * "not found" answer, and cancelling one half of a split body waits for the other half, which
 * nothing reads, so reading a key that doesn't exist yet (a new guest's usage or history) hung
 * until the function timed out. Next leaves requests that bring their own abort signal alone.
 */
export const blobsFetch: typeof fetch = (input, init) =>
  globalThis.fetch(input, { ...init, signal: init?.signal ?? new AbortController().signal });

/**
 * Netlify Blobs store. On Netlify (and under `netlify dev`) the connection details come from
 * the environment automatically. Strong consistency is used so a read always sees the latest
 * write, which the rate limits and the drafts index rely on.
 */
export function createBlobsStore(name: StoreName): KeyValueStore {
  let store: ReturnType<typeof getStore> | undefined;
  const blobs = () => {
    if (!store) {
      try {
        store = getStore({ name, consistency: "strong", fetch: blobsFetch });
      } catch (error) {
        throw new Error(
          "Netlify Blobs is not available. Run the app with `netlify dev`, or set " +
            "STORAGE_DRIVER=file for local development without the Netlify CLI.",
          { cause: error },
        );
      }
    }
    return store;
  };

  return {
    async getJSON<T>(key: string) {
      assertValidKey(key);
      return ((await blobs().get(key, { type: "json" })) as T | null) ?? null;
    },
    async setJSON(key, value) {
      assertValidKey(key);
      await blobs().setJSON(key, value);
    },
    async setJSONIfAbsent(key, value) {
      assertValidKey(key);
      const { modified } = await blobs().setJSON(key, value, { onlyIfNew: true });
      return modified;
    },
    async delete(key) {
      assertValidKey(key);
      await blobs().delete(key);
    },
    async listKeys(prefix) {
      const keys: string[] = [];
      for await (const page of blobs().list({ paginate: true, prefix })) {
        keys.push(...page.blobs.map((b) => b.key));
      }
      return keys.sort();
    },
  };
}
