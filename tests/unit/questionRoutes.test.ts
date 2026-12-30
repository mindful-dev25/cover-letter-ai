// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as answersRoute from "@/app/api/drafts/[id]/answers/route";
import * as questionsRoute from "@/app/api/drafts/[id]/questions/route";
import { createDraftRepo, draftRepoFor } from "@/lib/repos/drafts";
import { createResumeRepo } from "@/lib/repos/resumes";
import { DEFAULT_HUMANIZE, type Draft } from "@/lib/schemas/draft";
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

/** Answers every question in the request it gets. */
function answerAll(params?: { messages: Array<{ content: string }> }) {
  const ids = [...(params?.messages[0]?.content ?? "").matchAll(/<question id="([^"]+)">/g)].map(
    (m) => m[1]!,
  );
  return Promise.resolve({
    stop_reason: "end_turn",
    content: [
      {
        type: "text",
        text: JSON.stringify({ answers: ids.map((id) => ({ id, answer: `Answer ${id}.` })) }),
      },
    ],
  });
}

const createdAt = "2026-12-04T10:00:00.000Z";
const FULL =
  "Hi Hiring Team,\n\nI rebuilt the dashboard. It cut load time by 40%.\n\nYou can see my work at https://alex.example.com.\n\nThank you,\nAlex Example";
const Q1 = {
  id: crypto.randomUUID(),
  question: "Why Acme?",
  answer: "",
  claudeAnswer: "",
  humanizeDocId: "",
};
const Q2 = {
  id: crypto.randomUUID(),
  question: "Notice period?",
  answer: "",
  claudeAnswer: "",
  humanizeDocId: "",
};
let draft: Draft;

async function makeDraft(owner = OWNER) {
  const resume = await createResumeRepo().create({
    label: "Frontend",
    fileName: "frontend.pdf",
    extractedText:
      "Alex Example, Senior Frontend Engineer. Rebuilt the Brightpath dashboard in React.",
    applicantName: "Alex Example",
    portfolioUrl: "https://alex.example.com",
  });
  const versionId = crypto.randomUUID();
  return draftRepoFor(owner).save({
    id: crypto.randomUUID(),
    resumeId: owner === OWNER ? resume.id : null,
    resumeLabel: "Frontend",
    applicantName: "Alex Example",
    portfolioUrl: "https://alex.example.com",
    questions: [Q1],
    jobDescription: "Acme is hiring. - Why Acme?",
    company: "Acme",
    role: "Frontend Engineer",
    contactName: null,
    outputType: "email",
    model: "claude-sonnet-5-5",
    humanize: DEFAULT_HUMANIZE,
    currentVersionId: versionId,
    versions: [
      {
        id: versionId,
        kind: "generated",
        subject: "Application",
        body: "I rebuilt the dashboard. It cut load time by 40%.",
        fullText: FULL,
        feedback: null,
        undetectableDocumentId: null,
        sourceVersionId: null,
        createdAt,
      },
    ],
    createdAt,
    updatedAt: createdAt,
  });
}

beforeEach(async () => {
  resetMemoryStores();
  actAs(OWNER);
  create.mockReset().mockImplementation(answerAll);
  vi.stubEnv("STORAGE_DRIVER", "memory");
  vi.stubEnv("APP_PASSWORD", "");
  vi.stubEnv("DAILY_DRAFT_LIMIT", "2");
  draft = await makeDraft();
});
afterEach(() => vi.unstubAllEnvs());

const ctx = (id = draft.id) => ({ params: Promise.resolve({ id }) });
const request = (method: string, body: unknown) =>
  new Request("http://localhost/api/drafts/x", {
    method,
    headers: { "content-type": "application/json", "x-nf-client-connection-ip": "8.8.8.8" },
    body: JSON.stringify(body),
  });
const saveQuestions = (body: unknown, id?: string) =>
  questionsRoute.PUT(request("PUT", body), ctx(id));
const answer = (body: unknown, id?: string) => answersRoute.POST(request("POST", body), ctx(id));
const stored = async () => (await createDraftRepo().get(draft.id))!;

describe("PUT /api/drafts/:id/questions", () => {
  it("saves the edited list, trimmed (FR-52, FR-54)", async () => {
    const list = [
      { ...Q1, answer: " My own answer. " },
      { ...Q2, question: " Notice period? " },
    ];
    const response = await saveQuestions({ questions: list });
    expect(response.status).toBe(200);
    expect((await stored()).questions).toEqual([
      { ...Q1, answer: "My own answer." },
      { ...Q2, question: "Notice period?" },
    ]);
    expect(create).not.toHaveBeenCalled();
  });

  it("keeps the review of an answer that is still the humanized one (FR-60)", async () => {
    const review = { rawText: "Raw.", fixes: [] };
    const humanized = { ...Q1, answer: "Raw.", claudeAnswer: "Claude's.", humanizeDocId: "doc-1" };
    await createDraftRepo().save({ ...draft, questions: [{ ...humanized, review }] });
    await saveQuestions({ questions: [{ ...humanized, answer: "Raw, edited." }] });
    expect((await stored()).questions[0]).toMatchObject({ answer: "Raw, edited.", review });
    await saveQuestions({ questions: [Q1] });
    expect((await stored()).questions[0]).toEqual(Q1);
  });

  it("refuses empty questions, too many and duplicates", async () => {
    expect((await saveQuestions({ questions: [{ ...Q1, question: " " }] })).status).toBe(400);
    const many = Array.from({ length: 16 }, () => ({ ...Q1, id: crypto.randomUUID() }));
    expect((await saveQuestions({ questions: many })).status).toBe(400);
    expect((await saveQuestions({ questions: [Q1, Q1] })).status).toBe(400);
    expect((await saveQuestions({ questions: [] }, crypto.randomUUID())).status).toBe(404);
  });

  it("keeps each viewer to their own drafts", async () => {
    actAs(guest());
    expect((await saveQuestions({ questions: [] })).status).toBe(404);
  });
});

