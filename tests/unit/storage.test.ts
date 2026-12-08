// @vitest-environment node
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { BlobsServer } from "@netlify/blobs/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createBlobsStore } from "@/lib/storage/blobsStore";
import { createFileStore, renameWithRetry } from "@/lib/storage/fileStore";
import { createMemoryStore, resetMemoryStores } from "@/lib/storage/memoryStore";
import type { KeyValueStore } from "@/lib/storage/types";

let tempDir: string;
let blobsDir: string;
let blobsServer: BlobsServer;
let blobsRun = 0;

// Netlify Blobs driver, tested against the local server that ships with @netlify/blobs.
beforeAll(async () => {
  blobsDir = await mkdtemp(path.join(os.tmpdir(), "cla-blobs-"));
  const token = "test-token";
  blobsServer = new BlobsServer({ directory: blobsDir, token });
  const { port } = await blobsServer.start();
  const url = `http://localhost:${port}`;
  const context = { edgeURL: url, uncachedEdgeURL: url, token, siteID: "test-site" };
  vi.stubEnv("NETLIFY_BLOBS_CONTEXT", Buffer.from(JSON.stringify(context)).toString("base64"));
});

const drivers: Array<[string, () => Promise<KeyValueStore>]> = [
  [
    "memory",
    async () => {
      resetMemoryStores();
      return createMemoryStore("drafts");
    },
  ],
  [
    "blobs",
    async () => {
      // A fresh store name per test keeps tests independent.
      blobsRun++;
      return createBlobsStore(`drafts-${blobsRun}` as "drafts");
    },
  ],
  [
    "file",
    async () => {
      tempDir = await mkdtemp(path.join(os.tmpdir(), "cla-store-"));
      return createFileStore("drafts", tempDir);
    },
  ],
];

afterAll(async () => {
  vi.unstubAllEnvs();
  await blobsServer?.stop();
  for (const dir of [tempDir, blobsDir]) {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe.each(drivers)("%s store", (_name, make) => {
  let store: KeyValueStore;
  beforeEach(async () => {
    store = await make();
  });

  it("returns null for a missing key", async () => {
    expect(await store.getJSON("nope")).toBeNull();
  });

  it("round-trips JSON values", async () => {
    const value = { a: 1, text: "Hi, Hiring Team — ünïcode", list: [1, 2], nested: { ok: true } };
    await store.setJSON("k1", value);
    expect(await store.getJSON("k1")).toEqual(value);
  });

  it("overwrites existing values", async () => {
    await store.setJSON("k", { v: 1 });
    await store.setJSON("k", { v: 2 });
    expect(await store.getJSON("k")).toEqual({ v: 2 });
  });

  it("setJSONIfAbsent writes only the first time", async () => {
    expect(await store.setJSONIfAbsent("once", { v: 1 })).toBe(true);
    expect(await store.setJSONIfAbsent("once", { v: 2 })).toBe(false);
    expect(await store.getJSON("once")).toEqual({ v: 1 });
  });

  it("deletes keys, and deleting a missing key is fine", async () => {
    await store.setJSON("k", 1);
    await store.delete("k");
    await store.delete("k");
    expect(await store.getJSON("k")).toBeNull();
  });

  it("lists keys sorted, with an optional prefix, including keys with special characters", async () => {
    await store.setJSON("login:1.2.3.4", 1);
    await store.setJSON("login:2001_db8__1", 1);
    await store.setJSON("_index", []);
    await store.setJSON("b", 1);
    expect(await store.listKeys()).toEqual(["_index", "b", "login:1.2.3.4", "login:2001_db8__1"]);
    expect(await store.listKeys("login:")).toEqual(["login:1.2.3.4", "login:2001_db8__1"]);
  });

  it("rejects invalid keys", async () => {
    await expect(store.setJSON("", 1)).rejects.toThrow();
    await expect(store.setJSON("/abs", 1)).rejects.toThrow();
    await expect(store.setJSON("x".repeat(601), 1)).rejects.toThrow();
  });
});

describe("memory store", () => {
  it("keeps stores separate", async () => {
    resetMemoryStores();
    await createMemoryStore("auth").setJSON("k", "auth");
    expect(await createMemoryStore("drafts").getJSON("k")).toBeNull();
  });
});

describe("renameWithRetry (Windows briefly locking a new file)", () => {
  const busy = (code: string) => Object.assign(new Error(code), { code });

  it("retries while the file is busy, then succeeds", async () => {
    const move = vi
      .fn<(from: string, to: string) => Promise<void>>()
      .mockRejectedValueOnce(busy("EPERM"))
      .mockRejectedValueOnce(busy("EBUSY"))
      .mockResolvedValueOnce(undefined);
    await renameWithRetry("a.tmp", "a.json", move, [0, 0, 0]);
    expect(move).toHaveBeenCalledTimes(3);
  });

  it("gives up after the last wait, and doesn't retry other errors", async () => {
    const stuck = vi.fn().mockRejectedValue(busy("EPERM"));
    await expect(renameWithRetry("a", "b", stuck, [0, 0])).rejects.toMatchObject({ code: "EPERM" });
    expect(stuck).toHaveBeenCalledTimes(3);
    const missing = vi.fn().mockRejectedValue(busy("ENOENT"));
    await expect(renameWithRetry("a", "b", missing, [0, 0])).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(missing).toHaveBeenCalledTimes(1);
  });
});

describe("blobs store under Next.js's fetch wrapper", () => {
  /**
   * Like Next's server `fetch` for GET requests: the body is split in two and one half is kept
   * for identical requests, unless the request brings its own abort signal.
   */
  const dedupingFetch = (realFetch: typeof fetch): typeof fetch => {
    const kept: Response[] = [];
    return async (input, init) => {
      const res = await realFetch(input, init);
      if (init?.signal || !res.body) return res;
      const [mine, theirs] = res.body.tee();
      kept.push(new Response(theirs));
      return new Response(mine, { status: res.status, headers: res.headers });
    };
  };
  const within = <T>(promise: Promise<T>, ms = 2000) =>
    Promise.race([
      promise.then((value) => ({ value })),
      new Promise<"timed out">((resolve) => setTimeout(() => resolve("timed out"), ms)),
    ]);

  it("the wrapper makes cancelling a body wait forever (the bug it guards against)", async () => {
    const wrapped = dedupingFetch(globalThis.fetch);
    const res = await wrapped("data:text/plain,hello");
    expect(await within(res.body!.cancel())).toBe("timed out");
  });

  it("still answers null for a missing key, instead of hanging", async () => {
    vi.stubGlobal("fetch", dedupingFetch(globalThis.fetch));
    try {
      blobsRun++;
      const store = createBlobsStore(`usage-${blobsRun}` as "usage");
      expect(await within(store.getJSON("never-written"))).toEqual({ value: null });
      await store.setJSON("written", { ok: true });
      expect(await within(store.getJSON("written"))).toEqual({ value: { ok: true } });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
