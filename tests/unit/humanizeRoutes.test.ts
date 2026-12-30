// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as reviewRoute from "@/app/api/humanize/[docId]/review/route";
import * as statusRoute from "@/app/api/humanize/[docId]/route";
import * as submitRoute from "@/app/api/humanize/route";
import * as creditsRoute from "@/app/api/undetectable/credits/route";
import { createDraftRepo } from "@/lib/repos/drafts";
import { createResumeRepo } from "@/lib/repos/resumes";
import type { Draft, DraftVersion } from "@/lib/schemas/draft";
import { resetMemoryStores } from "@/lib/storage/memoryStore";
import { actAs, OWNER } from "./helpers/viewer";
import { UndetectableError } from "@/lib/undetectable/errors";

vi.mock("@/lib/auth/viewer", async (original) => {
  const { currentViewer } = await import("@/tests/unit/helpers/viewer");
  return {
    ...(await original<typeof import("@/lib/auth/viewer")>()),
    getViewer: async () => currentViewer(),
  };
});

const submit = vi.fn();
const getDocument = vi.fn();
const getCredits = vi.fn();
let configured = true;
vi.mock("@/lib/undetectable/client", () => ({
  getUndetectableClient: () => {
    if (!configured) throw new UndetectableError("not_configured");
    return { submit, getDocument, getCredits };
  },
}));
const create = vi.fn();
vi.mock("@/lib/claude/client", () => ({
  getClaudeClient: () => ({ beta: { messages: { create } } }),
}));
/** Claude's review: sentences are fine unless they get a new text here (FR-59). */
const reviewReply = (replacements: Record<number, string> = {}, subject = "", link = "") => {
  const verdict = (replacement?: string) =>
    replacement === undefined
      ? { verdict: "fine", problem: "", replacement: "" }
      : { verdict: "wrong_fact", problem: "React is a library", replacement };
  const sentences = [1, 2].map((n) => ({ n, ...verdict(replacements[n]) }));
  const output = {
    sentences,
    link_line: verdict(link || undefined),
    subject: verdict(subject || undefined),
  };
  return { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(output) }] };
};
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));

const BODY =
  "I led the rebuild of Brightpath's dashboard in React and TypeScript. It cut page load time by 40%.";
const createdAt = "2026-12-04T10:00:00.000Z";
const generated: DraftVersion = {
  id: crypto.randomUUID(),
  kind: "generated",
  subject: null,
  body: BODY,
  fullText: `Dear Hiring Manager,\n\n${BODY}\n\nYou can see my work at https://alex.example.com.\n\nSincerely,\nAlex Example`,
  feedback: null,
  undetectableDocumentId: null,
  sourceVersionId: null,
  createdAt,
};
let draft: Draft;

beforeEach(async () => {
  resetMemoryStores();
  actAs(OWNER);
  configured = true;
  submit.mockReset().mockResolvedValue({ id: "doc-1" });
  getDocument.mockReset().mockResolvedValue({ output: null });
  getCredits.mockReset();
  create.mockReset().mockResolvedValue(reviewReply());
  vi.stubEnv("STORAGE_DRIVER", "memory");
  vi.stubEnv("APP_PASSWORD", "");
  draft = await createDraftRepo().save({
    id: crypto.randomUUID(),
    resumeId: null,
    resumeLabel: "Frontend",
    applicantName: "Alex Example",
    portfolioUrl: "https://alex.example.com",
    questions: [],
    jobDescription: "Acme is hiring.",
    company: "Acme",
    role: "Frontend Engineer",
    contactName: null,
    outputType: "cover_letter",
    model: "claude-opus-5-5",
    humanize: { enabled: true, readability: "Journalist", strength: "Quality", model: "v2" },
    currentVersionId: generated.id,
    versions: [generated],
    createdAt,
    updatedAt: createdAt,
  });
});
afterEach(() => vi.unstubAllEnvs());

const post = (body: unknown) =>
  submitRoute.POST(
    new Request("http://localhost/api/humanize", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
const status = (docId: string, draftId = draft.id, versionId = generated.id) =>
  statusRoute.GET(
    new Request(`http://localhost/api/humanize/${docId}?draftId=${draftId}&versionId=${versionId}`),
    { params: Promise.resolve({ docId }) },
  );

const review = (docId = "doc-1", draftId = draft.id, versionId = generated.id) =>
  reviewRoute.POST(
    new Request(`http://localhost/api/humanize/${docId}/review`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ draftId, versionId }),
    }),
    { params: Promise.resolve({ docId }) },
  );
