// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as statusRoute from "@/app/api/humanize/[docId]/route";
import * as submitRoute from "@/app/api/humanize/route";
import * as creditsRoute from "@/app/api/undetectable/credits/route";
import { createDraftRepo } from "@/lib/repos/drafts";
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
const checkReply = (fixes: Array<{ problem: string; find: string; replace: string }>) => ({
  stop_reason: "end_turn",
  content: [{ type: "text", text: JSON.stringify({ fixes }) }],
});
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
  create.mockReset().mockResolvedValue(checkReply([]));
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
    expect((await createDraftRepo().get(draft.id))?.versions).toHaveLength(1);
    expect(create).not.toHaveBeenCalled();
  });

  it("has Claude check the text against the original and saves the corrected one (FR-59)", async () => {
    getDocument.mockResolvedValueOnce({
      output:
        "I steered Brightpath's dashboard remake in Respond and TypeScript. Pages load 40% faster.",
    });
    create.mockResolvedValueOnce(
      checkReply([
        { problem: "React is a library", find: "in Respond and", replace: "in React and" },
      ]),
    );
    const body = await (await status("doc-1")).json();
    expect(body.draft.versions[1].body).toBe(
      "I steered Brightpath's dashboard remake in React and TypeScript. Pages load 40% faster.",
    );
    // What Undetectable wrote and why it was changed stay with the version (FR-60).
    const stored = await createDraftRepo().get(draft.id);
    expect(stored?.versions[1]?.review).toEqual({
      rawText:
        "I steered Brightpath's dashboard remake in Respond and TypeScript. Pages load 40% faster.",
      fixes: [{ problem: "React is a library", before: "in Respond and", after: "in React and" }],
    });
    const [params] = create.mock.calls[0]!;
    expect(params.model).toBe("claude-opus-5-5");
    expect(params.messages[0].content).toContain(`<original>\n${BODY}\n</original>`);
  });

  it("checks against the body as edited by hand, not the stored one", async () => {
    const edited = {
      ...generated,
      id: crypto.randomUUID(),
      kind: "edited" as const,
      fullText: generated.fullText.replace(BODY, `${BODY} I also mentor.`),
    };
    await createDraftRepo().save({ ...draft, versions: [...draft.versions, edited] });
    getDocument.mockResolvedValueOnce({ output: "Human one." });
    await status("doc-1", draft.id, edited.id);
    expect(create.mock.calls[0]![0].messages[0].content).toContain(`${BODY} I also mentor.\n`);
  });

  it("saves nothing when the check fails, so unchecked text is never shown (FR-59)", async () => {
    getDocument.mockResolvedValue({ output: "Human one." });
    create.mockResolvedValueOnce({ stop_reason: "max_tokens", content: [] });
    const response = await status("doc-1");
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      error: "humanize_check_max_tokens",
      message: expect.stringMatching(/couldn't be checked/),
    });
    expect((await createDraftRepo().get(draft.id))?.versions).toHaveLength(1);
  });

  it("keeps changes saved to the draft while the check was running", async () => {
    getDocument.mockResolvedValueOnce({ output: "Human one." });
    create.mockImplementationOnce(async () => {
      await createDraftRepo().save({ ...draft, company: "Changed meanwhile" });
      return checkReply([]);
    });
    const body = await (await status("doc-1")).json();
    expect(body.draft.company).toBe("Changed meanwhile");
    expect(body.draft.versions).toHaveLength(2);
  });

  it("saves a humanized version as the current one when done (FR-21, FR-26)", async () => {
    getDocument.mockResolvedValueOnce({ output: "Human one.\n\nHuman two. " });
    const response = await status("doc-1");
    const body = await response.json();
    expect(body.status).toBe("done");
    const humanized = body.draft.versions[1];
    expect(humanized).toMatchObject({
      kind: "humanized",
      body: "Human one. Human two.",
      undetectableDocumentId: "doc-1",
      sourceVersionId: generated.id,
    });
    expect(humanized.fullText).toBe(
      "Dear Hiring Manager,\n\nHuman one. Human two.\n\nYou can see my work at https://alex.example.com.\n\nSincerely,\nAlex Example",
    );
    const stored = await createDraftRepo().get(draft.id);
    expect(stored?.currentVersionId).toBe(humanized.id);

    // Asking again doesn't add a second version or call Undetectable again.
    getDocument.mockClear();
    const again = await (await status("doc-1")).json();
    expect(again.draft.versions).toHaveLength(2);
    expect(getDocument).not.toHaveBeenCalled();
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