describe("POST /api/drafts/:id/answers", () => {
  it("answers the chosen questions from the resume, job and letter, and saves them (FR-53)", async () => {
    const response = await answer({ questions: [Q1, Q2], answerIds: [Q1.id, Q2.id] });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.warning).toBeNull();
    expect(body.usage).toMatchObject({ unlimited: true });
    expect(body.draft.questions).toEqual([
      { ...Q1, answer: `Answer ${Q1.id}.` },
      { ...Q2, answer: `Answer ${Q2.id}.` },
    ]);
    expect((await stored()).questions).toEqual(body.draft.questions);
    const [params] = create.mock.calls[0]!;
    expect(params.model).toBe("claude-sonnet-5-5");
    expect(params.messages[0].content).toContain("Rebuilt the Brightpath dashboard");
    expect(params.messages[0].content).toContain(FULL);
  });

  it("answers in the style of the draft's writing sample (FR-63)", async () => {
    await createDraftRepo().save({ ...draft, voiceSample: "Hey team, quick one." });
    await answer({ questions: [Q1], answerIds: [Q1.id] });
    expect(create.mock.calls[0]![0].messages[0].content).toContain(
      "<writing_sample>\nHey team, quick one.\n</writing_sample>",
    );
  });

  it("answers only the ids asked for and keeps the other answers as sent", async () => {
    const response = await answer({
      questions: [{ ...Q1, answer: "Typed by hand." }, Q2],
      answerIds: [Q2.id],
    });
    const { draft: saved } = await response.json();
    expect(saved.questions[0].answer).toBe("Typed by hand.");
    expect(saved.questions[1].answer).toBe(`Answer ${Q2.id}.`);
  });

  it("counts one use per request for a guest, however many questions (FR-56)", async () => {
    const viewer = guest();
    actAs(viewer);
    draft = await makeDraft(viewer);
    const questions = [Q1, Q2];
    const first = await answer({ questions, answerIds: [Q1.id, Q2.id] });
    expect((await first.json()).usage).toMatchObject({ limit: 2, remaining: 1 });
    expect((await answer({ questions, answerIds: [Q1.id] })).status).toBe(200);
    create.mockClear();
    const refused = await answer({ questions, answerIds: [Q1.id] });
    expect(refused.status).toBe(429);
    expect(create).not.toHaveBeenCalled();
  });

  it("saves what worked and warns when some questions failed", async () => {
    const many = [1, 2, 3, 4].map((n) => ({ ...Q1, id: crypto.randomUUID(), question: `Q${n}?` }));
    create.mockImplementationOnce(answerAll).mockRejectedValue(new Error("down"));
    const response = await answer({ questions: many, answerIds: many.map((q) => q.id) });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.warning).toMatch(/^1 of 4 questions couldn't be answered/);
    expect(body.draft.questions.filter((q: { answer: string }) => q.answer)).toHaveLength(3);
  });

  it("reports Claude's error, saves nothing and uses no slot when every question failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    actAs(guest());
    create.mockResolvedValue({ stop_reason: "refusal", content: [] });
    const viewer = guest();
    actAs(viewer);
    draft = await makeDraft(viewer);
    const response = await answer({ questions: [Q1], answerIds: [Q1.id] });
    expect(response.status).toBe(422);
    expect((await response.json()).error).toBe("refusal");
    expect((await draftRepoFor(viewer).get(draft.id))!.questions[0]!.answer).toBe("");
    create.mockImplementation(answerAll);
    const next = await answer({ questions: [Q1], answerIds: [Q1.id] });
    expect((await next.json()).usage).toMatchObject({ remaining: 1 });
  });

  it("refuses ids that aren't in the list", async () => {
    const response = await answer({ questions: [Q1], answerIds: [Q2.id] });
    expect(response.status).toBe(400);
  });

  it("revises the current answer with feedback, replacing a humanized one (FR-58)", async () => {
    const humanized = {
      ...Q1,
      answer: "Humanized answer about the dashboard.",
      claudeAnswer: "Claude's answer about the dashboard.",
      humanizeDocId: "doc-9",
    };
    const response = await answer({
      questions: [humanized],
      answerIds: [Q1.id],
      feedback: " Mention my mentoring. ",
    });
    expect(response.status).toBe(200);
    const prompt = create.mock.calls[0]![0].messages[0].content as string;
    expect(prompt).toContain(
      "<current_answer>\nHumanized answer about the dashboard.\n</current_answer>",
    );
    expect(prompt).toContain("<feedback>\nMention my mentoring.\n</feedback>");
    expect((await stored()).questions[0]).toEqual({
      ...Q1,
      answer: `Answer ${Q1.id}.`,
      claudeAnswer: "",
      humanizeDocId: "",
    });
  });

  it("sends no current answers or feedback when answering afresh", async () => {
    await answer({ questions: [{ ...Q1, answer: "Old." }], answerIds: [Q1.id] });
    const prompt = create.mock.calls[0]![0].messages[0].content as string;
    expect(prompt).not.toContain("<current_answer>");
    expect(prompt).not.toContain("<feedback>");
  });
});