const reviewMessage = (): string => create.mock.calls[0]![0].messages[0].content;

describe("POST /api/humanize", () => {
  it("sends only the body with the draft's settings (FR-21, FR-22)", async () => {
    const response = await post({ draftId: draft.id, versionId: generated.id });
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ docId: "doc-1" });
    expect(submit).toHaveBeenCalledWith({
      content: BODY,
      readability: "Journalist",
      purpose: "Cover Letter",
      strength: "Quality",
      model: "v2",
    });
  });

  it("skips a body under 50 characters without calling Undetectable (FR-24)", async () => {
    const short = {
      ...generated,
      id: crypto.randomUUID(),
      body: "Too short. Really.",
      fullText: generated.fullText.replace(BODY, "Too short. Really."),
    };
    await createDraftRepo().save({ ...draft, versions: [...draft.versions, short] });
    const response = await post({ draftId: draft.id, versionId: short.id });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ error: "too_short" });
    expect(submit).not.toHaveBeenCalled();
  });

  it("humanizes the body of a hand-edited letter, and refuses when it can't be found", async () => {
    const edited = {
      ...generated,
      id: crypto.randomUUID(),
      kind: "edited" as const,
      fullText: `Hello there,\n\n${BODY} Extra sentence I added.\n\nYou can see my work at https://alex.example.com.\n\nBest,\nAlex`,
    };
    const broken = { ...edited, id: crypto.randomUUID(), fullText: BODY };
    await createDraftRepo().save({ ...draft, versions: [...draft.versions, edited, broken] });
    expect((await post({ draftId: draft.id, versionId: edited.id })).status).toBe(202);
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({ content: `${BODY} Extra sentence I added.` }),
    );
    const refused = await post({ draftId: draft.id, versionId: broken.id });
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ error: "no_body" });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("refuses to humanize a humanized version", async () => {
    const humanized = {
      ...generated,
      id: crypto.randomUUID(),
      kind: "humanized" as const,
      sourceVersionId: generated.id,
    };
    await createDraftRepo().save({ ...draft, versions: [...draft.versions, humanized] });
    expect((await post({ draftId: draft.id, versionId: humanized.id })).status).toBe(409);
    expect(submit).not.toHaveBeenCalled();
  });

  it("answers 404 for an unknown draft or version, 400 for a bad body", async () => {
    expect((await post({ draftId: crypto.randomUUID(), versionId: generated.id })).status).toBe(
      404,
    );
    expect((await post({ draftId: draft.id, versionId: crypto.randomUUID() })).status).toBe(404);
    expect((await post({ draftId: "nope", versionId: generated.id })).status).toBe(400);
    expect(submit).not.toHaveBeenCalled();
  });

  it("passes on Undetectable errors with their status (FR-25)", async () => {
    submit.mockRejectedValueOnce(new UndetectableError("no_credits"));
    const response = await post({ draftId: draft.id, versionId: generated.id });
    expect(response.status).toBe(402);
    expect(await response.json()).toMatchObject({
      error: "humanize_no_credits",
      message: expect.stringMatching(/out of credits/),
    });
    configured = false;
    const missing = await post({ draftId: draft.id, versionId: generated.id });
    expect(missing.status).toBe(500);
    expect(await missing.json()).toMatchObject({ error: "humanize_not_configured" });
  });
});

describe("GET /api/humanize/:docId", () => {
  it("answers pending while there is no output", async () => {
    const response = await status("doc-1");
    expect(await response.json()).toEqual({ status: "pending" });
    expect(getDocument).toHaveBeenCalledWith("doc-1");
  });

  it("answers ready without the text or a version, which only the review saves (FR-59)", async () => {
    getDocument.mockResolvedValueOnce({ output: "Human one." });
    expect(await (await status("doc-1")).json()).toEqual({ status: "ready" });
    expect((await createDraftRepo().get(draft.id))?.versions).toHaveLength(1);
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses ids that could change the upstream request", async () => {
    expect((await status("../credits")).status).toBe(400);
    expect((await status("doc-1", "nope")).status).toBe(400);
    expect((await status("doc-1", crypto.randomUUID())).status).toBe(404);
    expect(getDocument).not.toHaveBeenCalled();
  });

  it("passes on Undetectable errors (FR-25)", async () => {
    getDocument.mockRejectedValueOnce(new UndetectableError("rate_limited"));
    const response = await status("doc-1");
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: "humanize_rate_limited" });
  });
});

