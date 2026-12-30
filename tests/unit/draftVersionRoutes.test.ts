// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as reviseRoute from "@/app/api/drafts/[id]/revise/route";
import * as versionsRoute from "@/app/api/drafts/[id]/versions/route";
import { createDailyLimit } from "@/lib/limits/dailyLimit";
import { createDraftRepo, draftRepoFor } from "@/lib/repos/drafts";
import { createResumeRepo, resumeRepoFor } from "@/lib/repos/resumes";
import { DEFAULT_HUMANIZE, type Draft, type DraftVersion } from "@/lib/schemas/draft";
import { resetMemoryStores } from "@/lib/storage/memoryStore";
import { actAs, guest, OWNER } from "./helpers/viewer";

vi.mock("@/lib/auth/viewer", async (original) => {
  const { currentViewer } = await import("@/tests/unit/helpers/viewer");
  return {
    ...(await original<typeof import("@/lib/auth/viewer")>()),
    getViewer: async () => currentViewer(),
  };
});

const create = vi.fn();
vi.mock("@/lib/claude/client", () => ({
  getClaudeClient: () => ({ beta: { messages: { create } } }),
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));

const REVISED =
  "I shipped a React Native app at Brightpath. I'd bring that mobile work to Acme. It would be fun.";
const reply = (body = REVISED, subject = "Revised subject") => ({
  stop_reason: "end_turn",
  content: [
    {
      type: "text",
      text: JSON.stringify({
        subject,
        body,
        portfolio_line: "More of that is at {link}.",
        company: "Other",
        role: "Other",
        contact_name: "",
      }),
    },
  ],
});

const BODY = "I led the rebuild of Brightpath's dashboard in React. It cut load time by 40%.";
const createdAt = "2026-12-04T10:00:00.000Z";
const FULL = `Hi Hiring Team,\n\n${BODY}\n\nYou can see my work at https://alex.example.com.\n\nThank you,\nAlex Example`;
let draft: Draft;
let generated: DraftVersion;

beforeEach(async () => {
  resetMemoryStores();
  actAs(OWNER);
  create.mockReset().mockResolvedValue(reply());
  vi.stubEnv("STORAGE_DRIVER", "memory");
  vi.stubEnv("APP_PASSWORD", "");
  vi.stubEnv("DAILY_DRAFT_LIMIT", "3");
  const resume = await createResumeRepo().create({
    label: "Frontend",
    fileName: "frontend.pdf",
    extractedText: "Alex Example. Built a React Native app at Brightpath Labs.",
    applicantName: "Alex Example",
    portfolioUrl: "https://alex.example.com",
  });
  generated = {
    id: crypto.randomUUID(),
    kind: "generated",
    subject: "Application for Frontend Engineer – Acme",
    body: BODY,
    fullText: FULL,
    feedback: null,
    undetectableDocumentId: null,
    sourceVersionId: null,
    createdAt,
  };
  draft = await createDraftRepo().save({
    id: crypto.randomUUID(),
    resumeId: resume.id,
    resumeLabel: "Frontend",
    applicantName: "Alex Example",
    portfolioUrl: "https://alex.example.com",
    questions: [],
    jobDescription: "Acme is hiring a Frontend Engineer.",
    company: "Acme",
    role: "Frontend Engineer",
    contactName: null,
    outputType: "email",
    model: "claude-sonnet-5-5",
    humanize: DEFAULT_HUMANIZE,
    currentVersionId: generated.id,
    versions: [generated],
    createdAt,
    updatedAt: createdAt,
  });
});
afterEach(() => vi.unstubAllEnvs());

const ctx = (id = draft.id) => ({ params: Promise.resolve({ id }) });
const postTo = (route: typeof reviseRoute | typeof versionsRoute, body: unknown, id?: string) =>
  route.POST(
    new Request("http://localhost/api/drafts/x", {
      method: "POST",
      headers: { "content-type": "application/json", "x-nf-client-connection-ip": "9.9.9.9" },
      body: JSON.stringify(body),
    }),
    ctx(id),
  );
const revise = (body: unknown, id?: string) => postTo(reviseRoute, body, id);
const saveVersion = (body: unknown, id?: string) => postTo(versionsRoute, body, id);
const stored = async () => (await createDraftRepo().get(draft.id))!;
const userMessage = () => create.mock.calls.at(-1)![0].messages[0].content as string;

describe("POST /api/drafts/:id/revise", () => {
  it("saves a revised version with the feedback, from the current text (FR-29 – FR-31)", async () => {
    const response = await revise({ versionId: generated.id, feedback: "  Mention React Native " });
    expect(response.status).toBe(201);
    const { draft: updated } = await response.json();
    const revised = updated.versions[1];
    expect(revised).toMatchObject({
      kind: "revised",
      subject: "Revised subject",
      body: REVISED,
      feedback: "Mention React Native",
      sourceVersionId: generated.id,
    });
    // The sentence with the link is written anew to follow the new body (FR-16).
    expect(revised.fullText).toBe(
      FULL.replace(BODY, REVISED).replace("You can see my work at", "More of that is at"),
    );
    expect(updated.currentVersionId).toBe(revised.id);
    // Company and role from the first draft are kept.
    expect(updated).toMatchObject({ company: "Acme", role: "Frontend Engineer" });

    const request = create.mock.calls[0]![0];
    expect(request.model).toBe("claude-sonnet-5-5");
    expect(userMessage()).toContain(
      `<current_letter>\nSubject: Application for Frontend Engineer – Acme\n\n${FULL.replace("https://alex.example.com", "{link}")}\n</current_letter>`,
    );
    expect(userMessage()).toContain("<feedback>\nMention React Native\n</feedback>");
    expect(userMessage()).toContain("Built a React Native app");
  });

  it("thinks as much as the draft was written with, or the default for older drafts", async () => {
    const effort = () => create.mock.calls.at(-1)![0].output_config.effort;
    await revise({ versionId: generated.id, feedback: "shorter" });
    expect(effort()).toBe("medium");
    await createDraftRepo().save({ ...(await stored()), effort: "low" });
    await revise({ versionId: generated.id, feedback: "shorter" });
    expect(effort()).toBe("low");
  });

  it("keeps the style of the draft's writing sample (FR-63)", async () => {
    await revise({ versionId: generated.id, feedback: "shorter" });
    expect(userMessage()).not.toContain("writing_sample");
    await createDraftRepo().save({ ...(await stored()), voiceSample: "Hey team, quick one." });
    await revise({ versionId: generated.id, feedback: "shorter" });
    expect(userMessage()).toContain("<writing_sample>\nHey team, quick one.\n</writing_sample>");
    expect((await stored()).voiceSample).toBe("Hey team, quick one.");
  });

  it("revises the hand-edited text it is given", async () => {
    const edited = await saveVersion({
      kind: "edited",
      baseVersionId: generated.id,
      subject: "My subject",
      fullText: FULL.replace("Thank you,", "Cheers,"),
    });
    const { draft: withEdit } = await edited.json();
    await revise({ versionId: withEdit.currentVersionId, feedback: "shorter" });
    expect(userMessage()).toContain("Subject: My subject");
    expect(userMessage()).toContain("Cheers,");
  });

  it("counts toward a guest's daily limit but not the owner's (FR-44, acceptance 11)", async () => {
    const limit = createDailyLimit();
    for (let i = 0; i < 2; i++) await limit.record("9.9.9.9");
    // The owner: no limit, nothing recorded.
    const owned = await revise({ versionId: generated.id, feedback: "less formal" });
    expect(owned.status).toBe(201);
    expect((await owned.json()).usage).toMatchObject({ unlimited: true });
    expect((await limit.check("9.9.9.9")).remaining).toBe(1);

    // A guest with their own copy of the draft uses the last slot, then is refused.
    const visitor = guest();
    await draftRepoFor(visitor).save(draft);
    await resumeRepoFor(visitor).create({
      label: "Frontend",
      fileName: "frontend.pdf",
      extractedText: "Alex Example.",
      applicantName: "Alex Example",
      portfolioUrl: "https://alex.example.com",
    });
    actAs(visitor);
    const used = await revise({ versionId: generated.id, feedback: "less formal" });
    expect(used.status).toBe(201);
    expect((await used.json()).usage).toMatchObject({ unlimited: false, remaining: 0 });
    create.mockClear();
    const refused = await revise({ versionId: generated.id, feedback: "shorter" });
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({ error: "daily_limit_reached", remaining: 0 });
    expect(create).not.toHaveBeenCalled();
  });

  it("works from the letter alone when the resume was deleted", async () => {
    await createResumeRepo().delete(draft.resumeId!);
    expect((await revise({ versionId: generated.id, feedback: "less formal" })).status).toBe(201);
    expect(userMessage()).toContain("The resume is no longer available");
  });

  it("keeps the draft unchanged when Claude fails (CL-7)", async () => {
    create.mockResolvedValueOnce({ stop_reason: "refusal", content: [] });
    const response = await revise({ versionId: generated.id, feedback: "less formal" });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ error: "refusal" });
    expect((await stored()).versions).toHaveLength(1);
  });

  it("checks the request", async () => {
    expect((await revise({ versionId: generated.id, feedback: "   " })).status).toBe(400);
    expect((await revise({ versionId: generated.id, feedback: "x".repeat(2001) })).status).toBe(
      400,
    );
    expect((await revise({ versionId: crypto.randomUUID(), feedback: "x" })).status).toBe(404);
    expect((await revise({ versionId: generated.id, feedback: "x" }, "nope")).status).toBe(404);
    expect(create).not.toHaveBeenCalled();
  });
});

