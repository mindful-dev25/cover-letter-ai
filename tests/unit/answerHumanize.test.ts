// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as reviewRoute from "@/app/api/drafts/[id]/answers/humanize/review/route";
import * as statusRoute from "@/app/api/drafts/[id]/answers/humanize/status/route";
import * as submitRoute from "@/app/api/drafts/[id]/answers/humanize/route";
import { ANSWERS_TIMEOUT_MESSAGE, humanizeAnswers } from "@/components/generator/answerHumanize";
import { createDraftRepo } from "@/lib/repos/drafts";
import type { Draft, DraftQuestion } from "@/lib/schemas/draft";
import { resetMemoryStores } from "@/lib/storage/memoryStore";
import { lostPlaceholders } from "@/lib/undetectable/answers";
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
const create = vi.fn();
vi.mock("@/lib/claude/client", () => ({
  getClaudeClient: () => ({ beta: { messages: { create } } }),
}));
/** Claude's review: every numbered sentence it was sent is fine, except the ones given here. */
const reviewWith =
  (replacements: Record<number, string> = {}) =>
  async ({ messages }: { messages: Array<{ content: string }> }) => {
    const sentences = [...messages[0]!.content.matchAll(/<s n="(\d+)">/g)].map(([, n]) => {
      const replacement = replacements[Number(n)] ?? "";
      const verdict = replacement ? "makes_no_sense" : "fine";
      return { n: Number(n), verdict, problem: replacement && "Garbled", replacement };
    });
    const subject = { verdict: "fine", problem: "", replacement: "" };
    const text = JSON.stringify({ sentences, subject });
    return { stop_reason: "end_turn", content: [{ type: "text", text }] };
  };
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
  create.mockReset().mockImplementation(reviewWith());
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
const review = (jobs: { questionId: string; docId: string }[]) =>
  reviewRoute.POST(post({ jobs }), ctx());
const stored = async () => (await createDraftRepo().get(draft.id))!;

