// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as draftRoute from "@/app/api/drafts/[id]/route";
import * as draftsRoute from "@/app/api/drafts/route";
import * as settingsRoute from "@/app/api/settings/route";
import { filterDrafts } from "@/components/history/filterDrafts";
import { createDraftRepo } from "@/lib/repos/drafts";
import { DEFAULT_HUMANIZE, type Draft, type DraftSummary } from "@/lib/schemas/draft";
import { resetMemoryStores } from "@/lib/storage/memoryStore";
import { actAs, OWNER } from "./helpers/viewer";

vi.mock("@/lib/auth/viewer", async (original) => {
  const { currentViewer } = await import("@/tests/unit/helpers/viewer");
  return {
    ...(await original<typeof import("@/lib/auth/viewer")>()),
    getViewer: async () => currentViewer(),
  };
});

vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));

function makeDraft(company: string | null, role: string | null, createdAt: string): Draft {
  const versionId = crypto.randomUUID();
  return {
    id: crypto.randomUUID(),
    resumeId: null,
    resumeLabel: "Frontend",
    applicantName: "Alex Example",
    portfolioUrl: "https://alex.example.com",
    questions: [],
    jobDescription: "A job.",
    company,
    role,
    contactName: null,
    outputType: "email",
    model: "claude-opus-5-5",
    humanize: DEFAULT_HUMANIZE,
    currentVersionId: versionId,
    versions: [
      {
        id: versionId,
        kind: "generated",
        subject: "Subject",
        body: "One. Two.",
        fullText: "Hi,\n\nOne. Two.",
        feedback: null,
        undetectableDocumentId: null,
        sourceVersionId: null,
        createdAt,
      },
    ],
    createdAt,
    updatedAt: createdAt,
  };
}

beforeEach(() => {
  resetMemoryStores();
  actAs(OWNER);
  vi.stubEnv("STORAGE_DRIVER", "memory");
  vi.stubEnv("APP_PASSWORD", "");
});
afterEach(() => vi.unstubAllEnvs());

const list = async () =>
  (await (await draftsRoute.GET(new Request("http://x/api/drafts"))).json())
    .drafts as DraftSummary[];
const remove = (id: string) =>
  draftRoute.DELETE(new Request("http://x", { method: "DELETE" }), {
    params: Promise.resolve({ id }),
  });

describe("GET /api/drafts", () => {
  it("lists summaries newest first (FR-40)", async () => {
    const repo = createDraftRepo();
    const older = await repo.save(makeDraft("Acme", "Engineer", "2026-12-01T10:00:00.000Z"));
    const newer = await repo.save(makeDraft("Globex", "Analyst", "2026-12-03T10:00:00.000Z"));
    const drafts = await list();
    expect(drafts.map((d) => d.id)).toEqual([newer.id, older.id]);
    expect(drafts[0]).toEqual({
      id: newer.id,
      resumeId: null,
      company: "Globex",
      role: "Analyst",
      outputType: "email",
      resumeLabel: "Frontend",
      createdAt: newer.createdAt,
      updatedAt: newer.updatedAt,
    });
  });

  it("is empty with no drafts", async () => {
    expect(await list()).toEqual([]);
  });
});

describe("DELETE /api/drafts/:id", () => {
  it("removes the draft and its History entry (FR-41)", async () => {
    const draft = await createDraftRepo().save(
      makeDraft("Acme", "Engineer", "2026-12-01T10:00:00.000Z"),
    );
    expect((await remove(draft.id)).status).toBe(204);
    expect(await createDraftRepo().get(draft.id)).toBeNull();
    expect(await list()).toEqual([]);
    expect((await remove(draft.id)).status).toBe(404);
    expect((await remove("not-a-uuid")).status).toBe(404);
  });
});

describe("GET /api/settings", () => {
  it("says which keys are set without returning them (FR-43)", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-secret-value");
    vi.stubEnv("UNDETECTABLE_API_KEY", "");
    vi.stubEnv("DAILY_DRAFT_LIMIT", "5");
    const response = await settingsRoute.GET(new Request("http://x/api/settings"));
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({
      keys: { anthropic: true, undetectable: false },
      passwordProtected: false,
      dailyDraftLimit: 5,
    });
    expect(text).not.toContain("sk-secret-value");
  });
});

describe("filterDrafts", () => {
  const drafts = [
    { company: "Acme Corp", role: "Senior Frontend Engineer" },
    { company: "Globex", role: "Data Analyst" },
    { company: null, role: null },
  ] as DraftSummary[];

  it("matches every word against company and role, ignoring case", () => {
    expect(filterDrafts(drafts, "")).toHaveLength(3);
    expect(filterDrafts(drafts, "acme")).toEqual([drafts[0]]);
    expect(filterDrafts(drafts, "  FRONTEND acme ")).toEqual([drafts[0]]);
    expect(filterDrafts(drafts, "analyst")).toEqual([drafts[1]]);
    expect(filterDrafts(drafts, "acme analyst")).toEqual([]);
  });
});
