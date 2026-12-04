// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { createResumeRepo } from "@/lib/repos/resumes";
import { createMemoryStore, resetMemoryStores } from "@/lib/storage/memoryStore";

const input = (label: string) => ({
  label,
  fileName: `${label}.pdf`,
  extractedText: "Alex Example. Senior Frontend Engineer at Brightpath Labs since 2021.",
  applicantName: "Alex Example",
  portfolioUrl: "https://alex.example.com",
});

describe("resume repository", () => {
  let repo: ReturnType<typeof createResumeRepo>;
  beforeEach(() => {
    resetMemoryStores();
    repo = createResumeRepo(createMemoryStore("resumes"));
  });

  it("creates, gets and lists newest first", async () => {
    const a = await repo.create(input("a"), new Date("2026-01-01T00:00:00Z"));
    const b = await repo.create(input("b"), new Date("2026-02-01T00:00:00Z"));
    expect(await repo.get(a.id)).toEqual(a);
    expect((await repo.list()).map((r) => r.label)).toEqual(["b", "a"]);
    expect(b.createdAt).toBe("2026-02-01T00:00:00.000Z");
  });

  it("stores only the expected fields", async () => {
    const created = await repo.create(input("a"));
    expect(Object.keys(created).sort()).toEqual([
      "applicantName",
      "createdAt",
      "extractedText",
      "fileName",
      "id",
      "label",
      "portfolioUrl",
      "updatedAt",
    ]);
  });

  it("updates fields and the timestamp, keeping the rest", async () => {
    const a = await repo.create(input("a"), new Date("2026-01-01T00:00:00Z"));
    const updated = await repo.update(a.id, { label: "New" }, new Date("2026-03-01T00:00:00Z"));
    expect(updated).toMatchObject({ label: "New", fileName: "a.pdf", createdAt: a.createdAt });
    expect(updated?.updatedAt).toBe("2026-03-01T00:00:00.000Z");
    expect(await repo.update(crypto.randomUUID(), { label: "x" })).toBeNull();
  });

  it("deletes, and reports missing ids", async () => {
    const a = await repo.create(input("a"));
    expect(await repo.delete(a.id)).toBe(true);
    expect(await repo.get(a.id)).toBeNull();
    expect(await repo.delete(a.id)).toBe(false);
  });

  it("skips records that don't match the schema", async () => {
    await createMemoryStore("resumes").setJSON("broken", { label: 1 });
    await repo.create(input("ok"));
    expect((await repo.list()).map((r) => r.label)).toEqual(["ok"]);
  });
});
