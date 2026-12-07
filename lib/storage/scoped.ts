import type { Viewer } from "@/lib/auth/viewer";
import type { KeyValueStore } from "./types";

/** Guest data lives under `guests/<guest id>/` in the same stores as the owner's. */
export const GUEST_KEY_PREFIX = "guests/";

const guestPrefix = (id: string) => `${GUEST_KEY_PREFIX}${id}/`;

/**
 * The part of a store that belongs to one viewer. The owner's keys stay as they always were
 * (so data saved before guests existed is still the owner's), and never include guest keys.
 * A guest only ever sees keys under their own prefix, with the prefix removed.
 */
export function scopeStore(store: KeyValueStore, viewer: Viewer): KeyValueStore {
  if (viewer.kind === "owner") {
    return {
      ...store,
      async listKeys(prefix = "") {
        return (await store.listKeys(prefix)).filter((k) => !k.startsWith(GUEST_KEY_PREFIX));
      },
    };
  }
  const base = guestPrefix(viewer.id);
  return {
    getJSON: (key) => store.getJSON(base + key),
    setJSON: (key, value) => store.setJSON(base + key, value),
    setJSONIfAbsent: (key, value) => store.setJSONIfAbsent(base + key, value),
    delete: (key) => store.delete(base + key),
    async listKeys(prefix = "") {
      return (await store.listKeys(base + prefix)).map((k) => k.slice(base.length));
    },
  };
}
