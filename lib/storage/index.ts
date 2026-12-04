import { assertSafeRuntimeConfig, getFileStoreDir, getStorageDriver } from "@/lib/config";
import { createBlobsStore } from "./blobsStore";
import { createFileStore } from "./fileStore";
import { createMemoryStore } from "./memoryStore";
import type { KeyValueStore, StoreName } from "./types";

export type { KeyValueStore, StoreName } from "./types";

/** Returns the named store using the driver selected by STORAGE_DRIVER. Server only. */
export function getKeyValueStore(name: StoreName): KeyValueStore {
  assertSafeRuntimeConfig();
  switch (getStorageDriver()) {
    case "memory":
      return createMemoryStore(name);
    case "file":
      return createFileStore(name, getFileStoreDir());
    case "blobs":
      return createBlobsStore(name);
  }
}