describe("POST /api/drafts/:id/versions", () => {
  const edit = (fullText: string, replaceVersionId?: string | null, subject = "Subject") =>
    saveVersion({
      kind: "edited",
      baseVersionId: generated.id,
      replaceVersionId,
      subject,
      fullText,
    });

  it("saves a manual edit as a new version (FR-32, FR-33)", async () => {
    const text = FULL.replace("40%", "45%");
    const response = await edit(`  ${text}\n`);
    expect(response.status).toBe(201);
    const { draft: updated } = await response.json();
    expect(updated.versions[1]).toMatchObject({
      kind: "edited",
      fullText: text,
      body: BODY.replace("40%", "45%"),
      subject: "Subject",
      sourceVersionId: generated.id,
    });
    expect(updated.currentVersionId).toBe(updated.versions[1].id);
  });

  it("updates the session's edit in place, and starts a new one after another change", async () => {
    const first = (await (await edit("Hi,\n\nOne.")).json()).draft;
    const editId = first.currentVersionId;
    const second = await edit("Hi,\n\nTwo.", editId);
    expect(second.status).toBe(200);
    const versions = (await stored()).versions;
    expect(versions).toHaveLength(2);
    expect(versions[1]).toMatchObject({ id: editId, fullText: "Hi,\n\nTwo." });

    await revise({ versionId: editId, feedback: "shorter" });
    expect((await edit("Hi,\n\nThree.", editId)).status).toBe(201);
    expect((await stored()).versions.map((v) => v.kind)).toEqual([
      "generated",
      "edited",
      "revised",
      "edited",
    ]);
  });

  it("needs a subject for emails and drops it for cover letters", async () => {
    const response = await edit(FULL, null, "  ");
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ fieldErrors: { subject: expect.any(String) } });
    await createDraftRepo().save({ ...draft, outputType: "cover_letter" });
    const { draft: updated } = await (await edit(FULL, null, "ignored")).json();
    expect(updated.versions[1].subject).toBeNull();
  });

  it("refuses an empty letter", async () => {
    expect((await edit("   ")).status).toBe(400);
  });

  it("restores an older version as a new current one (FR-34)", async () => {
    const { draft: withEdit } = await (await edit("Hi,\n\nEdited.")).json();
    const response = await saveVersion({ kind: "restored", versionId: generated.id });
    expect(response.status).toBe(201);
    const { draft: restored } = await response.json();
    const copy = restored.versions[2];
    expect(copy).toMatchObject({
      kind: "restored",
      fullText: FULL,
      subject: generated.subject,
      sourceVersionId: generated.id,
    });
    expect(restored.currentVersionId).toBe(copy.id);
    expect(withEdit.versions).toHaveLength(2);

    const again = await saveVersion({ kind: "restored", versionId: copy.id });
    expect(again.status).toBe(409);
    expect((await saveVersion({ kind: "restored", versionId: crypto.randomUUID() })).status).toBe(
      404,
    );
  });
});