describe("POST /api/humanize/:docId/review", () => {
  const RAW = "I steered Brightpath's dashboard remake in Respond. Pages load 40% faster.";

  it("saves the reviewed text as the current version (FR-21, FR-26, FR-59)", async () => {
    getDocument.mockResolvedValueOnce({ output: `${RAW.replace(". ", ".\n\n")} ` });
    const fixed = "I steered Brightpath's dashboard remake in React.";
    create.mockResolvedValueOnce(reviewReply({ 1: fixed }));
    const body = await (await review()).json();
    const humanized = body.draft.versions[1];
    expect(humanized).toMatchObject({
      kind: "humanized",
      body: `${fixed} Pages load 40% faster.`,
      undetectableDocumentId: "doc-1",
      sourceVersionId: generated.id,
    });
    expect(humanized.fullText).toBe(
      `Dear Hiring Manager,\n\n${fixed} Pages load 40% faster.\n\nYou can see my work at https://alex.example.com.\n\nSincerely,\nAlex Example`,
    );
    const stored = await createDraftRepo().get(draft.id);
    expect(stored?.currentVersionId).toBe(humanized.id);
    // What Undetectable wrote and why it was changed stay with the version (FR-60).
    expect(stored?.versions[1]?.review).toEqual({
      rawText: RAW,
      fixes: [
        {
          part: "body",
          reason: "wrong_fact",
          problem: "React is a library",
          before: "I steered Brightpath's dashboard remake in Respond.",
          after: fixed,
        },
      ],
    });
    expect(create.mock.calls[0]![0].model).toBe("claude-opus-5-5");

    // Asking again doesn't add a second version, or call Undetectable or Claude again.
    getDocument.mockClear();
    expect((await (await review()).json()).draft.versions).toHaveLength(2);
    expect(await (await status("doc-1")).json()).toMatchObject({ status: "done" });
    expect(getDocument).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("compares with the resume, the job and the body as edited by hand", async () => {
    const resume = await createResumeRepo().create({
      label: "Frontend",
      fileName: "cv.pdf",
      applicantName: "Alex Example",
      portfolioUrl: "https://alex.example.com",
      extractedText: "Alex Example. Mentored 14 engineers at Brightpath Labs.",
    });
    const edited = {
      ...generated,
      id: crypto.randomUUID(),
      kind: "edited" as const,
      fullText: generated.fullText.replace(BODY, `${BODY} I also mentor.`),
    };
    await createDraftRepo().save({
      ...draft,
      resumeId: resume.id,
      versions: [...draft.versions, edited],
    });
    getDocument.mockResolvedValueOnce({ output: RAW });
    await review("doc-1", draft.id, edited.id);
    expect(reviewMessage()).toContain("Mentored 14 engineers");
    expect(reviewMessage()).toContain("Acme is hiring.");
    expect(reviewMessage()).toContain(`<original>\n${BODY} I also mentor.\n</original>`);
    expect(reviewMessage()).toMatch(/The applicant edited the original/);
  });

  it("corrects a subject Claude wrote, but leaves one the applicant typed alone", async () => {
    const email = { ...generated, id: crypto.randomUUID(), subject: "React at Acmee" };
    const typed = { ...email, id: crypto.randomUUID(), kind: "edited" as const, subject: "Hi!" };
    await createDraftRepo().save({
      ...draft,
      outputType: "email",
      versions: [email, typed],
      currentVersionId: email.id,
    });
    getDocument.mockResolvedValue({ output: RAW });
    create.mockResolvedValue(reviewReply({ 1: "I led it." }, "React at Acme"));
    const first = await (await review("doc-1", draft.id, email.id)).json();
    expect(first.draft.versions.at(-1)).toMatchObject({
      subject: "React at Acme",
      review: {
        fixes: [{ part: "body" }, { part: "subject", before: "React at Acmee" }],
      },
    });
    create.mockClear();
    const second = await (await review("doc-2", draft.id, typed.id)).json();
    expect(second.draft.versions.at(-1).subject).toBe("Hi!");
    expect(reviewMessage()).not.toContain("<subject>");
  });

  it("makes Claude's sentence with the link fit, but leaves the applicant's alone (FR-16)", async () => {
    const typed = {
      ...generated,
      id: crypto.randomUUID(),
      kind: "edited" as const,
      fullText: generated.fullText.replace("You can see my work at", "Do visit"),
    };
    await createDraftRepo().save({ ...draft, versions: [generated, typed] });
    getDocument.mockResolvedValue({ output: RAW });
    create.mockResolvedValue(reviewReply({}, "", "There's more before we talk at {link}."));
    const first = (await (await review()).json()).draft.versions.at(-1);
    expect(reviewMessage()).toContain("<link_line>You can see my work at {link}.</link_line>");
    expect(first.fullText).toContain(
      "faster.\n\nThere's more before we talk at https://alex.example.com.\n\nSincerely,",
    );
    expect(first.review.fixes).toMatchObject([{ part: "link" }]);

    create.mockClear();
    const second = (await (await review("doc-2", draft.id, typed.id)).json()).draft.versions.at(-1);
    expect(reviewMessage()).not.toContain("<link_line>");
    expect(second.fullText).toContain("\n\nDo visit https://alex.example.com.\n\nSincerely,");
  });

  it("saves nothing when the review fails, and can be repeated without humanizing again", async () => {
    getDocument.mockResolvedValue({ output: RAW });
    create.mockResolvedValueOnce({ stop_reason: "max_tokens", content: [] });
    const response = await review();
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: "review_max_tokens" });
    expect((await createDraftRepo().get(draft.id))?.versions).toHaveLength(1);
    expect((await review()).status).toBe(200);
    expect(submit).not.toHaveBeenCalled();
  });

  it("keeps the Claude draft and says why when the text is still wrong (FR-59)", async () => {
    getDocument.mockResolvedValue({ output: RAW });
    create.mockResolvedValue(reviewReply({ 1: "I cut it by 90%." }));
    const response = await review();
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: "review_rejected",
      message: expect.stringMatching(/“90”/),
    });
    expect((await createDraftRepo().get(draft.id))?.versions).toHaveLength(1);
  });

  it("keeps changes saved to the draft while the review was running", async () => {
    getDocument.mockResolvedValueOnce({ output: RAW });
    create.mockImplementationOnce(async () => {
      await createDraftRepo().save({ ...draft, company: "Changed meanwhile" });
      return reviewReply();
    });
    const body = await (await review()).json();
    expect(body.draft.company).toBe("Changed meanwhile");
    expect(body.draft.versions).toHaveLength(2);
  });

  it("refuses bad ids, unknown versions, and a document that isn't finished", async () => {
    expect((await review("../credits")).status).toBe(400);
    expect((await review("doc-1", "nope")).status).toBe(400);
    expect((await review("doc-1", crypto.randomUUID())).status).toBe(404);
    expect(getDocument).not.toHaveBeenCalled();
    const early = await review();
    expect(early.status).toBe(409);
    expect(await early.json()).toMatchObject({ error: "not_ready" });
    getDocument.mockRejectedValueOnce(new UndetectableError("rate_limited"));
    expect(await (await review()).json()).toMatchObject({ error: "humanize_rate_limited" });
    expect(create).not.toHaveBeenCalled();
  });
});

describe("GET /api/undetectable/credits", () => {
  it("returns the balance (FR-27)", async () => {
    getCredits.mockResolvedValueOnce({ credits: 1500, baseCredits: 1000, boostCredits: 500 });
    const response = await creditsRoute.GET(
      new Request("http://localhost/api/undetectable/credits"),
    );
    expect(await response.json()).toEqual({ credits: 1500, baseCredits: 1000, boostCredits: 500 });
  });

  it("explains a missing key", async () => {
    configured = false;
    const response = await creditsRoute.GET(
      new Request("http://localhost/api/undetectable/credits"),
    );
    expect(response.status).toBe(500);
    expect((await response.json()).message).toMatch(/UNDETECTABLE_API_KEY/);
  });
});
