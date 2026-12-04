import { assertValidKey, type KeyValueStore, type StoreName } from "./types";

type MemoryData = Map<StoreName, Map<string, string>>;

// Kept on globalThis so all route handlers in one server process share the same data.
const globalForMemory = globalThis as unknown as { __clMemoryStores?: MemoryData };

function data(): MemoryData {
  globalForMemory.__clMemoryStores ??= new Map();
  return globalForMemory.__clMemoryStores;
}

function bucket(name: StoreName): Map<string, string> {
  let map = data().get(name);
  if (!map) {
    map = new Map();
    data().set(name, map);
  }
  return map;
}

/** In-process store for unit and end-to-end tests. Values are stored as JSON strings. */
export function createMemoryStore(name: StoreName): KeyValueStore {
  return {
    async getJSON<T>(key: string) {
      assertValidKey(key);
      const raw = bucket(name).get(key);
      return raw === undefined ? null : (JSON.parse(raw) as T);
    },
    async setJSON(key, value) {
      assertValidKey(key);
      bucket(name).set(key, JSON.stringify(value));
    },
    async setJSONIfAbsent(key, value) {
      assertValidKey(key);
      if (bucket(name).has(key)) return false;
      bucket(name).set(key, JSON.stringify(value));
      return true;
    },
    async delete(key) {
      assertValidKey(key);
      bucket(name).delete(key);
    },
    async listKeys(prefix = "") {
      return [...bucket(name).keys()].filter((k) => k.startsWith(prefix)).sort();
    },
  };
}

/** Removes all data from the given memory stores (default: all). Tests only. */
export function resetMemoryStores(names?: StoreName[]): void {
  if (!names) return data().clear();
  for (const name of names) data().delete(name);
}
