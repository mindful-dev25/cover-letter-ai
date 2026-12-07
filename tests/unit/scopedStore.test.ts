// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryStore, resetMemoryStores } from "@/lib/storage/memoryStore";
import { scopeStore } from "@/lib/storage/scoped";

const A = { kind: "guest", id: "aaaaaaaa-0000-4000-8000-000000000000" } as const;
const B = { kind: "guest", id: "bbbbbbbb-0000-4000-8000-000000000000" } as const;
const OWNER = { kind: "owner" } as const;

describe("scopeStore (guest data kept apart)", () => {
  beforeEach(() => resetMemoryStores());

  it("gives each guest and the owner their own keys", async () => {
    const store = createMemoryStore("resumes");
    await scopeStore(store, OWNER).setJSON("r1", { who: "owner" });
    await scopeStore(store, A).setJSON("r1", { who: "a" });
    await scopeStore(store, B).setJSON("r2", { who: "b" });

    expect(await scopeStore(store, OWNER).getJSON("r1")).toEqual({ who: "owner" });
    expect(await scopeStore(store, A).getJSON("r1")).toEqual({ who: "a" });
    expect(await scopeStore(store, B).getJSON("r1")).toBeNull();

    expect(await scopeStore(store, OWNER).listKeys()).toEqual(["r1"]);
    expect(await scopeStore(store, A).listKeys()).toEqual(["r1"]);
    expect(await scopeStore(store, B).listKeys()).toEqual(["r2"]);
  });

  it("keeps the owner's existing (unprefixed) data as the owner's", async () => {
    const store = createMemoryStore("drafts");
    await store.setJSON("d1", { old: true });
    expect(await scopeStore(store, OWNER).getJSON("d1")).toEqual({ old: true });
    expect(await scopeStore(store, A).getJSON("d1")).toBeNull();
    expect(await scopeStore(store, A).listKeys()).toEqual([]);
  });

  it("deletes and writes-if-absent only within the scope", async () => {
    const store = createMemoryStore("drafts");
    await scopeStore(store, OWNER).setJSON("d1", 1);
    await scopeStore(store, A).delete("d1");
    expect(await scopeStore(store, OWNER).getJSON("d1")).toBe(1);
    expect(await scopeStore(store, A).setJSONIfAbsent("d1", 2)).toBe(true);
    expect(await scopeStore(store, A).getJSON("d1")).toBe(2);
  });
});
