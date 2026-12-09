// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as statusRoute from "@/app/api/drafts/[id]/answers/humanize/status/route";
import * as submitRoute from "@/app/api/drafts/[id]/answers/humanize/route";
import { ANSWERS_TIMEOUT_MESSAGE, humanizeAnswers } from "@/components/generator/answerHumanize";
import { createDraftRepo } from "@/lib/repos/drafts";
import type { Draft, DraftQuestion } from "@/lib/schemas/draft";
import { resetMemoryStores } from "@/lib/storage/memoryStore";
import { keepsPlaceholders } from "@/lib/undetectable/answers";
import { UndetectableError } from "@/lib/undetectable/errors";
import { actAs, OWNER } from "./helpers/viewer";

vi.mock("@/lib/auth/viewer", async (original) => {
  const { currentViewer } = await import("@/tests/unit/helpers/viewer");
  return {
    ...(await original<typeof import("@/lib/auth/viewer")>()),
    getViewer: async () => currentViewer(),
  };
});

const submit = vi.fn();
const getDocument = vi.fn();
vi.mock("@/lib/undetectable/client", () => ({
  getUndetectableClient: () => ({ submit, getDocument }),
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));

const createdAt = "2026-12-04T10:00:00.000Z";
const VERSION_ID = crypto.randomUUID();
const question = (answer: string, extra: Partial<DraftQuestion> = {}): DraftQuestion => ({
  id: crypto.randomUUID(),
  question: "Why Acme?",
  answer,
  claudeAnswer: "",
  humanizeDocId: "",
  ...extra,
});
const LONG =
  "I rebuilt Brightpath Labs' customer dashboard in React, and I'd love to do that for Acme.";
const WITH_GAP =
  "I can start after my notice period of [your notice period], and I'm excited to join.";
let q1: DraftQuestion;
let q2: DraftQuestion;
let short: DraftQuestion;
let done: DraftQuestion;
let draft: Draft;

beforeEach(async () => {
  resetMemoryStores();
  actAs(OWNER);
  submit.mockReset().mockImplementation(async ({ content }: { content: string }) => ({
    id: content === LONG ? "doc-1" : "doc-2",
  }));
  getDocument.mockReset().mockResolvedValue({ output: null });
  vi.stubEnv("STORAGE_DRIVER", "memory");
  vi.stubEnv("APP_PASSWORD", "");
  q1 = question(LONG);
  q2 = question(WITH_GAP);
  short = question("Two weeks.");
  done = question("Humanized already, long enough to send.", {
    claudeAnswer: "Claude's answer.",
    humanizeDocId: "doc-0",
  });
  draft = await createDraftRepo().save({
    id: crypto.randomUUID(),
    resumeId: null,
    resumeLabel: "Frontend",
    applicantName: "Alex Example",
    portfolioUrl: "https://alex.example.com",
    questions: [q1, q2, short, done],
    jobDescription: "Acme is hiring.",
    company: "Acme",
    role: "Frontend Engineer",
    contactName: null,
    outputType: "cover_letter",
    model: "claude-opus-5-5",
    humanize: { enabled: true, readability: "University", strength: "Balanced", model: "v11" },
    currentVersionId: VERSION_ID,
    versions: [
      {
        id: VERSION_ID,
        kind: "generated",
        subject: null,
        body: "Body.",
        fullText: "Dear Hiring Manager,\n\nBody.\n\nSincerely,\nAlex Example",
        feedback: null,
        undetectableDocumentId: null,
        sourceVersionId: null,
        createdAt,
      },
    ],
    createdAt,
    updatedAt: createdAt,
  });
});
afterEach(() => vi.unstubAllEnvs());

const ctx = () => ({ params: Promise.resolve({ id: draft.id }) });
const post = (body: unknown) =>
  new Request("http://localhost/x", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const start = (questionIds: string[]) => submitRoute.POST(post({ questionIds }), ctx());
const status = (jobs: { questionId: string; docId: string }[]) =>
  statusRoute.POST(post({ jobs }), ctx());
const stored = async () => (await createDraftRepo().get(draft.id))!;

describe("keepsPlaceholders", () => {
  it("needs every [placeholder] of Claude's answer, word for word", () => {
    expect(keepsPlaceholders(WITH_GAP, "After [your notice period], I'm keen to join.")).toBe(true);
    expect(keepsPlaceholders(WITH_GAP, "After my notice period, I'm keen to join.")).toBe(false);
    expect(keepsPlaceholders(LONG, "Anything.")).toBe(true);
  });
});

describe("POST /api/drafts/:id/answers/humanize", () => {
  it("sends each answer with the draft's settings, skipping short and humanized ones (FR-57)", async () => {
    const response = await start([q1.id, q2.id, short.id, done.id]);
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({
      jobs: [
        { questionId: q1.id, docId: "doc-1" },
        { questionId: q2.id, docId: "doc-2" },
      ],
      tooShort: [short.id],
      failed: [],
      message: null,
    });
    expect(submit).toHaveBeenCalledWith({
      content: LONG,
      readability: "University",
      purpose: "Cover Letter",
      strength: "Balanced",
      model: "v11",
    });
    expect(submit).toHaveBeenCalledTimes(2);
  });

  it("lists answers Undetectable refused, and fails when it refused them all", async () => {
    submit.mockImplementation(async ({ content }: { content: string }) => {
      if (content === LONG) return { id: "doc-1" };
      throw new UndetectableError("no_credits");
    });
    const some = await (await start([q1.id, q2.id])).json();
    expect(some).toMatchObject({ failed: [q2.id], message: expect.stringMatching(/credits/) });
    submit.mockRejectedValue(new UndetectableError("no_credits"));
    const none = await start([q1.id, q2.id]);
    expect(none.status).toBe(402);
  });
});

describe("POST /api/drafts/:id/answers/humanize/status", () => {
  const jobs = () => [
    { questionId: q1.id, docId: "doc-1" },
    { questionId: q2.id, docId: "doc-2" },
  ];

  it("saves finished answers, keeping Claude's, and reports the rest as pending", async () => {
    getDocument.mockImplementation(async (id: string) => ({
      output: id === "doc-1" ? "  At Brightpath Labs I rebuilt\n the dashboard.  " : null,
    }));
    const body = await (await status(jobs())).json();
    expect(body).toMatchObject({ pending: [q2.id], kept: [], failed: [] });
    expect((await stored()).questions[0]).toEqual({
      ...q1,
      answer: "At Brightpath Labs I rebuilt the dashboard.",
      claudeAnswer: LONG,
      humanizeDocId: "doc-1",
    });
    // Asking again about a saved document changes nothing and doesn't call Undetectable for it.
    getDocument.mockClear();
    await status(jobs());
    expect(getDocument).toHaveBeenCalledTimes(1);
    expect(getDocument).toHaveBeenCalledWith("doc-2");
  });

  it("keeps Claude's answer when humanizing lost a [placeholder]", async () => {
    getDocument.mockResolvedValue({ output: "I can start once my notice period ends." });
    const body = await (await status([{ questionId: q2.id, docId: "doc-2" }])).json();
    expect(body).toMatchObject({ pending: [], kept: [q2.id] });
    expect((await stored()).questions[1]).toEqual(q2);
  });

  it("reports a failed check, and Undetectable's error when every check failed", async () => {
    getDocument.mockImplementation(async (id: string) => {
      if (id === "doc-1") return { output: "Humanized one, long enough." };
      throw new UndetectableError("timeout");
    });
    const body = await (await status(jobs())).json();
    expect(body).toMatchObject({ failed: [q2.id], message: expect.stringMatching(/too long/) });
    expect((await stored()).questions[0]!.humanizeDocId).toBe("doc-1");
    const all = await status([{ questionId: q2.id, docId: "doc-2" }]);
    expect(all.status).toBe(504);
  });
});

describe("humanizeAnswers", () => {
  const ok = <T>(data: T) => Promise.resolve({ ok: true as const, data });
  const steps = () => ({
    sleep: vi.fn(async () => {}),
    onProgress: vi.fn(),
    signal: new AbortController().signal,
    pollMs: 5,
  });
  const jobList = [
    { questionId: "a", docId: "doc-a" },
    { questionId: "b", docId: "doc-b" },
  ];
  const fakeDraft = {} as Draft;

  it("checks the unfinished answers until all are done", async () => {
    const check = vi
      .fn()
      .mockReturnValueOnce(
        ok({ draft: fakeDraft, pending: ["b"], kept: [], failed: [], message: null }),
      )
      .mockReturnValueOnce(
        ok({ draft: fakeDraft, pending: [], kept: ["b"], failed: [], message: null }),
      );
    const s = steps();
    const outcome = await humanizeAnswers({
      ...s,
      start: () => ok({ jobs: jobList, tooShort: ["c"], failed: [], message: null }),
      check,
      now: () => 0,
    });
    expect(outcome).toEqual({
      type: "done",
      humanized: ["a"],
      kept: ["b"],
      tooShort: ["c"],
      failed: [],
      message: null,
    });
    expect(check.mock.calls[1]![0]).toEqual([jobList[1]]);
    expect(s.onProgress).toHaveBeenNthCalledWith(1, fakeDraft, ["a"]);
  });

  it("gives up after 90 seconds", async () => {
    let time = 0;
    const outcome = await humanizeAnswers({
      ...steps(),
      start: () => ok({ jobs: jobList, tooShort: [], failed: [], message: null }),
      check: () => {
        time += 30_000;
        return ok({ draft: fakeDraft, pending: ["a", "b"], kept: [], failed: [], message: null });
      },
      now: () => time,
    });
    expect(outcome).toMatchObject({
      type: "done",
      failed: ["a", "b"],
      message: ANSWERS_TIMEOUT_MESSAGE,
    });
  });

  it("fails when nothing could be sent", async () => {
    const outcome = await humanizeAnswers({
      ...steps(),
      start: () =>
        Promise.resolve({
          ok: false as const,
          status: 402,
          error: "humanize_no_credits",
          message: "Out of credits.",
          body: {},
        }),
      check: vi.fn(),
      now: () => 0,
    });
    expect(outcome).toEqual({ type: "failed", message: "Out of credits." });
  });
});