describe("lostPlaceholders", () => {
  it("lists the [placeholders] of Claude's answer that aren't there word for word", () => {
    expect(lostPlaceholders(WITH_GAP, "After [your notice period], I'm keen.")).toEqual([]);
    expect(lostPlaceholders(WITH_GAP, "After my notice period, I'm keen.")).toEqual([
      "[your notice period]",
    ]);
    expect(lostPlaceholders(LONG, "Anything.")).toEqual([]);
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

const jobs = () => [
  { questionId: q1.id, docId: "doc-1" },
  { questionId: q2.id, docId: "doc-2" },
];

describe("POST /api/drafts/:id/answers/humanize/status", () => {
  it("says which answers are ready for the review, saving nothing", async () => {
    getDocument.mockImplementation(async (id: string) => ({
      output: id === "doc-1" ? "At Brightpath Labs I rebuilt the dashboard." : null,
    }));
    const body = await (await status(jobs())).json();
    expect(body).toEqual({ ready: [q1.id], pending: [q2.id], failed: [], message: null });
    expect((await stored()).questions[0]).toEqual(q1);
    expect(create).not.toHaveBeenCalled();
  });

  it("reports a failed check, and Undetectable's error when every check failed", async () => {
    getDocument.mockImplementation(async (id: string) => {
      if (id === "doc-1") return { output: "Humanized one, long enough." };
      throw new UndetectableError("timeout");
    });
    const body = await (await status(jobs())).json();
    expect(body).toMatchObject({
      ready: [q1.id],
      failed: [q2.id],
      message: expect.stringMatching(/too long/),
    });
    const all = await status([{ questionId: q2.id, docId: "doc-2" }]);
    expect(all.status).toBe(504);
  });
});

describe("POST /api/drafts/:id/answers/humanize/review", () => {
  const outputs = (one: string, two: string) =>
    getDocument.mockImplementation(async (id: string) => ({ output: id === "doc-1" ? one : two }));
  const RAW_1 = "At Brightpath Labs I redid the dashboard in Respond. I like Acme.";
  const RAW_2 = "I can start after [your notice period].";

  it("saves reviewed answers, keeping Claude's and what was changed (FR-57, FR-59, FR-60)", async () => {
    outputs(`  ${RAW_1.replace("Labs I", "Labs\n I")}  `, RAW_2);
    const fixed = "At Brightpath Labs I redid the dashboard in React.";
    create.mockImplementation(reviewWith({ 1: fixed }));
    const body = await (await review(jobs())).json();
    expect(body).toMatchObject({ kept: [], failed: [], message: null });
    const [one, two] = (await stored()).questions;
    expect(one).toEqual({
      ...q1,
      answer: `${fixed} I like Acme.`,
      claudeAnswer: LONG,
      humanizeDocId: "doc-1",
      review: {
        rawText: RAW_1,
        fixes: [
          {
            part: "body",
            reason: "makes_no_sense",
            problem: "Garbled",
            before: "At Brightpath Labs I redid the dashboard in Respond.",
            after: fixed,
          },
        ],
      },
    });
    expect(two).toMatchObject({ answer: RAW_2, claudeAnswer: WITH_GAP });
    // Both went in one request, each with its question.
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]![0].messages[0].content).toContain("<question>\nWhy Acme?");

    // Asking again about saved answers changes nothing.
    getDocument.mockClear();
    await review(jobs());
    expect(getDocument).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("keeps Claude's answer when the humanized one is still wrong, and says why", async () => {
    outputs(RAW_1.replace("Respond", "React"), "I can start once my notice period ends.");
    const body = await (await review(jobs())).json();
    expect(body.kept).toEqual([
      { questionId: q2.id, why: expect.stringMatching(/lost \[your notice period\]/) },
    ]);
    const { questions } = await stored();
    expect(questions[0]!.humanizeDocId).toBe("doc-1");
    expect(questions[1]).toEqual(q2);
  });

  it("holds an answer to the limit its question states", async () => {
    await createDraftRepo().save({
      ...draft,
      questions: [{ ...q1, question: "Why Acme? (max 5 words)", answer: LONG }],
    });
    outputs(RAW_1, RAW_2);
    const body = await (await review(jobs().slice(0, 1))).json();
    expect(body.kept).toEqual([{ questionId: q1.id, why: expect.stringMatching(/at most 5 fit/) }]);
  });

  it("reports answers whose review failed, and saves nothing for them", async () => {
    outputs(RAW_1, RAW_2);
    create.mockResolvedValue({ stop_reason: "refusal", content: [] });
    const body = await (await review(jobs())).json();
    expect(body).toMatchObject({ kept: [], failed: [q1.id, q2.id] });
    expect(body.message).toEqual(expect.any(String));
    expect((await stored()).questions).toEqual(draft.questions);
  });

  it("leaves an answer alone that was changed during the review", async () => {
    outputs(RAW_1, RAW_2);
    const changed = { ...q1, answer: "My own words." };
    create.mockImplementation(async (params) => {
      await createDraftRepo().save({ ...draft, questions: [changed, q2] });
      return reviewWith()(params);
    });
    await review(jobs());
    const { questions } = await stored();
    expect(questions[0]).toEqual(changed);
    expect(questions[1]!.humanizeDocId).toBe("doc-2");
  });
});

describe("humanizeAnswers", () => {
  const ok = <T>(data: T) => Promise.resolve({ ok: true as const, data });
  const no = (message: string) =>
    Promise.resolve({ ok: false as const, status: 502, error: "x", message, body: {} });
  const fakeDraft = {} as Draft;
  const [a, b] = ["a", "b"].map((id) => ({ questionId: id, docId: `doc-${id}` })) as [
    { questionId: string; docId: string },
    { questionId: string; docId: string },
  ];
  const statusOf = (ready: string[], pending: string[], failed: string[] = []) =>
    ok({ ready, pending, failed, message: null });
  const reviewed = (kept: Array<{ questionId: string; why: string }> = [], failed: string[] = []) =>
    ok({ draft: fakeDraft, kept, failed, message: failed.length > 0 ? "Busy." : null });
  const steps = () => ({
    start: () => ok({ jobs: [a, b], tooShort: ["c"], failed: [], message: null }),
    check: vi.fn(() => statusOf(["a", "b"], [])),
    review: vi.fn(() => reviewed()),
    onReview: vi.fn(),
    onProgress: vi.fn(),
    sleep: vi.fn(async () => {}),
    now: () => 0,
    signal: new AbortController().signal,
    pollMs: 5,
  });
  const nothing = { type: "done", humanized: [], kept: [], tooShort: [], failed: [], toReview: [] };

  it("reviews answers as they finish until all are done", async () => {
    const s = steps();
    s.check.mockReturnValueOnce(statusOf(["a"], ["b"])).mockReturnValueOnce(statusOf(["b"], []));
    s.review
      .mockReturnValueOnce(reviewed())
      .mockReturnValueOnce(reviewed([{ questionId: "b", why: "too long" }]));
    expect(await humanizeAnswers(s)).toEqual({
      ...nothing,
      humanized: ["a"],
      kept: [{ questionId: "b", why: "too long" }],
      tooShort: ["c"],
      message: null,
    });
    expect(s.check.mock.calls[1]).toEqual([[b]]);
    expect(s.review.mock.calls).toEqual([[[a]], [[b]]]);
    expect(s.onReview).toHaveBeenNthCalledWith(1, ["a"]);
    expect(s.onProgress).toHaveBeenNthCalledWith(1, fakeDraft, ["a"]);
  });

  it("gives up after 90 seconds, but still reviews what has finished", async () => {
    let time = 0;
    const s = steps();
    s.check.mockImplementation(() => {
      time += 30_000;
      return time >= 90_000 ? statusOf(["a"], ["b"]) : statusOf([], ["a", "b"]);
    });
    expect(await humanizeAnswers({ ...s, now: () => time })).toMatchObject({
      humanized: ["a"],
      failed: ["b"],
      message: ANSWERS_TIMEOUT_MESSAGE,
    });
  });

  it("hands back finished answers whose review failed, to repeat only that", async () => {
    const s = steps();
    s.review.mockReturnValueOnce(reviewed([], ["b"]));
    expect(await humanizeAnswers(s)).toMatchObject({
      humanized: ["a"],
      failed: ["b"],
      toReview: [b],
      message: "Busy.",
    });
    const down = steps();
    down.review.mockReturnValueOnce(no("Down.") as never);
    expect(await humanizeAnswers(down)).toMatchObject({
      failed: ["a", "b"],
      toReview: [a, b],
      message: "Down.",
    });

    const again = steps();
    expect(await humanizeAnswers({ ...again, start: null, toReview: [b] })).toEqual({
      ...nothing,
      humanized: ["b"],
      message: null,
    });
    expect(again.check).not.toHaveBeenCalled();
    expect(again.review).toHaveBeenCalledWith([b]);
  });

  it("fails when nothing could be sent", async () => {
    const outcome = await humanizeAnswers({ ...steps(), start: () => no("Out of credits.") });
    expect(outcome).toEqual({ type: "failed", message: "Out of credits." });
  });
});
