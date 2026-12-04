import { getStore } from "@netlify/blobs";
import { assertValidKey, type KeyValueStore, type StoreName } from "./types";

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
        store = getStore({ name, consistency: "strong" });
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
