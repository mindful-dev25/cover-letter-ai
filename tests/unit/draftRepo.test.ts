// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { createDraftRepo, DRAFT_INDEX_KEY } from "@/lib/repos/drafts";
import { DEFAULT_HUMANIZE, type Draft } from "@/lib/schemas/draft";
import { createMemoryStore, resetMemoryStores } from "@/lib/storage/memoryStore";

const resumeId = crypto.randomUUID();
function makeDraft(createdAt: string, overrides: Partial<Draft> = {}): Draft {
  const versionId = crypto.randomUUID();
  return {
    id: crypto.randomUUID(),
    resumeId,
    resumeLabel: "Frontend",
    applicantName: "Alex Example",
    portfolioUrl: "https://alex.example.com",
    jobDescription: "A job",
    company: "Acme",
    role: "Engineer",
    contactName: null,
    outputType: "email",
    model: "claude-opus-5-5",
    humanize: DEFAULT_HUMANIZE,
    currentVersionId: versionId,
    versions: [
      {
        id: versionId,
        kind: "generated",
        subject: "Application",
        body: "One. Two.",
        fullText: "Hi Hiring Team,\n\nOne. Two.",
        feedback: null,
        undetectableDocumentId: null,
        sourceVersionId: null,
        createdAt,
      },
    ],
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  };
}

describe("draft repository", () => {
  let repo: ReturnType<typeof createDraftRepo>;
  beforeEach(() => {
    resetMemoryStores();
    repo = createDraftRepo(createMemoryStore("drafts"));
  });

  it("saves drafts and keeps the index newest first (requirements §6)", async () => {
    const older = await repo.save(makeDraft("2026-01-01T00:00:00.000Z"));
    const newer = await repo.save(makeDraft("2026-02-01T00:00:00.000Z", { company: null }));
    expect(await repo.get(older.id)).toEqual(older);
    const index = await repo.list();
    expect(index.map((d) => d.id)).toEqual([newer.id, older.id]);
    expect(Object.keys(index[0]!).sort()).toEqual([
      "company",
      "createdAt",
      "id",
      "outputType",
      "resumeId",
      "resumeLabel",
      "role",
      "updatedAt",
    ]);
  });

  it("deletes a draft and its index entry", async () => {
    const draft = await repo.save(makeDraft("2026-01-01T00:00:00.000Z"));
    expect(await repo.delete(draft.id)).toBe(true);
    expect(await repo.get(draft.id)).toBeNull();
    expect(await repo.list()).toEqual([]);
    expect(await repo.delete(draft.id)).toBe(false);
  });

  it("unlinks drafts from a deleted resume but keeps their copies (FR-11)", async () => {
    const linked = await repo.save(makeDraft("2026-01-01T00:00:00.000Z"));
    const other = await repo.save(
      makeDraft("2026-01-02T00:00:00.000Z", { resumeId: crypto.randomUUID() }),
    );
    expect(await repo.detachResume(resumeId)).toBe(1);
    const after = await repo.get(linked.id);
    expect(after).toMatchObject({
      resumeId: null,
      applicantName: "Alex Example",
      portfolioUrl: "https://alex.example.com",
    });
    expect((await repo.get(other.id))?.resumeId).toBe(other.resumeId);
    expect((await repo.list()).find((d) => d.id === linked.id)?.resumeId).toBeNull();
  });

  it("stores the index under _index", async () => {
    await repo.save(makeDraft("2026-01-01T00:00:00.000Z"));
    expect(await createMemoryStore("drafts").getJSON(DRAFT_INDEX_KEY)).toMatchObject({
      drafts: [expect.objectContaining({ company: "Acme" })],
    });
  });
});
